# Personal Calorie & Macro Tracker (PWA)

Single-user, mobile-first installable web app for the Samsung Galaxy S26
Plus. Calorie-first home screen, metric-only TDEE calculator, manual food
logging (Phase 1), AI natural-language text logging with web search
and correction (Phase 2), photo/barcode/voice logging (Phase 3), and
Favorites/Recent re-logging, history trends, weight check-ins, CSV/JSON
export, and gamification (Phase 4).

Planning documents: `SPEC.md` (acceptance criteria AC-1…AC-35),
`ROADMAP.md`, `TASKS.md`, `MAP.md`, `ANSWERS.md`.

## Local development

Requires Node 24+.

```bash
npm ci
cp .env.example .env.local   # fill in values there; never commit it
npm run dev                  # http://localhost:3000
```

Without `APP_PASSCODE_HASH` set (development only), sign in with the
passcode in `DEV_PASSCODE` if set, otherwise `changeme`. Production
deployments must set `APP_PASSCODE_HASH` (see below).

### Passcode hash

```bash
node scripts/hash-passcode.mjs 'your-passcode'
# paste the printed scrypt:... value as APP_PASSCODE_HASH in .env.local
# (or in the Vercel project env settings). Never commit a real passcode.
```

Losing the passcode: set a new `APP_PASSCODE_HASH` via host env access and
redeploy; all sessions are server-side and can be revoked by clearing the
`sessions` table.

## Validation commands

```bash
npm run gate        # lint + typecheck + unit/acceptance tests + production build
npm test            # acceptance suite in tests/ (node --test)
npm run test:e2e    # Playwright suite (added Phase 1 T2 scope; see TASKS.md)
npm run eval:golden # opt-in LIVE Phase 2 golden-set run; needs keys in .env.local (see below)
npm run eval:golden:phase3 # opt-in LIVE Phase 3 photo golden-set; needs keys + user photos
! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY|APP_PASSCODE_HASH" .next/static/
                    # secrets audit: build output must contain no key names/values
```

## Environment variables (names only here)

| Variable | Purpose |
|---|---|
| `AI_PRIMARY_PROVIDER` | Primary/fallback switch: `opencode_go` (default) or `openrouter` (Phase 2) |
| `OPENCODE_GO_API_KEY`, `OPENCODE_GO_MODEL` | Primary AI provider (Phase 2) |
| `OPENCODE_GO_BASE_URL` (optional) | Primary base URL override (default `https://opencode.ai/zen/go/v1`) |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | AI fallback (Phase 2) |
| `OPENROUTER_BASE_URL` (optional) | Fallback base URL override (default `https://openrouter.ai/api/v1`) |
| `TRANSCRIPTION_MODEL` | Voice transcription model (Phase 3) |
| `TAVILY_API_KEY`, `FIRECRAWL_API_KEY` | Web search/scraping (Phase 2) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Database (server-only) |
| `APP_PASSCODE_HASH` | Salted hash of the single-user passcode |

All keys are server-side only and must never use a `NEXT_PUBLIC_` prefix.

## Phase 2 AI text logging (server-side only)

- Type a meal in the bottom thumb-zone bar ("Meal description"), optionally
  tick **Force web search**, and tap **Estimate**. Nothing is saved until
  you review **Preview & Confirm** (editable items, assumption notes,
  subtotal, search-status badge, fallback notice) and tap **Confirm & Save**
  — Cancel saves nothing. Entries can be corrected later with
  **Correct with AI** on any row.
- Providers: one OpenAI-compatible client (`src/lib/ai/`) calls OpenCode Go
  primary (`deepseek-v4.1-flash`) and retries exactly once on OpenRouter
  (`deepseek/deepseek-v4.1-flash-1214`) fallback on timeout/HTTP/bad-JSON
  (100s each). Settings → **AI provider** can swap the primary and override
  model IDs (non-secret only; env vars remain the key source). A soft
  in-app limit allows 20 AI requests/minute/session.
- Web search (`src/lib/search/`): Tavily runs automatically for branded
  Australian products/chains (and when Force web search is on), skipped for
  basic whole foods. Firecrawl scrapes at most 1 page, only when snippets
  lack kcal/kJ + macro figures. Empty/failed search proceeds AI-only with
  an explicit "No web result was found" assumption note.
- On terminal AI failure your text/toggle are preserved with **Retry** and
  **Enter manually** (prefills Manual Entry from any partial values, saves
  nothing).
