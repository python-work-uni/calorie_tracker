# Project roadmap

Exit criteria in this roadmap are advisory phase boundaries. Blocking
acceptance criteria live in `SPEC.md` (AC-1 to AC-35); `MAP.md` fog is
converted into phase tasks or unresolved decisions below, never guessed.

## Phase 1: Foundation and manual loop

### Outcome

An installable Next.js PWA skeleton behind the passcode gate, backed by
Supabase, in which the user can set TDEE-based goals and manually log, edit,
scale, and delete food entries for any date.

### Included work

- Repository and stack scaffold (Next.js App Router + TypeScript + Tailwind
  CSS, GitHub), test harness and gate, CI.
- Supabase schema and migrations (sessions, entry groups/entries, daily
  target snapshots, singleton settings).
- Custom passcode login and 180-day server-side sessions (Q-020).
- PWA shell (manifest, icons, standalone display) and system/manual theme
  including AMOLED true-black.
- Home screen: calorie hero, macro bars, limit-vs-bulking colour logic,
  flat chronological day list with grouped cards, date navigation and
  backdating, midnight local-day rollover.
- Manual numeric entry via the bottom input bar (shell sized for later
  input modes), inline edit, grams-first scaling with unit/multiplier
  fallback, delete with Undo.
- Metric TDEE calculator at full parity with one-tap "Set as my daily
  goal", custom offsets, and manual target overrides; per-day target
  snapshots frozen for past days.
- Settings: "My Food Defaults" storage/UI, theme toggle, passcode change.

Completed and archived in `TASKS.md` (Phase 1 declared complete 2026-12-15;
see exit criteria note below).

### Dependencies and risks

- User-provisioned GitHub/Vercel/Supabase projects and server-only env vars,
  including the initial passcode hash (see Unresolved decisions U1).
- Test-framework and PWA service-worker library choices are made in the
  Phase 1 scaffold tasks and recorded there, not assumed here.

### Exit criteria

- Signed-in user can log/edit/delete manual entries and see hero, macros,
  and day list update; unauthenticated requests are refused.
- `npm run gate` and the Playwright suite pass; preview deployment loads the
  login gate over HTTPS.

Phase 1 declared complete 2026-12-15 by user direction. The
preview-deployment criterion is waived for Phase 1 and deferred with U1
provisioning to Phase 5 (the login gate is verified against the local
production build meanwhile); residual device/migration/manual validations
are recorded per-task in `TASKS.md`.

### Validation

- Automated: `npm run gate` (lint, typecheck, unit tests, production build)
  and `npm run test:e2e` for auth-gate, manual-logging, scaling, snapshot,
  and TDEE golden-vector behaviour.
- Manual: signed-in manual-logging pass on a phone browser; TDEE outputs
  spot-checked against `tdeecalculator.net` examples captured during
  acceptance.

## Phase 2: AI text logging, search, and correction

### Outcome

Natural-language text estimation with Preview & Confirm, assumption notes,
automatic/selective web search, and AI correction of existing entries.

### Included work

- Unified OpenAI-compatible server client: OpenCode Go primary
  (`deepseek-v4.1-flash`), OpenRouter fallback
  (`deepseek/deepseek-v4.1-flash-1214`), retry-once-then-fallback errors
  (AC-34), Settings/provider switching by configuration (AC-5).
- Text estimation honouring explicit user-supplied values and the "My Food
  Defaults" rules in the prompt (AC-9, AC-16); Preview & Confirm with
  assumption notes (AC-14, AC-15).
- Tavily auto-search for branded Australian products, Firecrawl selective
  extraction, manual "Force web search" toggle wired up (AC-8, AC-33).
