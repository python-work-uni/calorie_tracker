# Phase 5 Release Checklist

Phase 5 ships the offline/code-ready release-readiness scope (P5-T1 to P5-T6):
zero-dependency PostgREST persistence, async store/auth call sites, minimal
online-only service worker, security/session drills, secrets audit,
performance harness, and this runbook. Automated evidence below runs offline
with zero live keys; live cloud/SQL/device steps are explicitly deferred and
unchecked for the user to execute. No phase5 live/device item is recorded as
passed in this repository.

## AC-1..AC-35 evidence matrix

| AC | Requirement summary | Automated evidence in tree | Deferred live/device procedure |
|---|---|---|---|
| AC-1 | Installable full-screen PWA on S26 Plus (Firefox Android primary, Chrome, Brave) | `tests/phase5-pwa.test.mjs`, `e2e/phase5.spec.ts`, `src/app/ServiceWorkerRegister.tsx`, `public/sw.js`, `src/app/manifest.ts` | deferred P5-MV-5 physical S26 Plus install/launch in Firefox Android, Chrome, Brave |
| AC-2 | Passcode auth, 180-day hashed session, revocation, route protection | `tests/phase5-security.test.mjs`, `src/lib/auth.ts`, `src/lib/session.ts`, `e2e/phase5.spec.ts` | — |
| AC-3 | All API keys server-only, never exposed/logged | `scripts/audit-secrets.mjs`, `tests/phase5-security.test.mjs`, `tests/phase5-release.test.mjs` | deferred P5-MV-1 deployment env check |
| AC-4 | Free-tier Vercel + Supabase hosting and online-only behavior | `tests/phase5-store-postgrest.test.mjs`, `tests/phase5-release.test.mjs`, `e2e/phase5.spec.ts` | deferred P5-MV-1 free-tier verification and P5-MV-6 rollback rehearsal |
| AC-5 | Unified OpenAI-compatible AI client (OpenCode Go primary, OpenRouter fallback) | `tests/phase2-ai-client.test.mjs`, `tests/verify-fixes.test.mjs` | deferred P5-MV-3 live golden sets |
| AC-6 | Hero calories vs goal with macros beneath | `e2e/phase1.spec.ts`, `src/app/Dashboard.tsx` | — |
| AC-7 | Calorie progress colour thresholds incl. Bulking never red | `tests/logic.test.mjs` | — |
| AC-8 | Thumb-zone input bar (text, photo, barcode, voice, manual, force search) | `e2e/phase1.spec.ts`, `e2e/phase2.spec.ts`, `scripts/perf-phase5.mjs` | — |
| AC-9 | Natural-language text itemized estimate; explicit values respected | `tests/phase2-prompts-schema.test.mjs`, `tests/verify-fixes.test.mjs` | — |
| AC-10 | Manual numeric entry exact calories/macros, no AI | `e2e/phase1.spec.ts`, `scripts/perf-phase5.mjs` | — |
| AC-11 | Photo logging (label kJ/4.184 and meal photos), re-log reuse | `tests/phase3-vision.test.mjs`, `e2e/phase3.spec.ts` | deferred P5-MV-5 physical camera check |
| AC-12 | Barcode scanning cross-browser without native BarcodeDetector | `tests/phase3-barcode.test.mjs`, `e2e/phase3.spec.ts` | deferred P5-MV-5 physical camera check |
| AC-13 | In-app voice recording and server transcription | `tests/phase3-voice.test.mjs`, `e2e/phase3.spec.ts` | deferred P5-MV-5 physical microphone check |
| AC-14 | Preview & Confirm; nothing saved before confirmation | `e2e/phase2.spec.ts`, `tests/phase2-prompts-schema.test.mjs` | — |
| AC-15 | Assumption note stored and displayed on every entry | `tests/phase2-prompts-schema.test.mjs`, `e2e/phase2.spec.ts` | — |
| AC-16 | AU food defaults editable in Settings | `tests/phase2-prompts-schema.test.mjs`, `e2e/phase1.spec.ts` | — |
| AC-17 | Flat chronological day list; grouped multi-item cards | `tests/verify-fixes.test.mjs`, `e2e/phase4.spec.ts` | — |
| AC-18 | Inline entry editing | `e2e/phase1.spec.ts` | — |
| AC-19 | Grams-first proportional scaling; unit/multiplier fallback | `tests/logic.test.mjs`, `e2e/phase4.spec.ts` | — |
| AC-20 | Natural-language AI correction of existing entry | `e2e/phase2.spec.ts`, `tests/phase2-prompts-schema.test.mjs` | — |
| AC-21 | Quick delete with Undo | `e2e/phase1.spec.ts` | — |
| AC-22 | One-tap Favorites/Pantry/Recent re-log with frozen values, zero AI | `tests/phase4-favorites.test.mjs`, `e2e/phase4.spec.ts`, `scripts/perf-phase5.mjs` | — |
| AC-23 | Four metric nutrients only (kcal, protein, carbs, fat; metric units) | `tests/logic.test.mjs`, `tests/phase3-vision.test.mjs` | — |
| AC-24 | Local midnight rollover and backdating | `tests/logic.test.mjs`, `e2e/phase4.spec.ts` | — |
| AC-25 | Past day frozen target snapshot; later goals never rewrite history | `tests/verify-fixes.test.mjs`, `tests/phase5-store-postgrest.test.mjs` | deferred P5-MV-2 live SQL schema check |
| AC-26 | 7/30-day trends, weight log/trend, opt-in auto TDEE recalc | `tests/phase4-trends.test.mjs`, `e2e/phase4.spec.ts` | — |
| AC-27 | One-tap CSV/JSON export | `tests/phase4-export.test.mjs`, `e2e/phase4.spec.ts` | deferred P5-MV-4 live route check |
| AC-28 | TDEE calculator inputs (Mifflin-St Jeor / Katch-McArdle) | `tests/tdee.test.mjs` | — |
| AC-29 | TDEE outputs, macro tabs/splits, BMI, ideal weights, muscular potential | `tests/tdee.test.mjs` | — |
| AC-30 | One-tap goal selection and manual target override | `tests/verify-fixes.test.mjs`, `tests/phase5-store-postgrest.test.mjs` | — |
| AC-31 | System theme, manual toggle, AMOLED true-black dark mode | `e2e/phase1.spec.ts`, `src/app/Dashboard.tsx` | — |
| AC-32 | Streak counter, weekly target-hit dots, milestone badges | `tests/phase4-gamification.test.mjs`, `e2e/phase4.spec.ts` | — |
| AC-33 | AU branded Tavily search + selective Firecrawl + force toggle | `tests/phase2-search.test.mjs`, `tests/verify-fixes.test.mjs` | — |
| AC-34 | Failure retry/fallback, no auto-save, input preserved, no invented fields | `tests/phase2-ai-client.test.mjs`, `e2e/phase2.spec.ts`, `e2e/phase3.spec.ts` | — |
| AC-35 | Next.js App Router + TypeScript + Tailwind + Vercel + Supabase + GitHub stack | `tests/stack.test.mjs`, `tests/phase5-store-postgrest.test.mjs`, `supabase/migrations/0001_phase1_up.sql`, `supabase/migrations/0004_phase4_up.sql` | deferred P5-MV-1 deployment and P5-MV-2 live SQL |