- Live golden-set check (opt-in, U1): with real keys in `.env.local` (never
  committed), `npm run eval:golden` grades `tests/fixtures/phase2-golden-text.json`
  against the U3 tolerances and prints deltas + p50/p95 latency. Automated
  gates (`npm run gate`, `npm run test:e2e`) never need live keys.
- Rollback (app): promote the previous Vercel deployment or revert the
  Phase 2 commits; the Phase 1 manual loop is independent of AI/search.

## Phase 3 photo, barcode, and voice capture

- **Photo** in the bottom thumb-zone bar opens **Photo capture** with
  **Nutrition label** (one photo + grams eaten, Australian per-100g panel,
  `kJ / 4.184 -> kcal`) or **Meal photo(s)** (1–4 photos + optional note,
  grouped card, My Food Defaults applied). Photos are resized/compressed
  client-side to at most 1600px long edge and 1 MB each (3.5 MB total across
  up to 4 photos) before `POST /api/ai/photo`. Unreadable/missing label fields
  stay `null`, are flagged, and block **Confirm & Save** until entered
  manually; **Retake photo** is offered. Label/preview results can be saved
  to Favorites/Pantry via `savePantryItemAction` (per-100g nutrition + default
  serving grams + optional barcode). Vision calls share the 20 req/min/session
  soft rate limit with a 20s primary + 20s fallback retry; failures preserve
  photos/note/grams with **Retry** and **Enter manually**.
- **Barcode** opens **Barcode scanner** with camera decode via the
  cross-browser `barcode-detector` WASM ponyfill (`zxing-wasm`; never native
  `window.BarcodeDetector`), plus manual **Barcode number** entry and
  **Upload barcode image** fallback. `POST /api/barcode/lookup` checks Open
  Food Facts first (6s timeout, `kJ / 4.184` conversion), falls back to
  Tavily web search (6s, shared rate limit), then on a double miss prompts
  **Photograph nutrition label** (jumps into Label Photo mode) or **Enter
  manually**. Hits show per-100g nutrition + source, ask for **Grams eaten**,
  and flow into **Preview & Confirm** (saved only on **Confirm & Save**, on
  the viewed/backdated date) with **Save to Favorites/Pantry**.
- **Voice** records in-app with `MediaRecorder` (no browser speech-recognition
  API), auto-stops at 60s, enforces 3.5 MB/MIME limits, and posts
  `{ audioBase64, mimeType, sizeBytes, durationSeconds }` to
  `POST /api/ai/transcribe`. OpenRouter transcription uses `TRANSCRIPTION_MODEL`
  (default `xiaomi/mimo-v2.6-flash`) with a 20s timeout and 1 automatic retry,
  sharing the 20 req/min/session soft limit; the transcript fills the editable
  **Meal description** box before **Estimate**. Failures retain the recording
  in memory with **Retry transcription** while manual typing stays available.
- Live golden-set check (opt-in, U1/U3): `tests/fixtures/phase3-golden-manifest.json`
  defines Australian label (±1 kcal / ±0.1g macros) and meal (±20% kcal /
  ±25% macros or ±4g under 15g) cases. With user-supplied photos at the
  manifest paths and live keys in `.env.local`, run
  `npm run eval:golden:phase3`; without them it exits with instructions and
  calls nothing. Automated `npm run gate` / `npm run test:e2e` stay offline.

## Phase 4 history, favourites, trends, and gamification

- **Favorites & Recent** (collapsed by default to keep the home screen
  minimal): open the **Favorites & Recent** button to see **Pantry** items
  (saved from Phase 3 label/barcode scans), saved **Favorites** (single items
  and grouped meals), and derived **Recent meals**. One-tap **Re-log** copies
  frozen kcal/P/C/F/portion/assumption values onto today or the viewed
  backdated date, stamps a fresh `created_at`, assigns a fresh `group_id` for
  grouped meals, and makes **zero** `/api/ai/*` or `/api/barcode/*` requests.
  Pantry re-log defaults to `default_serving_grams` or accepts custom grams
  with grams-first proportional scaling. Day entries and grouped cards have
  **Save to Favorites**.
