-- Tasks: a simple list of things to do, used when planning the day.
-- Run this once in the Supabase SQL editor (safe to run again).

create table if not exists daybook.tasks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 200),
  status      text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists tasks_user_idx on daybook.tasks (user_id, created_at);

drop trigger if exists tasks_touch on daybook.tasks;
create trigger tasks_touch before update on daybook.tasks
  for each row execute function daybook.touch_updated_at();

grant select, insert, update, delete on daybook.tasks to authenticated;
alter table daybook.tasks enable row level security;
drop policy if exists "own tasks" on daybook.tasks;
create policy "own tasks" on daybook.tasks
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Realtime, so the phone and laptop see each other's task changes.
do $$
begin
  alter publication supabase_realtime add table daybook.tasks;
exception when duplicate_object then null;
end $$;
