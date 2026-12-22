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

## Phase 3: Photo, barcode, and voice capture [DONE]

Status: **Completed** — verified `PASS` at commit `bb73aaf` (2026-12-18;
verification report: `.pipeline/verify-bb73aaf.md`). Verified acceptance
criteria: AC-2, AC-3, AC-5, AC-8, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16,
AC-17, AC-22, AC-23, AC-24, AC-33, AC-34.

### Outcome

All remaining capture methods: nutrition-label and meal photos, barcode
scanning with the agreed lookup chain, and in-app voice recording with
server transcription.

### Included work

- Photo logging: label photo + grams eaten, kJ to kcal conversion, general
  meal photos, multiple photos plus a text note, save-to-Favorites/Pantry
  capture point (AC-11); per-field unreadable/low-confidence flags in
  Preview & Confirm (AC-34).
- Favorites/Pantry Phase 3 schema (AC-11 / AC-22 boundary, approved
  2026-12-18): saving a scanned packaged product stores its per-100g
  nutrition (`kcal_per_100g`, `protein_per_100g`, `carbs_per_100g`,
  `fat_per_100g`), `default_serving_grams`, and optional `barcode` (plus
  name, optional brand, and source/assumption note) so Phase 4 can support
  both one-tap re-log at the default serving and grams-first scaling.
- Barcode scanning via the `barcode-detector` WASM ponyfill backed by
  `zxing-wasm` (approved 2026-12-18 under U4) plus a manual barcode-entry
  fallback; Open Food Facts, then Tavily, then label-photo prompt; per-100g
  display plus grams prompt into Preview & Confirm (AC-12).
- Voice: in-app recording, server transcription via OpenRouter audio model
  (default `xiaomi/mimo-v2.6-flash`), editable transcript into the text
  path, 1 automatic retry on transcription failure then Retry UI with
  recording retained in memory (AC-13, AC-34).
- Golden set of Australian nutrition-label and meal photos following Phase
  2's opt-in script pattern (`npm run eval:golden:phase3`), gated on
  user-supplied photos and U1 keys (tolerances approved 2026-12-18 under U3).

Completed and archived in `TASKS.md` (`P3-T1`–`P3-T9`, verified `PASS` at
commit `bb73aaf` on 2026-12-18; see `.pipeline/verify-bb73aaf.md`). Deferred
manual/Phase 5 residuals (`P3-MV-2` live golden-set grading, `P3-MV-3` live
Postgres migration execution, `P3-MV-4` physical Samsung Galaxy S26 Plus
Firefox/Chrome/Brave device checks) remain tracked in `TASKS.md`.

### Dependencies and risks

- U3 (Phase 3 tolerances & opt-in harness), U4 (`barcode-detector` /
  `zxing-wasm` + manual fallback), U5 (photo/voice/timeout budgets), and
  the AC-11/AC-22 Favorites/Pantry schema were approved 2026-12-18.
- Physical Samsung Galaxy S26 Plus Firefox Android camera testing
  (frame-rate, low light, damaged barcodes) and live golden-set grading
  require the user's device and U1 keys; they are deferred to manual /
  Phase 5 validation while automated suites run offline with mocked
  providers and fixtures.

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

## Phase 4: History, favourites, trends, and gamification [DONE]

Status: **Completed** — verified `PASS` at commit `c696fea` (2026-12-18;
verification report: `.pipeline/verify-c696fea.md`). Verified acceptance
criteria: AC-2, AC-3, AC-11, AC-17, AC-19, AC-22, AC-23, AC-24, AC-25, AC-26,
AC-27, AC-30, AC-31, AC-32.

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

Completed and archived in `TASKS.md` (`P4-T1`–`P4-T8`, verified `PASS` at
commit `c696fea` on 2026-12-18; see `.pipeline/verify-c696fea.md`). Deferred
manual/Phase 5 residual (`P4-MV-3` live Postgres migration execution and
physical-device pass) remains tracked in `TASKS.md`.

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

## Phase 5: Release readiness [DONE]

Status: **Completed** — verified `PASS` at commit `263fce2` (2026-12-22;
verification report: `.pipeline/verify-263fce2.md`; 0 open findings).
Verified P5-AC-1..P5-AC-10 and global AC-1..AC-35 in the approved
offline/code-ready scope; P5-T1–P5-T6 implemented and recorded under
`## Completed` in `TASKS.md`. Deferred live/cloud/SQL/golden/device checks and
the rollback rehearsal remain user-executed steps in `RELEASE_CHECKLIST.md`
and are never recorded as passed.

