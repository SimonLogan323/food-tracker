-- Food Tracker: initial schema
-- Paste this whole file into Supabase > SQL Editor and click Run.

create table if not exists public.food_entries (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  eaten_at    timestamptz not null default now(),
  meal        text not null default 'snack' check (meal in ('breakfast', 'lunch', 'dinner', 'snack')),
  name        text not null,
  grams       numeric not null check (grams >= 0),
  calories    numeric not null default 0,
  protein_g   numeric not null default 0,
  fat_g       numeric not null default 0,
  carbs_g     numeric not null default 0,
  fdc_id      bigint,
  created_at  timestamptz not null default now()
);

create index if not exists food_entries_user_time on public.food_entries (user_id, eaten_at desc);

alter table public.food_entries enable row level security;

drop policy if exists "own food entries" on public.food_entries;
create policy "own food entries" on public.food_entries
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.food_entries to authenticated;
