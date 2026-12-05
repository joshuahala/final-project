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

-- Seed categories
insert into category (description, color) values
  ('Spiritual', 'purple'),
  ('Academic', 'blue'),
  ('Hobbies', 'orange'),
  ('Work', 'gray'),
  ('Recreation', 'yellow'),
  ('Fitness', 'green')
on conflict (description) do nothing;

-- The Express server uses the service_role key, which bypasses RLS.
-- With RLS enabled and no policies, the public anon key cannot read or write these tables.
alter table category enable row level security;
alter table event enable row level security;

-- ---------------------------------------------------------------------------
-- AI querying ("Ask" page). The model writes SQL; this runs it safely:
--   * as a role that can only SELECT from event and category
--   * with a 5 second timeout and a 200 row cap
-- Run this block in the Supabase SQL Editor.
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'ai_readonly') then
    create role ai_readonly nologin;
  end if;
end $$;

grant ai_readonly to service_role;  -- lets the server's role switch into it
grant usage on schema public to ai_readonly;
grant select on event, category to ai_readonly;

drop policy if exists ai_read on event;
drop policy if exists ai_read on category;
create policy ai_read on event for select to ai_readonly using (true);
create policy ai_read on category for select to ai_readonly using (true);

create or replace function ai_query(q text) returns jsonb
language plpgsql
as $$
declare
  result jsonb;
begin
  set local role ai_readonly;
  set local statement_timeout = '5s';
  set local search_path = public, pg_catalog;
  execute format(
    'select coalesce(jsonb_agg(t), ''[]''::jsonb) from (select * from (%s) as sub limit 200) t',
    q
  ) into result;
  return result;
end;
$$;

revoke all on function ai_query(text) from public, anon, authenticated;
grant execute on function ai_query(text) to service_role;
