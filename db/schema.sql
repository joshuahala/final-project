-- Time Tracker schema (run in the Supabase SQL Editor)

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