- **Gamification (U2 definitions)**: a local calendar day counts toward the
  logging **streak** when it has at least one confirmed (non-deleted) entry
  after all edits/deletions. The current streak runs consecutively up to today,
  or through yesterday when today has no entry yet (`0` otherwise); the longest
  streak spans month/year boundaries. **Weekly target-hit dots** evaluate each
  of the last 7 local days against that date's frozen `TargetSnapshot`:
  `hit` when total kcal `<=` target for `limit` goals (Maintenance, Cutting,
  manual override) or `>=` target for `surplus` (Bulking/custom positive
  offset) goals, `miss` when outside, `empty` when no entries. **7/14/30-day
  milestone badges** recompute dynamically on backdated logs, edits,
  deletions, and undos.
- **History & Trends**: **7 days** / **30 days** toggleable SVG **Calorie
  trend chart** and averages, paired with each date's frozen historical target
  (past days never change when goals change later). The metric **Weight log**
  records `kg` check-ins (upsert on date, positive `weight_kg`), renders a
  moving-average **Weight trend chart** and net `deltaKg`, and offers the
  opt-in (default off) **Auto-recalculate TDEE on weight check-in** toggle.
  When enabled with a saved TDEE profile/selection, logging the latest weight
  recalculates via `calculateTdee` + `goalFromSelection` and updates today's
  snapshot only, never rewriting completed past days.
- **Export**: one-tap **Export CSV** and **Export JSON** in History & Trends
  download from `GET /api/export?format=csv|json` (authenticated via the
  session cookie; `401 UNAUTHORIZED`, `400 VALIDATION_ERROR` on missing/bad
  format, `Content-Disposition: attachment`, `Cache-Control: no-store`). CSV
  is RFC-4180 escaped with metric columns
  `local_date,created_at,group_id,name,kcal,protein_g,carbs_g,fat_g,grams,quantity,unit,assumption_note`.
  JSON is `schemaVersion: 1` with metric `units` and excludes soft-deleted
  entries, `passcodeHash`, session tokens, and API keys.
- **Migrations/rollback**: `supabase/migrations/0004_phase4_up.sql` creates
  `public.favorite_meals`, `public.weight_checkins` (unique `local_date`,
  positive `weight_kg`, index), and adds `tdee_profile`/`tdee_goal_selection`/
  `auto_recalc_tdee` (`default false`) to `public.settings`;
  `0004_phase4_down.sql` drops those tables and columns cleanly.

## UI refresh (Hallmark) and light gamification

- **Hallmark redesign (RYA-77):** the dashboard and login screen were rebuilt
  through the Hallmark v2.0.0 `redesign` flow, app-screen scope, genre
  `playful`, theme **Hum** (dealt 1/3): paper-and-card surfaces, one pear
  accent on the daily plate ring, the rounded **Chillax** face, and the same
  token set in the light and AMOLED dark themes. Tokens live in
  `src/app/tokens.css`, base rules in `src/app/base.css`, component recipes in
  `src/app/globals.css` (the Hallmark stamp and waivers sit at the top of that
  file), and self-hosted fonts in `public/fonts/` (served without a session
  via `src/proxy.ts` so the login screen can load them). The build log is
  `.hallmark/log.json`; `sloplint --scope app --genre playful --render`
  reports `0 FAIL, 0 WARN` (5 waived, 2 answered, 1 dismissed).
- **Light game layer:** on top of the Phase 4 streak, weekly dots, and
  7/14/30-day badges, the streak board now shows a level, an XP track, and
  three **today's goals** (log a meal, reach the protein target, land on the
  calorie target). XP is derived only from logged data: 10 XP per distinct
  day logged plus 25 XP per earned badge, and one level per 100 XP
  (`computeGamification` in `src/lib/gamification.ts`). The calorie goal uses
  the same frozen-snapshot and `limit`/`surplus` rule as the weekly dots, so
  levels and goals drop again when entries are deleted. Unit coverage is in
  `tests/ui-hallmark-gamification.test.mjs`.

## Database

Schema and down-migrations: `supabase/migrations/0001_phase1_up.sql` /
`0001_phase1_down.sql`, `0002_phase2_up.sql` / `0002_phase2_down.sql`
(adds/drops the non-secret `settings.ai_settings` jsonb column only), and
`0003_phase3_up.sql` / `0003_phase3_down.sql` (creates/drops
`public.pantry_items` for Phase 3/4 Favorites/Pantry with per-100g metric
nutrition, default serving grams, optional barcode, checks and barcode index),
and `0004_phase4_up.sql` / `0004_phase4_down.sql` (creates/drops
`public.favorite_meals` and `public.weight_checkins` and adds/drops the
`settings` TDEE auto-recalc columns), and `0005_phase11_up.sql` /
`0005_phase11_down.sql` (creates/drops `public.cardio_sessions` only).

