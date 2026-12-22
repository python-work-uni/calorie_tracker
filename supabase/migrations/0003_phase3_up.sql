-- Phase 3 schema (P3-T3, AC-11/AC-12/AC-22/AC-23).
-- Favorites/Pantry items saved from scanned nutrition labels or barcodes.
-- Stores per-100g metric nutrition + default serving grams for Phase 4's
-- one-tap re-log and grams-first scaling.

create table if not exists public.pantry_items (
  id uuid primary key,
  name text not null check (length(trim(name)) > 0),
  brand text,
  barcode text,
  kcal_per_100g numeric not null check (kcal_per_100g >= 0),
  protein_per_100g numeric not null default 0 check (protein_per_100g >= 0),
  carbs_per_100g numeric not null default 0 check (carbs_per_100g >= 0),
  fat_per_100g numeric not null default 0 check (fat_per_100g >= 0),
  default_serving_grams numeric not null check (default_serving_grams > 0),
  assumption_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pantry_items_barcode_idx on public.pantry_items (barcode);
