-- Down migration for 0001_phase1_up.sql (T3 rollback).
drop table if exists public.entries;
drop table if exists public.entry_groups;
drop table if exists public.target_snapshots;
drop table if exists public.settings;
drop table if exists public.sessions;
