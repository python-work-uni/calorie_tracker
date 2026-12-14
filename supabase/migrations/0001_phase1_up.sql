-- Phase 1 schema (T3). Single-user app: no user/accounts table.
-- All measurements metric: kcal, grams, kg, cm (AC-23).

create table if not exists public.sessions (
  token_hash text primary key,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists public.settings (
  id boolean primary key default true check (id),
  food_defaults jsonb not null default '{"meatVegDefault":"raw","riceDefault":"cooked","extraRules":""}'::jsonb,
  theme text not null default 'system' check (theme in ('system','light','dark')),
  goal_kcal numeric,
  goal_protein_g numeric,
  goal_carbs_g numeric,
  goal_fat_g numeric,
  goal_kind text check (goal_kind in ('limit','surplus')),
  manual_goal jsonb,
  passcode_hash text,
  updated_at timestamptz not null default now()
);

insert into public.settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.target_snapshots (
  local_date date primary key,
  kcal numeric not null,
  protein_g numeric not null,
  carbs_g numeric not null,
  fat_g numeric not null,
  kind text not null check (kind in ('limit','surplus'))
);

create table if not exists public.entry_groups (
  id uuid primary key,
  created_at timestamptz not null default now(),
  local_date date not null,
  note text
);

create table if not exists public.entries (
  id uuid primary key,
  group_id uuid references public.entry_groups (id) on delete set null,
  local_date date not null,
  created_at timestamptz not null default now(),
  name text not null,
  kcal numeric not null check (kcal >= 0),
  protein_g numeric not null default 0 check (protein_g >= 0),
  carbs_g numeric not null default 0 check (carbs_g >= 0),
  fat_g numeric not null default 0 check (fat_g >= 0),
  grams numeric check (grams is null or grams > 0),
  quantity numeric check (quantity is null or quantity > 0),
  unit text,
  assumption_note text,
  deleted_at timestamptz
);

create index if not exists entries_local_date_idx on public.entries (local_date);
create index if not exists entries_group_idx on public.entries (group_id);
create index if not exists entries_deleted_idx on public.entries (deleted_at);