```bash
npx supabase start        # local stack (requires Docker; Podman may work)
npx supabase db lint
npx supabase db reset     # applies migrations to the local stack
```

Until a hosted Supabase project is provisioned (ROADMAP U1), the app falls
back to a process-local in-memory store with identical shapes
(`src/lib/store.ts`) so local development works. That fallback is volatile
and is **not** production persistence.

## Deployment and rollback

- Deploy: import the GitHub repository into Vercel (free tier), set the env
  vars above in the Vercel project, apply the Supabase migrations to the
  hosted project.
- Rollback: in Vercel, promote the previous deployment; for schema
  rollback run `0005_phase11_down.sql` (drops `public.cardio_sessions` only),
  `0004_phase4_down.sql` (drops `public.favorite_meals`,
  `public.weight_checkins`, and the Phase 4 settings columns only),
  `0003_phase3_down.sql` (drops `public.pantry_items` only),
  `0002_phase2_down.sql` (Phase 2 settings only, other tables unaffected),
  and, for Phase 1, `0001_phase1_down.sql` (data loss — export first via the
  `/api/export` CSV/JSON export).
- Free-tier checklist: Vercel Hobby, Supabase free project; verify usage in
  both dashboards after first deploy.

## Phase 5 release readiness (offline/code-ready)

Phase 5 adds the production persistence adapter, security/session drills and
secrets audit, performance harness, minimal online-only service worker, and
the release/rollback runbook. No new SQL migrations are added; the existing
Phase 1–4 schema (`0001`→`0004`) is unchanged.

### Persistence: zero-dependency PostgREST adapter

