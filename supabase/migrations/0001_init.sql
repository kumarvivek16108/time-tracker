-- Daybook schema — designed to live inside a SHARED Supabase project.
-- All Daybook tables are in their own schema `daybook`, so they never clash with other apps' tables
-- (e.g. your other app's public.profiles). Users (auth.users) are shared across all your apps.
-- Nothing here touches auth.users: a user is set up for Daybook the first time they open it
-- (daybook.ensure_setup), so sign-ups in your other apps are not affected.
--
-- Time rule: every moment is a timestamptz (an absolute instant, kept in UTC by Postgres).
-- Each user has an IANA time zone in daybook.settings.time_zone; the app shows and groups days in it.
-- Only calendar-day things (a reflection "for 9 Dec") are stored as a plain date in the user's zone.

create schema if not exists daybook;
grant usage on schema daybook to authenticated;

-- ---------- helpers ----------
create or replace function daybook.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------- settings (one row per user: Daybook preferences) ----------
create table daybook.settings (
  id               uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  time_zone        text,                                   -- IANA name, e.g. 'Asia/Kolkata'
  day_start_hour   smallint not null default 4 check (day_start_hour between 0 and 12),
  reflect_at       text     not null default '21:30' check (reflect_at ~ '^\d{2}:\d{2}$'),
  nudge_minutes    smallint not null default 60 check (nudge_minutes between 15 and 240),
  remind_blocks    boolean  not null default true,
  nudge_untracked  boolean  not null default true,
  template         jsonb    not null default '[]'::jsonb,  -- [{category_id, title, start:'HH:mm', end:'HH:mm'}] in local wall-clock time
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create trigger settings_touch before update on daybook.settings
  for each row execute function daybook.touch_updated_at();

-- ---------- categories ----------
create table daybook.categories (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  color         text not null default '#8e8e93' check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_protected  boolean not null default false,              -- non-negotiables: sadhana, sleep, family...
  sort_order    integer not null default 0,
  archived      boolean not null default false,              -- "deleted" categories stay for history
  created_at    timestamptz not null default now()
);
create index categories_user_idx on daybook.categories (user_id, sort_order);

-- ---------- blocks: planned and actual time ----------
create table daybook.blocks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('plan', 'actual')),
  category_id  uuid references daybook.categories (id) on delete set null,
  title        text not null default '' check (char_length(title) <= 120),
  start_at     timestamptz not null,
  end_at       timestamptz not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint blocks_positive check (end_at > start_at),
  constraint blocks_max_24h  check (end_at - start_at <= interval '24 hours')
);
create index blocks_user_time_idx on daybook.blocks (user_id, start_at);
create trigger blocks_touch before update on daybook.blocks
  for each row execute function daybook.touch_updated_at();

-- ---------- reflections: one per user per local calendar day ----------
create table daybook.reflections (
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day              date not null,
  rating           smallint check (rating between 1 and 5),
  went_well        text not null default '',
  time_leaks       text not null default '',
  change_tomorrow  text not null default '',
  updated_at       timestamptz not null default now(),
  primary key (user_id, day)
);
create trigger reflections_touch before update on daybook.reflections
  for each row execute function daybook.touch_updated_at();

-- ---------- running timer: at most one per user ----------
create table daybook.running_timers (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  category_id  uuid references daybook.categories (id) on delete set null,
  title        text not null default '',
  started_at   timestamptz not null default now()
);

-- ---------- privileges + row level security: everyone sees only their own rows ----------
grant select, insert, update, delete on all tables in schema daybook to authenticated;

alter table daybook.settings       enable row level security;
alter table daybook.categories     enable row level security;
alter table daybook.blocks         enable row level security;
alter table daybook.reflections    enable row level security;
alter table daybook.running_timers enable row level security;

create policy "own settings" on daybook.settings
  for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "own categories" on daybook.categories
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own blocks" on daybook.blocks
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own reflections" on daybook.reflections
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own running timer" on daybook.running_timers
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------- first open: create settings + starter categories (safe to call every time) ----------
-- Runs as the calling user (security invoker), so RLS still applies.
-- Only the call that actually creates the settings row adds the starter categories,
-- so two calls at once (two tabs) never duplicate them.
create or replace function daybook.ensure_setup(p_time_zone text default null)
returns daybook.settings
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  created uuid;
  result daybook.settings;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  insert into daybook.settings (id, time_zone) values (uid, p_time_zone)
  on conflict (id) do nothing
  returning id into created;

  if created is not null then
    insert into daybook.categories (user_id, name, color, is_protected, sort_order) values
      (uid, 'Sādhana (spiritual)', '#ff9500', true,  1),
      (uid, 'Interview prep',      '#007aff', false, 2),
      (uid, 'Sleep',               '#5856d6', true,  3),
      (uid, 'Meals & self-care',   '#34c759', false, 4),
      (uid, 'Family & kid',        '#ff2d55', true,  5),
      (uid, 'Relatives & social',  '#a2845e', false, 6),
      (uid, 'Chores & errands',    '#8e8e93', false, 7),
      (uid, 'Rest & leisure',      '#30b0c7', false, 8),
      (uid, 'Distraction',         '#ff3b30', false, 9);
  end if;

  -- Fill in the time zone for users created before it was known.
  update daybook.settings set time_zone = p_time_zone
  where id = uid and time_zone is null and p_time_zone is not null;

  select * into result from daybook.settings where id = uid;
  return result;
end $$;

revoke execute on function daybook.ensure_setup(text) from public, anon;
grant execute on function daybook.ensure_setup(text) to authenticated;

-- ---------- realtime: phone and laptop see each other's changes ----------
alter publication supabase_realtime add table
  daybook.settings, daybook.categories, daybook.blocks, daybook.reflections, daybook.running_timers;

-- After running this file: Supabase dashboard → Project Settings → Data API → "Exposed schemas" → add `daybook`.
