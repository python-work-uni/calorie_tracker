-- Phase 2 schema (P2-T5). Non-secret AI provider/model Settings overrides
-- only (AC-3): API keys stay in host environment variables, never here.

alter table public.settings
  add column if not exists ai_settings jsonb not null default '{}'::jsonb;
