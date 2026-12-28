-- Phase 11 schema (P11-T2, P11-AC-2).
-- Daily gym cardio sessions for Technogym bike and treadmill.

create table if not exists public.cardio_sessions (
  id uuid primary key,
  local_date date not null,
  created_at timestamptz not null default now(),
  machine text not null check (machine in ('bike', 'treadmill')),
  duration_min numeric not null check (duration_min > 0),
  age_years numeric not null check (age_years > 0),
  weight_kg numeric not null check (weight_kg > 0),
  kcal numeric not null check (kcal >= 0),
  resistance_level numeric check (resistance_level between 1 and 25),
  cadence_rpm numeric check (cadence_rpm > 0),
  incline_deg numeric check (incline_deg >= 0 and incline_deg <= 15),
  speed_kmh numeric check (speed_kmh > 0),
  distance_km numeric check (distance_km > 0)
);

create index if not exists cardio_sessions_local_date_idx
  on public.cardio_sessions (local_date);