- Natural-language correction re-prompt on an existing entry (AC-20).
- Golden set of representative text meals validating tolerant accuracy
  (tolerance values are Unresolved decision U3, proposed below and locked
  at this phase's acceptance stage).

Detailed in `TASKS.md` (`P2-T1`–`P2-T8`; plan approved 2026-12-15, ready
for `/acceptance`).

### Dependencies and risks

- User-supplied OpenCode Go, OpenRouter, Tavily, and Firecrawl API keys as
  server-only env vars (U1).
- Model accuracy on Australian branded items is unproven until the golden
  set runs; remedy is an env-only model switch per Q-016.

### Exit criteria

- Text submissions (with and without forced search) reach Preview &
  Confirm and save only on confirmation; provider failure preserves input
  and retries on fallback exactly once.
- Golden-set text-meal checks pass at the approved tolerance (U3).

### Validation

- Automated: mocked-provider unit/e2e tests for estimation parsing,
  explicit-value precedence, fallback retry, search fallthrough note, and
  correction flow (AC-34 text paths).
- Manual: live-provider checks against the golden set; latency spot-check
  on the S26 Plus over the user's connection.

## Phase 3: Photo, barcode, and voice capture

### Outcome

All remaining capture methods: nutrition-label and meal photos, barcode
scanning with the agreed lookup chain, and in-app voice recording with
server transcription.

### Included work

- Photo logging: label photo + grams eaten, kJ to kcal conversion, general
  meal photos, multiple photos plus a text note, save-to-Favorites/Pantry
  capture point (AC-11); per-field unreadable/low-confidence flags in
  Preview & Confirm (AC-34).
- Barcode scanning via a cross-browser JS decoder selected by a spike on
  Firefox Android (frame-rate, low-light, damaged codes);
  Open Food Facts, then Tavily, then label-photo prompt; per-100g display
  plus grams prompt into Preview & Confirm (AC-12).
- Voice: in-app recording, server transcription via OpenRouter audio model
  (default `xiaomi/mimo-v2.6-flash`), editable transcript into the text
  path, recording retained on transcription failure (AC-13, AC-34).
- Golden set of Australian nutrition-label photos: printed label fields
  (per-100g kcal after kJ conversion, P/C/F) must match exactly before
  defaults are trusted (Q-016 consequence; tolerance decision U3).

### Dependencies and risks

- Barcode decoder library is Unresolved decision U4; the spike outcome may
  affect bundle size and camera UX.
- Photo upload size/count and timeout budgets are Unresolved decision U5.

### Exit criteria

- Label, barcode, meal-photo, and voice submissions all reach Preview &
  Confirm with assumption notes and save only on confirmation.
- Golden label set passes exact-match checks; barcode scan succeeds on
  Firefox Android for covered and uncovered products (fallback exercised).

### Validation

- Automated: mocked vision/transcription/barcode-provider tests including
  unreadable-field, empty-search, and transcription-failure paths (AC-34).
- Manual: device pass on S26 Plus in Firefox (primary), Chrome, and Brave
  for each capture method, including low-light and multi-item labels.

## Phase 4: History, favourites, trends, and gamification

### Outcome

Repeat logging without AI, trend visibility, and the lightweight habit
layer, without cluttering the minimal UI.

### Included work

- Favorites/Pantry and Recent Meals one-tap re-logging for single items and
  whole grouped meals, stamped at re-log time (AC-22; completes the
  save-from-photo path of AC-11).
- 7-day and 30-day calorie charts and averages; weight check-in log (kg)
  with trend line and optional automatic TDEE recalculation (AC-26).
- One-tap CSV and JSON export (AC-27).
- Gamification: logging streak counter, weekly target-hit dots, 7/14/30-day
  milestone badges (AC-32), using the streak/target-hit definitions in
  Unresolved decision U2 (approved with this plan on 2026-12-15).

### Dependencies and risks

- U2 definitions must be approved before this phase is detailed; backdated
  edits recomputing streaks is the main correctness risk.

### Exit criteria

- Re-logging a favourite/group reproduces frozen numbers with a fresh
  timestamp and no AI call (observable in server logs/tests).
- Charts, weight trend, export files, streaks, dots, and badges render
  from seeded multi-week data and after backdated edits.

### Validation

- Automated: unit tests for streak/hit recomputation across backdating,
  edits, deletions, goal changes, and midnight boundaries (U2 rules);
  export-content tests (CSV/JSON round-trip against fixtures).
- Manual: seeded-history visual pass; export opened in a spreadsheet and
  as JSON text.

## Phase 5: Release readiness

### Outcome

The app is the user's daily driver: production deployment on free tiers,
verified on the real device and browsers, documented, and independently
reviewed before merge/release sign-off.

### Included work

- Production Vercel deployment and Supabase production project settings;
  free-tier verification (AC-4 completion).
- Full device verification: PWA install to the S26 Plus home screen,
  full-screen launch, and clean operation in Firefox Android (primary),
  Chrome, and Brave (AC-1 completion; per-browser install quirks are
  Unresolved decision U6 until measured).
- Security pass: unauthenticated-access tests on every route family,
  secrets audit (no key in client bundles, repo, or build output; AC-3),
  session expiry/revocation drills.
- Performance pass against the budgets set in earlier phases (U5):
  input-to-preview latency, photo handling, repeat-logging speed.
- Rollback rehearsal: Vercel promotion of the previous deployment and
  Supabase migration rollback on a scratch project.
- Run documentation: setup, env-var names (values never committed),
  passcode-hash reset procedure (Q-020), daily-use failover to manual
  entry, and `/verify` then `/pr-ready` handoff.

### Dependencies and risks

- Production provisioning is user-authorized per action (push, deploy);
  nothing in earlier phases implies release authorization.
- Firefox Android PWA quirks may force manifest/display adjustments;
  recorded as U6 findings, not silently worked around.

### Exit criteria

- AC-1 to AC-35 each have automated or explicitly manual evidence recorded;
  `/verify` reports no actionable findings against the release commit.
- Rollback rehearsed once; run documentation lets the user redeploy and
  reset the passcode without the agent.

### Validation

- Automated: full `npm run gate` plus `npm run test:e2e` on the release
  commit; secrets scan of build output and repository.
- Manual: on-device install/launch/logging checklist in all three
  browsers; independent `/verify` review before `/pr-ready`.

## Unresolved decisions

Recorded rather than guessed; each blocks only its named phase task(s).

- **U1 Provisioning and secrets (Phase 1 tasks T1, T3, T11):** the user must
  create/authorise the GitHub repository, Vercel project, and Supabase
  project, and supply server-only env vars (including generating the initial
  passcode hash). Names only are planned (`.env.example`); no secret values
  are invented or committed. Local development can proceed with a locally
  generated passcode hash before cloud provisioning exists.
- **U2 Streak and target-hit definitions (Phase 4, AC-32) — approved with
  this plan on 2026-12-15:** a day counts toward the logging streak if it
  has at least one confirmed entry after all edits/deletions, evaluated on
  local calendar dates (entries store UTC timestamp plus the device-local
  date at save); the current streak runs consecutively up to today, or
  through yesterday if today has no entry yet. A day is a target-hit if it
  has an entry and its total is at or under that day's snapshot goal for
  limit goals, or at or over the snapshot goal for Bulking goals. A
  same-day goal change updates only that day's snapshot; completed past
  days never change. Streaks/dots recompute when past days are edited.
- **U3 AI accuracy tolerances and golden sets (Phases 2-3):** framework
  approved with the Phase 1 plan on 2026-12-15 —
  label-photo printed fields must match the golden label exactly (kcal
  after kJ conversion, P/C/F per 100g); text-meal estimates must land
  within a per-item tolerance set at that phase's acceptance stage from the
  golden set's observed spread. No accuracy claim is made for the Q-016
  default models until the golden sets pass. **Phase 2 targets approved
  2026-12-15 (to be encoded in `/acceptance`):** exact match (0%) for
  explicit user-supplied values (AC-9); ±10% kcal and ±15% macros (or ±2g
  when <15g) for search-backed branded Australian items; ±15% kcal and
  ±20% macros (or ±3g when <15g) for generic whole foods/meals against
  AUSNUT reference values.
- **U4 Barcode decoder library (Phase 3):** selection and Firefox Android
  camera performance (frame-rate, low light, damaged barcodes) are a spike
  task outcome, not a decision in this plan.
- **U5 Usage guardrails and budgets (Phases 2-5):** photo size/count
  limits remain unset until Phase 3 is detailed. **Phase 2 numeric budgets
  approved 2026-12-15:** Tavily search timeout 6s (max 5 results);
  Firecrawl selective scrape timeout 8s (max 1 URL per request, only when
  Tavily snippets lack complete nutrition figures, truncated to 4,000
  chars); AI provider timeout 15s primary + 15s single fallback retry
  (route `maxDuration = 60` on Vercel); max 1,000 chars per text/correction
  prompt; max 20 items per AI response; in-app soft rate limit of 20 AI
  requests/minute per session (monthly spend caps enforced at provider
  dashboards).
- **U6 PWA installability specifics (Phases 1 and 5):** manifest/display
  behaviour differences across Firefox Android, Chrome, and Brave are
  verified on device; Phase 1 ships the standard manifest and Phase 5
  records any required adjustments.
