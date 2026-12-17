-- Phase 4 rollback (P4-T1): drops favorite_meals, weight_checkins, and the
-- Phase 4 settings columns only. Existing entries, entry_groups,
-- target_snapshots, sessions, pantry_items, and other settings remain intact.

drop table public.favorite_meals;
drop table public.weight_checkins;

alter table public.settings
  drop column if exists tdee_profile,
  drop column if exists tdee_goal_selection,
  drop column if exists auto_recalc_tdee;
