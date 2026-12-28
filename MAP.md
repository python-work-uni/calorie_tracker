# Wayfinder Map

## Destination

See [SPEC.md](SPEC.md#destination).

## Frontier

None for Phase 11 (RYA-88): all product questions were resolved in Q-021 on 2026-12-28 (interaction `0e69cba2-1afb-4de3-9198-d1c55ad22564`). Earlier Phase 1 precise questions were resolved on 2026-12-15; remaining fog below is carried into `/plan` as planning work (spikes, test sets, and budgets), not as /spec decisions.

## Blocked

None. The authentication mechanism question was blocked on the destination/stack question; both are now resolved and listed under Completed.

## Fog

- Exact streak and target-hit definitions: whether backdated logging or edits count, how a same-day goal change affects "hit", and behaviour across midnight/timezone changes; needed before gamification (AC-32) can be specified precisely.
- AI estimation accuracy expectations: representative test meals/labels, acceptable error tolerance, and how accuracy is checked before trusting defaults.
- Barcode decoder library selection and camera performance on Firefox Android (frame-rate, low-light, damaged barcodes) once the stack is chosen.
- Usage guardrails: photo size/count limits, AI/search rate limits or spend caps for the authorized user, and timeout budgets for each input path.
- PWA installability specifics per browser (Firefox Android vs Chrome/Brave manifest and display behaviour) to verify during planning.
- Phase 11 (RYA-88) optional Technogym readout calibration: the Board can supply machine settings → kcal readings for both machines later to refine the standard gross formulas; Phase 11 ships the approved standard formulas (P11-AC-1) without blocking on calibration.

## Completed

- [x] [Form factor and deployment surface](ANSWERS.md#q-001-form-factor-and-deployment-surface) (`Q-001`) - Installable PWA on the S26 Plus home screen; bot, local-only, and APK alternatives rejected.
- [x] [Hosting database connectivity and browsers](ANSWERS.md#q-002-hosting-database-connectivity-and-browsers) (`Q-002`) - GitHub + Vercel + Supabase PostgreSQL, $0/month free tiers, online-only; Firefox primary, Chrome/Brave compatible.
- [x] [AI provider abstraction and fallback](ANSWERS.md#q-003-ai-provider-abstraction-and-fallback) (`Q-003`) - Unified OpenAI-compatible client; OpenCode Go primary, OpenRouter fallback; configurable via env/Settings.
- [x] [Web search and scraping strategy](ANSWERS.md#q-004-web-search-and-scraping-strategy) (`Q-004`) - Tavily auto for branded Australian products, skipped for whole foods; Firecrawl selective; manual Force web search toggle.
- [x] [Text and manual entry](ANSWERS.md#q-005-text-and-manual-entry) (`Q-005`) - Single natural-language box (explicit user values respected) plus direct manual numeric entry bypassing AI.
- [x] [Photo logging and Australian label handling](ANSWERS.md#q-006-photo-logging-and-australian-label-handling) (`Q-006`) - Label photo + grams eaten, kJ to kcal conversion, multi-photo + note, save to Favorites/Pantry.
- [x] [Barcode scanning and lookup order](ANSWERS.md#q-007-barcode-scanning-and-lookup-order) (`Q-007`) - Cross-browser JS decoder; Open Food Facts -> Tavily -> label photo; per-100g + grams -> Preview & Confirm.
- [x] [Voice input approach](ANSWERS.md#q-008-voice-input-approach) (`Q-008`) - In-app recording + server-side/AI transcription for Firefox compatibility; keyboard dictation also supported.
- [x] [Logging flow confirmation and personal defaults](ANSWERS.md#q-009-logging-flow-confirmation-and-personal-defaults) (`Q-009`) - Preview & Confirm with assumption note; AU defaults (raw meat/veg, cooked jasmine rice) editable in Settings.
- [x] [Entry layout editing and re-logging](ANSWERS.md#q-010-entry-layout-editing-and-re-logging) (`Q-010`) - Flat chronological list, grouped meal cards, inline edit, grams-first scaling, NL correction, delete + Undo, Favorites/Recent re-log.
- [x] [Nutrients history weight and export](ANSWERS.md#q-011-nutrients-history-weight-and-export) (`Q-011`) - Strictly kcal + P/C/F; midnight rollover, backdating, historical target preservation; 7/30-day charts, weight log, CSV/JSON export.
- [x] [Metric TDEE calculator parity and goal integration](ANSWERS.md#q-012-metric-tdee-calculator-parity-and-goal-integration) (`Q-012`) - Full metric parity (all formulas, tabs, splits); one-tap Set as my daily goal; manual override anytime.
- [x] [UI theme and gamification](ANSWERS.md#q-013-ui-theme-and-gamification) (`Q-013`) - Calorie hero + macro bars, 90%/100% colour thresholds, bottom thumb-zone bar, AMOLED/system theme, light streaks/badges.
- [x] [Security and single-user access](ANSWERS.md#q-014-security-and-single-user-access) (`Q-014`) - Single-user passcode login, long-lived HttpOnly Secure cookie, all API keys server-side only.
- [x] [Confirm destination and framework stack](ANSWERS.md#q-015-confirm-destination-and-framework-stack) (`Q-015`) - Destination confirmed; Next.js App Router + TypeScript + Tailwind on Vercel + Supabase, GitHub repo.
- [x] [Default AI model IDs](ANSWERS.md#q-016-default-ai-model-ids) (`Q-016`) - OpenCode Go `deepseek-v4.1-flash` primary, OpenRouter `deepseek/deepseek-v4.1-flash-1214` fallback; env-configurable, golden-set check in /plan.
- [x] [Voice transcription endpoint](ANSWERS.md#q-017-voice-transcription-endpoint) (`Q-017`) - Server-side via OpenRouter audio model `xiaomi/mimo-v2.6-flash`; transcript editable before estimation.
- [x] [Bulking overage indicator behaviour](ANSWERS.md#q-018-bulking-overage-indicator-behaviour) (`Q-018`) - No red above 100% on Bulking goals; neutral/green with explicit overage amount.
- [x] [AI and search failure behaviour](ANSWERS.md#q-019-ai-and-search-failure-behaviour) (`Q-019`) - Never auto-save or lose input: retry once on fallback, flag unreadable fields, manual entry for missing values, AI-only fallthrough with note.
- [x] [Authentication and session mechanism](ANSWERS.md#q-020-authentication-and-session-mechanism) (`Q-020`) - Custom passcode session (salted hash, hashed server-side tokens, 180-day HttpOnly Secure SameSite=Lax cookie), not Supabase Auth.
- [x] [Daily gym cardio tracking (Technogym bike & treadmill)](ANSWERS.md#q-021-daily-gym-cardio-tracking-technogym-bike--treadmill) (`Q-021`) - Dedicated Gym cardio card below entries; bike level 1–25 + optional RPM, treadmill 0–15° incline + km/h + optional km; duration required; editable TDEE-seeded age/weight presets (default 22/85); standard gross ACSM/MET formulas; separate cardio + hero Burned/Net with food goal/streaks/gamification unchanged; multiple sessions/day; backdating + CSV/JSON export; migration 0005.