**Scope approved 2026-12-22 (Option (a) offline/code-ready):** this automated
run ships and verifies everything that can be built and proven
offline/locally — the async store with a zero-dependency Supabase PostgREST
persistence adapter (in-memory fallback when `SUPABASE_URL` /
`SUPABASE_SERVICE_ROLE_KEY` are unset), a minimal online-only service worker
with a clean offline notice (zero offline data caching), the full security/
revocation and secrets-audit suite, the performance pass against the
approved Phase 5 thresholds, the AC-1..AC-35 evidence matrix, and the
deployment/rollback/passcode-reset runbook. Live cloud deployment, live SQL
migrations, live golden sets, the rollback rehearsal, and physical S26 Plus
device checks are explicitly deferred to the user-executed
`RELEASE_CHECKLIST.md` and are never recorded as passed here. Detailed
tasks: `TASKS.md` (`P5-T1`–`P5-T6`, completed and verified `PASS` at commit
`263fce2`; see `.pipeline/verify-263fce2.md`).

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
  generated passcode hash before cloud provisioning exists. **Phase 5 scope
  approved 2026-12-22 (Option (a) offline/code-ready):** Phase 5 ships the
  PostgREST adapter, security/secrets/perf suites, PWA service worker,
  evidence matrix, and runbook offline; live provisioning, deployment,
  SQL runs, golden sets, rollback rehearsal, and device checks move to the
  user-executed `RELEASE_CHECKLIST.md`.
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
  AUSNUT reference values. **Phase 3 targets approved 2026-12-18 (to be
  encoded in `/acceptance`):** Australian nutrition-label photos allow
  standard rounding only (±1 kcal after `kJ / 4.184` conversion and ±0.1g
  per-100g P/C/F macros); general meal photos target ±20% kcal and ±25%
  macros (or ±4g when <15g); live golden-set evaluation follows Phase 2's
  opt-in script pattern (`npm run eval:golden:phase3`) gated on
  user-supplied label/meal photos and U1 keys, while automated suites run
  offline against mocked provider transports and fixtures.
- **U4 Barcode decoder library (Phase 3) — approved 2026-12-18:** use the
  cross-browser `barcode-detector` WASM ponyfill backed by `zxing-wasm`
  (never relying on Firefox-missing native `BarcodeDetector`) plus a manual
  barcode-entry fallback (and still-image fallback if camera access is
  denied). Physical Samsung Galaxy S26 Plus Firefox Android camera
  benchmarking (frame-rate, low light, damaged barcodes) is deferred to
  manual / Phase 5 device validation.
- **U5 Usage guardrails and budgets (Phases 2-5):** **Phase 2 numeric
  budgets approved 2026-12-15:** Tavily search timeout 6s (max 5 results);
  Firecrawl selective scrape timeout 8s (max 1 URL per request, only when
  Tavily snippets lack complete nutrition figures, truncated to 4,000
  chars); AI provider timeout 15s primary + 15s single fallback retry
  (route `maxDuration = 60` on Vercel); max 1,000 chars per text/correction
  prompt; max 20 items per AI response; in-app soft rate limit of 20 AI
  requests/minute per session (monthly spend caps enforced at provider
  dashboards). **Phase 3 numeric budgets approved 2026-12-18:** max 4
  photos per submission with client-side resize/JPEG compression to
  <=1600px long edge and <=1 MB per photo (<=3.5 MB total payload, staying
  under Vercel's 4.5 MB body limit); max 60s / <=3.5 MB audio recording
  (`webm`/`mp4`/`ogg`); 20s primary + 20s single fallback retry for vision
  estimation (within Vercel `maxDuration = 60`); 6s timeout for Open Food
  Facts barcode lookup falling back to Tavily (6s timeout); 20s timeout for
  OpenRouter transcription with 1 automatic retry on failure (within
  `maxDuration = 60`), then surface Retry while keeping the in-memory
  recording (and manual typing available); all Phase 3 AI/vision,
  transcription, and Tavily-backed barcode routes share the existing 20
  req/min/session soft rate limit. **Phase 5 thresholds approved
  2026-12-22:** <=300 ms p95 local round-trip for repeat logging
  (Favorites/Pantry/Recent, zero AI) and manual entry; <=1,500 ms total
  client-side resize/compression for up to 4 photos (<=1600px long edge,
  <=1 MB each, <=3.5 MB total); <=500 ms app-side overhead for
  input-to-preview routes excluding upstream AI/search inference (bounded
  by 15s text, 20s vision/voice, 6s OFF/Tavily, 8s Firecrawl).
- **U6 PWA installability specifics (Phases 1 and 5):** manifest/display
  behaviour differences across Firefox Android, Chrome, and Brave are
  verified on device; Phase 1 ships the standard manifest and Phase 5
  records any required adjustments. **Phase 5 approach approved
  2026-12-22 (Option (a)):** add a minimal online-only service worker
  (`/sw.js`, network pass-through fetch handler, clean offline notice, zero
  offline data caching) and register it from the app to maximize
  installability across the three browsers while AC-4 remains strictly
  online-only; physical S26 Plus checks remain deferred.