- When both `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are non-empty
  (trimmed), store operations use a zero-dependency PostgREST `fetch` backend
  against `${SUPABASE_URL}/rest/v1/<table>` with `apikey` and
  `Authorization: Bearer` service-role headers (no `@supabase/supabase-js`
  dependency). Tables mapped: `sessions`, `settings`, `entries`,
  `entry_groups`, `target_snapshots`, `pantry_items`, `favorite_meals`,
  `weight_checkins`.
- When either variable is unset or blank, the process-local in-memory fallback
  is used for offline development, tests, and CI (volatile, not production
  persistence). Every store/auth operation is async and awaited by server
  call sites.

### Online-only service worker (U6)

- `/sw.js` is served publicly from `public/sw.js` with scope `/`: install
  calls `skipWaiting()`, activate calls `clients.claim()`, and the fetch
  handler is a pure network pass-through with zero caching of API responses,
  user data, HTML, or assets. Failed navigation requests return a clean,
  self-contained offline notice (HTTP 503) mentioning the connection; the app
  remains strictly online-only (AC-4).
- The client registration component is mounted in `src/app/layout.tsx`
  behind a `"serviceWorker" in navigator` guard and is enabled only in
  production builds so dev/Playwright servers are unaffected. The manifest
  keeps `display: "standalone"`, `start_url: "/"`, 192/512 icons, and
  theme/background colors with no offline-data claims.

### Security and secrets audit

- Every `/api/*` route validates the server-side session first and returns
  `401 { code: "UNAUTHORIZED" }` with no data/secret/stack leak; every Server
  Action (except `logout`) awaits `requireSession()` before any store access.
- Sessions use 180-day TTL, hashed-only server storage, rolling renewal on
  use, expiry cleanup, and revocation on logout or passcode change (all
  sessions). Cookie flags: `HttpOnly`, `SameSite=Lax`, `Path=/`,
  `Max-Age=15552000`, and `Secure` in production.
- Run `npm run audit:secrets` to scan tracked repo files, `.env*` handling,
  public/client files, and `.next/static/` build output for server-only key
  names/values (`OPENCODE_GO_API_KEY`, `OPENROUTER_API_KEY`, `TAVILY_API_KEY`,
  `FIRECRAWL_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_PASSCODE_HASH`) and
  any `NEXT_PUBLIC_` secret exposure. All keys remain server-only env vars.
- **Passcode hash reset:** generate a new hash with
  `node scripts/hash-passcode.mjs`; set a new `APP_PASSCODE_HASH` in the host
  environment, redeploy, and clear the `sessions` table to revoke all existing
  sessions.

### Deployment (Vercel Hobby + Supabase) and rollback

1. **Deploy:** push to the GitHub repository, import it into a Vercel Hobby
   project, create Supabase production and scratch projects, apply the
   `0001`→`0004` up migrations to the production database, and set
   server-only Vercel env vars: `OPENCODE_GO_API_KEY`, `OPENROUTER_API_KEY`,
   `TAVILY_API_KEY`, `FIRECRAWL_API_KEY`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `APP_PASSCODE_HASH` (and optional model/URL
   overrides). Never commit env values or use `NEXT_PUBLIC_` for keys.
2. **Rollback (app):** in Vercel promote the previous deployment (or revert
   the Phase 5 commits). The service worker stores nothing, and unsetting
   `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` returns to the in-memory
   fallback while production rows remain intact in Supabase.
3. **Rollback (database):** export data via `/api/export` first, then apply
   the down migrations in order: `0004_phase4_down.sql`,
   `0003_phase3_down.sql`, `0002_phase2_down.sql`, `0001_phase1_down.sql`.
4. **Daily-use failover:** manual entry remains available when AI/search
   providers fail or are unavailable — enter the meal manually with exact
   calories/macros and nothing is lost.
5. **Deferred live checks:** cloud provisioning/free-tier verification,
   live golden sets, live SQL runs, physical S26 Plus install checks, and the
   Vercel/Supabase rollback rehearsal are user-executed steps in
   `RELEASE_CHECKLIST.md` (never claimed as passed by offline runs).

### Phase 5 validation commands

```bash
npm run gate          # lint + typecheck + unit/acceptance tests + production build
npm run test:e2e      # Playwright e2e suite (Phases 1–5 mocked-provider suites)
npm run audit:secrets # repo + .next/static/ secrets audit
npm run test:perf     # offline production-build performance pass (approved U5 budgets)
! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY|APP_PASSCODE_HASH" .next/static/
```

## Phase 10 render isolation and bundle reduction

- **Lazy barcode decoder:** the Barcode scanner panel and its lookup UI are
  loaded only when **Barcode** is opened, and the cross-browser
  `barcode-detector` ponyfill (`zxing-wasm`) is dynamically imported from
  `src/lib/barcode/decoder.ts` only when the panel opens or a camera/image
  decode starts. Initial dashboard/first-load JavaScript chunks contain no
  `barcode-detector`/`zxing`/`BarcodeDetector` signatures; the decoder lives
  in a separate on-demand lazy chunk. Production initial decoded client JS for
  `/` is reduced from the 576 KB baseline to 475.52 KB (486,929 bytes; target
  <=476 KB, >=100 KB reduction). Manual barcode number lookup, camera
  preview start/stop, and image-upload fallback behavior are unchanged.
- **Render isolation:** the fixed bottom meal composer is its own
  `MealComposer` component owning the `Meal description` text and
  `Force web search` toggle state, so typing/toggling rerenders only the
  composer (not entries, forms, History & Trends, TDEE calculator or
  Settings). The `VoiceRecordingPanel` owns the 4 Hz recording timer state and
  interval with cleanup on stop/unmount, so timer ticks update only the timer
  display.
- **Split and memoized sections:** History & Trends, TDEE calculator and
  Settings are separate `memo(...)` components, each with its own accessible
  `aria-expanded`/`aria-controls` disclosure button and an on-demand
  lazy-loaded body. Entries/top/Favorites and
  other panels are also client-loaded on demand, on-demand handler modules keep
  action/submit flows out of the initial chunk, and dashboard server actions
  are dynamically imported when invoked, keeping unrelated state changes and
  cold-load code out of the initial interactivity path. Existing Phase 1–9
  controls, charts, export, weight log/trends, TDEE goals and Settings
  behavior are preserved.
- Validation: `tests/phase10-bundle.test.mjs`,
  `tests/phase10-render-isolation.test.mjs`, `tests/phase10-evidence.test.mjs`
  and `e2e/phase10.spec.ts` (project `phase10`, dev port 3110); full evidence
  is recorded in `TASKS.md`. Manual physical-device checks `P10-MV-1`..`P10-MV-4`
  remain user-executed and deferred.

## Phase 11 daily gym cardio tracking (Technogym bike & treadmill)

Phase 11 adds an optional daily gym cardio area. Cardio calories are stored
separately in `cardio_sessions` and never enter food entries, daily food
totals, targets/snapshots, the TDEE profile/calculator, streaks, dots,
badges, XP/quests or 7/30-day food trends.

- **Gym cardio card:** a collapsible **Gym cardio** card sits directly below
  the entries section with a segmented **Technogym bike** / **Treadmill**
  chooser, session-only Cardio age / Cardio weight fields seeded from the
  TDEE profile (`settings.tdeeProfile` via `resolveCardioPresets`) or the
  defaults 22 years / 85 kg when no valid profile exists, live
  `Estimated burn: N kcal`, inline validation, chronological session rows
  with edit-in-place/cancel/delete and date-aware backdating.
- **Technogym bike model:** resistance level 1–25 maps to
  `levelMet = 3.0 + 0.375 × (level − 1)`; optional cadence (RPM) clamps a
  factor to 0.7–1.3 (`cadence / 70`); `MET = levelMet × cadenceFactor` and
  `kcal = round(MET × 3.5 × weightKg / 200 × durationMin)`.
- **Treadmill model:** ACSM walking equation with grade
  `tan(incline degrees)`, speed `v` in m/min from the supplied distance
  (`distanceKm × 1000 / durationMin`) or speed (`speedKmh × 1000 / 60`),
  `VO2 = 3.5 + 0.1 × v + 1.8 × v × grade`, and
  `kcal = round(VO2 × weightKg / 1000 × 5.0 × durationMin)`. Cardio age is
  validated and stored per session but deliberately does not enter either
  standard gross equation.
- **Persistence and migration:** apply `0005_phase11_up.sql` to create
  `public.cardio_sessions` (with machine/range checks and a
  `(local_date, created_at)` index); the server recomputes kcal on every
  write. Rollback: export first, then run `0005_phase11_down.sql` to drop
  only `public.cardio_sessions`; for the app, revert the Phase 11 commits or
  promote the previous deployment in Vercel.
- **Hero Burned / Net:** when the viewed day has cardio above zero the hero
  shows `Burned: N kcal` and `Net: M kcal` (`food kcal − cardio kcal`,
  negative Net allowed) in both the server-rendered initial dashboard and
  the client top section. At zero cardio the existing ring, status, colors
  and macros are unchanged.
- **Export:** JSON export keeps `schemaVersion: 1` and always includes a
  chronological `cardioSessions` array (empty when none). CSV export without
  cardio is byte-identical to the existing 12-column food format; when
  cardio exists it appends the columns
  `record_type,machine,duration_min,age_years,weight_kg,resistance_level,cadence_rpm,incline_deg,speed_kmh,distance_km`
  and interleaves `food` / `cardio` rows chronologically with RFC-4180
  escaping. `/api/export` loads all cardio sessions for both formats.
- **Validation and deferred manual checks:** automated coverage lives in
  `tests/phase11-cardio.test.mjs`, `tests/phase11-persistence.test.mjs`,
  `tests/phase11-actions.test.mjs`, `tests/phase11-ui.test.mjs`,
  `tests/phase11-export.test.mjs`, `tests/phase11-evidence.test.mjs` and
  `e2e/phase11.spec.ts` (Playwright project `phase11`, port 3111,
  `NEXT_DIST_DIR=.next-e2e/phase11`). Manual checks `P11-MV-1`..`P11-MV-3`
  (live Supabase migration/export, physical device UI, optional Technogym
  readout comparison) remain deferred and user-executed; see `TASKS.md` and
  `RELEASE_CHECKLIST.md`.

## Phase status

Phases 1–5 (foundation + manual loop; AI text logging, search, correction,
Settings switcher, golden-set harness; photo, barcode, and voice capture;
Favorites/Pantry/Recent re-logging, 7/30-day trends, weight check-ins with
opt-in auto TDEE recalculation, CSV/JSON export, and streaks/dots/badges;
release-readiness PostgREST persistence adapter, online-only service worker,
security/session drills, secrets audit, and performance harness) are
implemented in this repository with automated evidence (`npm run gate`,
`npm run test:e2e`, `npm run audit:secrets`, `npm run test:perf`). Deferred
residuals tracked in `TASKS.md` and `RELEASE_CHECKLIST.md`: live-key
golden runs and on-device latency (MV-4/MV-6, P3-MV-2), live Postgres
migration execution (MV-5, P3-MV-3, P4-MV-3), manual mobile/visual and
spreadsheet checks (P4-MV-1/P4-MV-2), physical-device checks including
camera barcode scanning/voice and AC-1 install/launch (P3-MV-4, P5-MV-5),
and live U1/free-tier provisioning plus the Vercel/Supabase rollback
rehearsal.
