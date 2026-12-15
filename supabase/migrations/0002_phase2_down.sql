-- Phase 2 rollback (P2-T5): drop the ai_settings column only. Existing
-- entries, entry_groups, target_snapshots, sessions and food_defaults
-- are unaffected.

alter table public.settings
  drop column if exists ai_settings;
