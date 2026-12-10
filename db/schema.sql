-- Timefulness schema (run in the Supabase SQL Editor)

create table if not exists category (
  id          bigint generated always as identity primary key,
  description text not null unique,
  color       text not null default 'slate'  -- palette name used by the UI
);

create table if not exists event (
  id          bigint generated always as identity primary key,
  description text not null,
  start_time  timestamptz not null,
  end_time    timestamptz not null,
  duration    integer not null,  -- minutes
  category_id bigint not null references category (id),
  constraint event_time_order check (end_time > start_time),
  constraint event_duration_matches
    check (duration = round(extract(epoch from (end_time - start_time)) / 60))
);

-- Who created the row: typed in by hand, or approved from an AI suggestion.
-- (Added later. For an existing database, running this statement is enough.)
alter table event add column if not exists source text not null default 'manual';
alter table event drop constraint if exists event_source_check;
alter table event add constraint event_source_check check (source in ('manual', 'ai'));

-- Chosen by the client when it creates an event, so a retried create (offline sync) can't
-- add a duplicate. Null for older events. (Added later; this statement is enough for an
-- existing database.)
alter table event add column if not exists client_id uuid;
create unique index if not exists event_client_id_key on event (client_id);

create index if not exists event_start_time_idx on event (start_time);
create index if not exists event_category_id_idx on event (category_id);

-- Multi-user, step 1 (expand). Every row has an owner. The old global unique rules above stay
-- until the contract step (below); these per-user versions sit beside them. (Applied as the
-- "multiuser_expand" migration; running this block is enough for an existing database.)
alter table category add column if not exists user_id uuid default auth.uid() references auth.users (id) on delete cascade;
alter table event    add column if not exists user_id uuid default auth.uid() references auth.users (id) on delete cascade;
create index if not exists event_user_start_idx on event (user_id, start_time);
create unique index if not exists category_user_description_key on category (user_id, description);
create unique index if not exists category_user_id_id_key on category (user_id, id);
create unique index if not exists event_user_client_id_key on event (user_id, client_id);

-- Signed-in users may only touch their own rows. (The server's service role bypasses this.)
grant select, insert, update, delete on category, event to authenticated;
drop policy if exists own_rows on category;
drop policy if exists own_rows on event;
create policy own_rows on category for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on event for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Multi-user, step 4 (contract). Owners are required, an event can only use a category owned by
-- the same user, and names / client ids are unique per user instead of globally. (Applied as the
-- "multiuser_contract" migration. On an existing database, existing rows must already have a
-- user_id.)
alter table category alter column user_id set not null;
alter table event    alter column user_id set not null;
alter table event drop constraint if exists event_user_category_fkey;
alter table event add constraint event_user_category_fkey
  foreign key (user_id, category_id) references category (user_id, id);
alter table event drop constraint if exists event_category_id_fkey;
alter table category drop constraint if exists category_description_key;
drop index if exists event_client_id_key;

-- Every new account starts with the same default categories.
create or replace function public.seed_default_categories() returns trigger
language plpgsql security definer set search_path = ''
as $
begin
  insert into public.category (user_id, description, color) values
    (new.id, 'Spiritual', 'purple'),
    (new.id, 'Academic', 'blue'),
    (new.id, 'Hobbies', 'orange'),
    (new.id, 'Work', 'gray'),
    (new.id, 'Recreation', 'yellow'),
    (new.id, 'Fitness', 'green');
  return new;
end;
$;
revoke all on function public.seed_default_categories() from public, anon, authenticated, service_role;
drop trigger if exists seed_default_categories on auth.users;
create trigger seed_default_categories after insert on auth.users
  for each row execute function public.seed_default_categories();

-- The Express server uses the service_role key, which bypasses RLS.
-- With RLS enabled and no policies, the public anon key cannot read or write these tables.
alter table category enable row level security;
alter table event enable row level security;

-- ---------------------------------------------------------------------------
-- AI querying ("Ask" page). The model writes SQL, so isolation is by privilege, not by trust:
--   * The server connects as `ai_runner`, a login with no table access. It can only call
--     ai_prepare(uid) and switch into `ai_reader`.
--   * ai_prepare copies ONE user's rows into temp tables named event and category (dropped at
--     commit) and lets ai_reader read them. ai_reader has no grants on any real table.
--   * The server then runs the model's SELECT as ai_reader, read-only, with a timeout and row cap.
-- Set the login's password separately (never in a migration):
--   alter role ai_runner with password '...';
-- and give the server AI_DATABASE_URL (see .env.example).
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'ai_reader') then create role ai_reader nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'ai_runner') then create role ai_runner login connection limit 20; end if;
end $$;