## Deferred user-executed procedures (unchecked — never record as passed offline)

These procedures require live cloud accounts/keys, a provisioned Postgres
project, or a physical Samsung Galaxy S26 Plus. Mark each `[x]` only after
you personally complete it.

### P5-MV-1 — U1 provisioning and free-tier verification (deferred)

- [ ] **P5-MV-1 local/live provisioning (deferred):** create/use the GitHub
  remote, import the repo into a Vercel Hobby project, create the Supabase
  production and Supabase scratch projects, and apply `0001_phase1_up.sql` →
  `0004_phase4_up.sql`.
- [ ] **P5-MV-1 env vars (deferred):** set server-only Vercel env vars:
  `OPENCODE_GO_API_KEY`, `OPENROUTER_API_KEY`, `TAVILY_API_KEY`,
  `FIRECRAWL_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
  `APP_PASSCODE_HASH` (generate with `node scripts/hash-passcode.mjs`; never
  commit env values or use `NEXT_PUBLIC_`).
- [ ] **P5-MV-1 free-tier check (deferred):** deploy, sign in with the
  passcode, log an entry, reload from a second device/incognito session, and
  confirm persisted rows in Supabase plus usage in both Vercel and Supabase
  free-tier dashboards (free-tier verification).

### P5-MV-2 — live SQL migrations MV-5 / P3-MV-3 / P4-MV-3 (deferred)

- [ ] **MV-5 / P3-MV-3 / P4-MV-3 live SQL (deferred):** against the scratch
  Supabase project run `npx supabase db lint` and `npx supabase db reset`
  (applies `0001_phase1_up.sql` → `0004_phase4_up.sql`) and verify the tables
  `sessions`, `settings`, `entries`, `entry_groups`, `target_snapshots`,
  `pantry_items`, `favorite_meals`, `weight_checkins` and their columns.
- [ ] **MV-5 / P3-MV-3 / P4-MV-3 down rollback (deferred):** export via
  `/api/export` first, then apply `0004_phase4_down.sql` →
  `0003_phase3_down.sql` → `0002_phase2_down.sql` → `0001_phase1_down.sql`
  and confirm clean drops; re-apply up migrations for readiness.

### P5-MV-3 — live golden sets MV-4 / MV-6 / P3-MV-2 (deferred)

- [ ] **MV-4 / MV-6 live text golden set (deferred):** with live keys only in
  local `.env.local` (never committed) run `npm run eval:golden`, inspect
  deltas, and record p50/p95 latency.
- [ ] **P3-MV-2 live photo golden set (deferred):** with live keys and
  user-supplied photos at the manifest paths run
  `npm run eval:golden:phase3`, inspect per-case deltas, and record results.

### P5-MV-4 — live route and latency spot-checks (deferred)

- [ ] **P5-MV-4 live routes/latency (deferred):** against the deployed URL
  verify `/` redirects to `/login`, unauthenticated APIs return 401, live
  text/photo/barcode/voice routes work, manual entry failover works when
  providers are disabled, `/api/export` downloads CSV/JSON, and record S26
  Plus latency spot-checks against U5 budgets.

### P5-MV-5 — physical Samsung Galaxy S26 Plus (deferred)

- [ ] **P3-MV-4 / P4-MV-1 / P4-MV-2 physical S26 Plus (deferred):** install
  the deployed PWA in Firefox Android (primary), then Chrome and Brave;
  confirm home-screen install, standalone full-screen launch without browser
  chrome, live camera barcode scanning, voice recording, 412×915 light/AMOLED
  dark no-horizontal-scroll check, CSV/JSON export inspected in a
  spreadsheet/JSON parser, and `/sw.js` registration with a clean offline
  notice and zero stored user data.

### P5-MV-6 — Vercel/Supabase rollback rehearsal (deferred)

- [ ] **P5-MV-6 rollback rehearsal (deferred):** on Vercel promote the
  previous deployment and confirm the app serves; on the Supabase scratch
  project export via `/api/export`, apply down migrations
  `0004_phase4_down.sql` → `0003_phase3_down.sql` → `0002_phase2_down.sql` →
  `0001_phase1_down.sql`, confirm clean drops, then restore up migrations.

## Phase 10 automated evidence (render isolation and bundle reduction)

Phase 10 adds lazy barcode decoder loading, composer/voice-timer render
isolation, split/memoized advanced sections and final Phase 6–10 measurement
evidence. Automated offline evidence:

- `tests/phase10-bundle.test.mjs` — static import-graph check (decoder only via
  dynamic import), production route `/` initial decoded client JS <= 476 KB
  (measured 475.52 KB = 486,929 bytes from the 576 KB baseline), no
  `barcode-detector`/`zxing`/`BarcodeDetector` signatures in first-load
  chunks, and a separate lazy barcode chunk.
- `tests/phase10-render-isolation.test.mjs` — `MealComposer` owns
  `mealText`/`forceWebSearch`, `VoiceRecordingPanel` owns timer
  state/interval with cleanup, and History & Trends / TDEE calculator /
  Settings are memoized dedicated modules.
- `tests/phase10-evidence.test.mjs` — dependency/migration/script guard,
  TASKS.md Phase 6–10 evidence, README/RELEASE_CHECKLIST Phase 10 notes, and
  deferred manual-check integrity.
- `e2e/phase10.spec.ts` — first-load script scan, lazy decoder chunk on
  Barcode open/decode, barcode lookup/camera/upload regression, CDP
  coverage proof that composer typing, voice timer ticks and Preview & Confirm
  edits do not execute unrelated dashboard sections, and interval cleanup on
  Stop recording.
- Commands: `npm run gate`, `npm run test:e2e`, `npm run audit:secrets`,
  `npm run test:perf`, production build/smoke, and the `.next/static/` secrets
  grep. Deferred manual checks `P10-MV-1`..`P10-MV-4` (physical S26 Plus
  barcode/composer/voice checks and live/cloud smoke) remain unchecked and are
  never recorded as passed offline.

## Phase 11 automated evidence (daily gym cardio tracking)

Phase 11 adds the Gym cardio card (Technogym bike and treadmill), server-side
cardio kcal engine, `public.cardio_sessions` persistence with migration
`0005_phase11_up.sql`, hero Burned/Net, and cardio JSON/CSV export. Automated
offline evidence:

- `tests/phase11-cardio.test.mjs` — pure `calculateCardioKcal` fixed vectors
  and validation, `resolveCardioPresets` defaults (22 years / 85 kg).
- `tests/phase11-persistence.test.mjs` — memory/PostgREST cardio CRUD,
  ordering, server-computed kcal, `0005_phase11_up.sql` /
  `0005_phase11_down.sql` schema and prior-phase migration allowlists.
- `tests/phase11-actions.test.mjs` — session-guarded cardio actions and
  viewed-date dashboard data without touching food/targets/settings.
- `tests/phase11-ui.test.mjs` — Gym cardio card DOM/labels/edit/delete,
  hero Burned/Net rendering and food/gamification/TDEE isolation.
- `tests/phase11-export.test.mjs` — JSON `cardioSessions`, CSV 12-column
  compatibility plus appended cardio columns, `/api/export`, README/docs.
- `tests/phase11-evidence.test.mjs` — Phase 11 test/Playwright wiring,
  unchanged dependencies, TASKS evidence/manual/rollback integrity.
- `e2e/phase11.spec.ts` — browser flows at 412x915 and 360x800, backdating,
  edit/delete, Burned/Net, export and server-rendered reload (Playwright
  project `phase11`, port 3111, `NEXT_DIST_DIR=.next-e2e/phase11`).
- Commands: `npm run gate`, `npm run test:e2e`, `npm run audit:secrets`,
  `npm run test:perf`, production build/smoke. Deferred manual checks
  `P11-MV-1`..`P11-MV-3` below remain unchecked and are never recorded as
  passed offline.

### P11-MV-1..P11-MV-3 — deferred Phase 11 manual checks

- [ ] **P11-MV-1 live Supabase migration and export check (deferred):** on a
  provisioned Supabase project apply `0005_phase11_up.sql`, log a bike and a
  treadmill session from the deployed app, confirm `/api/export?format=json`
  contains `cardioSessions` and `/api/export?format=csv` includes cardio rows,
  then run `0005_phase11_down.sql` only after exporting data and confirm it
  drops only `public.cardio_sessions`.
- [ ] **P11-MV-2 physical S26 Plus / Firefox Android UI check (deferred):**
  verify touch targets, keyboard/numeric inputs, live estimate, edit/delete,
  session list and hero Burned/Net in light and AMOLED dark mode.
- [ ] **P11-MV-3 optional Technogym readout comparison (deferred):** compare
  calculated bike/treadmill kcal with Technogym console readings and record
  deltas if future calibration is wanted (not a Phase 11 pass criterion).

## Test inventory (phase5)

- `tests/phase5-store-postgrest.test.mjs` — async store API, PostgREST
  headers/mapping/upsert/snapshots, partial-failure cleanup, key-free errors.
- `tests/phase5-pwa.test.mjs` — cache-free online-only `/sw.js` in a VM,
  registration component/layout wiring, manifest invariants, proxy public path.
- `tests/phase5-security.test.mjs` — action guards, API route 401 matrix,
  session drills (TTL/rolling/expiry/cleanup/revocation/cookies/hashing),
  `npm run audit:secrets` fixtures and real-tree scan.
- `tests/phase5-release.test.mjs` — perf harness wiring/thresholds, README
  runbook, this checklist matrix, TASKS Phase 5 validation record.
- `e2e/phase5.spec.ts` — public `/sw.js` + manifest/icons, unauthenticated
  API/auth matrix, logout and passcode-change revocation.
