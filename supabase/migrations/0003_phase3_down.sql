-- Phase 3 rollback (P3-T3): drop only public.pantry_items. Existing
-- entries, entry_groups, target_snapshots, sessions and settings are
-- unaffected.

drop table if exists public.pantry_items;
