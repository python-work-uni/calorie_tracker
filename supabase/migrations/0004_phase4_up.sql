-- Phase 4 schema (P4-T1, AC-11/AC-22/AC-23/AC-25/AC-26/AC-30).
-- Saved Favorites (single items and grouped meals), metric weight
-- check-ins, and opt-in automatic TDEE recalculation settings.

create table if not exists public.favorite_meals (
  id uuid primary key,
  name text not null check (length(trim(name)) > 0),
  kind text not null check (kind in ('single', 'group')),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.weight_checkins (
  id uuid primary key,
  local_date date unique not null,
  weight_kg numeric not null check (weight_kg > 0),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists weight_checkins_local_date_idx on public.weight_checkins (local_date);

alter table public.settings
  add column if not exists tdee_profile jsonb,
  add column if not exists tdee_goal_selection jsonb,
  add column if not exists auto_recalc_tdee boolean not null default false;