grant ai_reader to ai_runner;
alter role ai_runner set statement_timeout = '10s';

create or replace function public.ai_prepare(uid uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if to_regclass('pg_temp.event') is not null or to_regclass('pg_temp.category') is not null then
    raise exception 'already prepared';
  end if;
  create temp table category on commit drop as
    select id, description, color from public.category where user_id = uid;
  create temp table event on commit drop as
    select id, description, start_time, end_time, duration, category_id, source from public.event where user_id = uid;
  grant select on pg_temp.category, pg_temp.event to ai_reader;
end;
$$;
revoke all on function public.ai_prepare(uuid) from public, anon, authenticated, service_role;
grant execute on function public.ai_prepare(uuid) to ai_runner;

-- ---------------------------------------------------------------------------
-- Daily AI limit. One row per person per day; only the server (service role) touches it.
-- ai_use counts one request and returns false, without counting, once max_per_day is reached.
-- ---------------------------------------------------------------------------
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  count   integer not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;

create or replace function public.ai_use(uid uuid, max_per_day integer) returns boolean
language sql security definer set search_path = ''
as $$
  with used as (
    insert into public.ai_usage as t (user_id, day, count)
    values (uid, (now() at time zone 'utc')::date, 1)
    on conflict (user_id, day) do update set count = t.count + 1 where t.count < max_per_day
    returning 1
  )
  select exists (select 1 from used);
$$;
revoke all on function public.ai_use(uuid, integer) from public, anon, authenticated;
grant execute on function public.ai_use(uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Evening reminders (web push). One settings row per person, one subscription row per device.
-- A scheduled job runs hourly and calls the server, which sends the reminders that are due.
-- ---------------------------------------------------------------------------
create table if not exists public.reminder (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  enabled      boolean not null default false,
  hour         smallint not null default 20 check (hour between 0 and 23),  -- local hour of day
  time_zone    text not null default 'UTC',                                 -- IANA name, e.g. America/Denver
  skip_if_logged boolean not null default true,                             -- no reminder if they already logged today
  last_sent_on date                                                          -- local date of the last reminder
);

create table if not exists public.push_subscription (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscription_user_idx on public.push_subscription (user_id);

alter table public.reminder enable row level security;
alter table public.push_subscription enable row level security;
grant select, insert, update, delete on public.reminder, public.push_subscription to authenticated;
drop policy if exists own_rows on public.reminder;
drop policy if exists own_rows on public.push_subscription;
create policy own_rows on public.reminder for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.push_subscription for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- (Added after the table above. For an existing database, this statement is enough.)
alter table public.reminder add column if not exists skip_if_logged boolean not null default true;

-- Morning "have a good day" message. For an existing database, these statements are enough.
alter table public.reminder add column if not exists morning_enabled boolean not null default false;
alter table public.reminder add column if not exists morning_hour smallint not null default 8
  check (morning_hour between 0 and 23);
alter table public.reminder add column if not exists morning_last_sent_on date;

-- Sunday "your week in review" notification. For an existing database, these statements are enough.
alter table public.reminder add column if not exists weekly_enabled boolean not null default false;
alter table public.reminder add column if not exists weekly_hour smallint not null default 18
  check (weekly_hour between 0 and 23);
alter table public.reminder add column if not exists weekly_last_sent_on date;

-- ---------------------------------------------------------------------------
-- Daily mood. One row per person per local day: 1 (rough) to 5 (great).
-- (Added later; running this block is enough for an existing database.)
-- ---------------------------------------------------------------------------
create table if not exists public.day_mood (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day     date not null,  -- the person's local date
  mood    smallint not null check (mood between 1 and 5),
  primary key (user_id, day)
);
alter table public.day_mood enable row level security;
grant select, insert, update, delete on public.day_mood to authenticated;
drop policy if exists own_rows on public.day_mood;
create policy own_rows on public.day_mood for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Goals. At most one per category: "at least" or "at most" an amount of time, per day or per week,
-- on chosen weekdays. Deleting the category deletes its goal.
-- (Added later; running this block is enough for an existing database.)
-- ---------------------------------------------------------------------------
create table if not exists public.goal (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id bigint not null,
  kind        text not null check (kind in ('at_least', 'at_most')),
  period      text not null check (period in ('day', 'week')),
  minutes     integer not null check (minutes > 0),
  days        smallint[] not null,  -- weekdays the goal applies to: 0 = Sunday ... 6 = Saturday
  start_date  date not null default current_date,  -- the person's local date; earlier days don't count
  created_at  timestamptz not null default now(),
  constraint goal_days_valid check (cardinality(days) between 1 and 7 and days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  constraint goal_minutes_fit_period check (minutes <= case period when 'day' then 1440 else 10080 end),
  constraint goal_category_fkey foreign key (user_id, category_id) references public.category (user_id, id) on delete cascade,
  constraint goal_one_per_category unique (user_id, category_id)
);
alter table public.goal enable row level security;
grant select, insert, update, delete on public.goal to authenticated;
drop policy if exists own_rows on public.goal;
create policy own_rows on public.goal for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Event names the person said are different, so they aren't suggested for merging again.
-- Names are stored lower case and ordered by the server. For an existing database, this block is enough.
-- ---------------------------------------------------------------------------
create table if not exists public.ignored_name_pair (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name_a  text not null,
  name_b  text not null,
  primary key (user_id, name_a, name_b)
);
alter table public.ignored_name_pair enable row level security;
grant select, insert, update, delete on public.ignored_name_pair to authenticated;
drop policy if exists own_rows on public.ignored_name_pair;
create policy own_rows on public.ignored_name_pair for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Friends. An owner shares a weekly digest (time per category, and goal results) with someone by
-- email. The person has to accept. Deleting the row revokes it (or declines it). Only the server
-- (service role) touches this table; there are no policies, so the public keys can't read it.
-- viewer_email is stored lower case; viewer_id is filled in when the viewer accepts.
-- (Added later; running this block is enough for an existing database.)
-- ---------------------------------------------------------------------------
create table if not exists public.share (
  id           bigint generated always as identity primary key,
  owner_id     uuid not null references auth.users (id) on delete cascade,
  viewer_email text not null check (viewer_email = lower(viewer_email)),
  viewer_id    uuid references auth.users (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at   timestamptz not null default now(),
  constraint share_once unique (owner_id, viewer_email)
);
create index if not exists share_viewer_email_idx on public.share (viewer_email);
create index if not exists share_viewer_id_idx on public.share (viewer_id);
alter table public.share enable row level security;

-- Minutes per category per local day (in time zone tz) for one person, without event names.
-- Only the server calls this, and only after checking that the owner shared with the caller.
create or replace function public.share_week(owner uuid, from_ts timestamptz, to_ts timestamptz, tz text)
returns table (category_id bigint, day date, minutes integer)
language sql security definer set search_path = ''
as $$
  select e.category_id, (e.start_time at time zone tz)::date, sum(e.duration)::integer
  from public.event e
  where e.user_id = owner and e.start_time >= from_ts and e.start_time < to_ts
  group by 1, 2;
$$;
revoke all on function public.share_week(uuid, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.share_week(uuid, timestamptz, timestamptz, text) to service_role;
