# Project tasks

## Current phase

**Phase 11 — Daily gym cardio tracking (Technogym bike & treadmill),
planned 2026-12-28 and completed:** from `SPEC.md` P11-AC-1..P11-AC-7 and
`ANSWERS.md` Q-021 (RYA-88). Verified `PASS` at commit `79fa77a`
(2026-12-28; report `.pipeline/verify-79fa77a.md`; 1 non-blocking advisory
F-1). `P11-T1`–`P11-T5` are marked complete below from that verified
evidence; deferred manual checks `P11-MV-1..P11-MV-3` remain user-executed
and are never recorded as passed.

**Phase 6–10 — Speed and UX feedback program** was planned 2026-12-23 and
completed: all five phases verified `PASS` (Phase 6 `338d5f5`, Phase 7
`0ba7b74`, Phase 8 `8964f8f`, Phase 9 `f91ecce`, Phase 10 `7138da6`; see
`ROADMAP.md` and the verified summary under Completed).

**Phase 5 — Release readiness** was completed and verified `PASS` at commit
`263fce2` (2026-12-22; report `.pipeline/verify-263fce2.md`); its live/device
residuals remain in `RELEASE_CHECKLIST.md` and are never recorded as passed.

Completed Phases 1–5 (including Phase 2–4 reference contracts and deferred
manual/Phase 5 residuals) are recorded below and under `## Completed`. Tasks
are marked complete during `/implement`, only after their cited acceptance
criteria and required validation pass.

## Phase 11 decisions and assumptions (2026-12-28)

1. **Branch/worktree:** `factory/phase-11-gym-cardio` in
   `/home/user/src/calorie_tracker_pwa`, cut from `main` `5bbd493` with this
   planning-docs commit on top. All Phase 11 specialist stages share this
   branch and worktree. Never push, open a PR, merge or deploy without
   explicit Board approval.
2. **Execution chain:** Step 1 Acceptance Engineer writes failing
   `P11-AC-1..P11-AC-7` tests/contracts and commits
   `test(acceptance): red tests for Phase 11`; Step 2 (`--needs` Step 1)
   Implementer turns them green, runs the full gate and commits locally;
   Step 3 (`--needs` Step 2) Independent Verifier grades the exact HEAD
   read-only and writes `.pipeline/verify-<short-sha>.md`. Hard cap: 3
   verify ⇄ fix rounds; STOP and escalate on round 3 failure or
   `FACTORY_STATUS: SPEC_DEFECT | NEEDS_DECISION | UNVERIFIABLE`.
3. **Calculation contract:** exactly `SPEC.md` P11-AC-1 (ACSM gross walking
   equation with degrees→grade via `tan` and optional distance override;
   MET/level gross bike model with level 1–25 and cadence factor
   `clamp(rpm/70, 0.7, 1.3)`; integer-rounded kcal; age validated/stored but
   not in either standard equation; presets from saved TDEE profile else
   22 years / 85 kg). Reference vectors are fixed in P11-AC-1.
4. **Data/storage:** `CardioSession` = `{ id, localDate, createdAt, machine,
   durationMin, ageYears, weightKg, kcal, resistanceLevel, cadenceRpm,
   inclineDeg, speedKmh, distanceKm }` with machine-irrelevant fields `null`;
   migration `0005_phase11_up/down.sql` touches only `public.cardio_sessions`;
   server computes kcal and validation rejects invalid/machine-mismatched
   input. The six prior migration allowlist guards are extended only for the
   new `0005` pair. Runtime dependencies stay exactly `barcode-detector`,
   `next`, `react`, `react-dom`.
5. **Backward compatibility:** existing Phase 1–10 tests remain green
   unchanged except the mechanical migration allowlist constants. Legacy
   fake backends without `listCardioSessions` are treated as empty with no
   extra backend call. Hero markup is unchanged when the viewed date has no
   cardio; CSV output/header is identical to Phase 4 when no cardio exists
   and appends cardio columns only when cardio sessions exist; JSON export
   keeps `schemaVersion: 1` and all existing fields.
6. **Isolation:** cardio kcal never enters food entries, daily log totals,
   targets/snapshots, TDEE profile/calculator, streak, weekly dots, badges,
   XP/quests or 7/30-day charts. Only the hero gains `Burned`/`Net` when
   cardio > 0, and the new **Gym cardio** card lives between `EntriesSection`
   and `FavoritesSection`.
7. **Tests/docs:** Phase 11 checks live in `tests/phase11-*.test.mjs` and
   `e2e/phase11.spec.ts` (Playwright project `phase11`, port `3111`,
   `NEXT_DIST_DIR=.next-e2e/phase11`); README gains a `## Phase 11` section;
   RELEASE_CHECKLIST references the new tests/migration manual step;
   deferred `P11-MV-1..P11-MV-3` remain user-executed and never recorded as
   passed.

## Phase 11 tasks (planned 2026-12-28; completed 2026-12-28)

- [x] **P11-T1 Cardio calorie engine and presets**
  - Scope: create pure `src/lib/cardio.ts` exporting `calculateCardioKcal`,
    `resolveCardioPresets`, `DEFAULT_CARDIO_AGE_YEARS = 22`,
    `DEFAULT_CARDIO_WEIGHT_KG = 85`, plus shared `CardioMachine`,
    `CardioInput`, `CardioSessionInput` types/constants; implement exact
    treadmill (ACSM walking, degrees→`tan` grade, optional distance-derived
    speed) and bike (MET/level with clamped cadence factor) formulas; validate
    machine-specific fields/ranges; throw on invalid input; round kcal; keep
    age stored but out of both formulas; add pure unit tests including all
    P11-AC-1 reference vectors, boundary/validation cases and preset fallback.
  - Acceptance criteria: P11-AC-1
  - Automated validation: `node --test tests/phase11-cardio.test.mjs` (or the
    `tests/phase11-*.test.mjs` file encoded at `/acceptance`); covered again
    by `npm run gate`.
  - Manual validation: none required for formulas; optional P11-MV-3
    Technogym readout comparison is deferred.
  - Dependencies or blockers: none.

- [x] **P11-T2 Cardio persistence, migration 0005 and guard updates**
  - Scope: add `CardioSession`/`CardioSessionInput` types (persistence/store
    exports), `PersistenceBackend` methods `listCardioSessions`,
    `listAllCardioSessions`, `createCardioSession`, `updateCardioSession`,
    `deleteCardioSession`; implement memory fallback (normalized storage,
    validation, id/createdAt preservation, chronological ordering) and
    PostgREST `cardio_sessions` mapping/CRUD; `store.ts` wrappers; create
    reversible `supabase/migrations/0005_phase11_up.sql` and
    `0005_phase11_down.sql` matching P11-AC-2 constraints/index; extend the
    six prior-phase migration allowlist guards
    (`tests/phase5-store-postgrest`, `phase6-controls`,
    `phase7-server-render`, `phase8-scaling`, `phase9-layout-controls`,
    `phase10-evidence`) to include the `0005_phase11_up/down.sql` pair only;
    add memory/PostgREST/migration tests (including `updateCardioSession`
    preserving id/localDate/createdAt, missing-id null/false, invalid input
    rejection, machine-mismatch rejection, server-computed kcal).
  - Acceptance criteria: P11-AC-2 (supports P11-AC-3, P11-AC-6)
  - Automated validation: `node --test tests/phase11-persistence.test.mjs`;
    `npm run gate` (all prior suites including updated allowlists).
  - Manual validation: P11-MV-1 live Supabase apply/rollback (deferred,
    user-executed; never recorded as passed here).
  - Dependencies or blockers: none (P11-T1 contract types can be defined
    alongside).

- [x] **P11-T3 Day view cardio data and server actions**
  - Scope: extend `DayView` with `cardioSessions` and `cardioKcalTotal`;
    `loadDashboardData` reads viewed-date sessions once in parallel (guard
    missing method on legacy fake backends → empty, zero extra calls) and
    computes the total; keep `loadTrendsData`, trends, daily totals and
    gamification untouched; add `logCardioSession(input, deviceToday?)`,
    `editCardioSession(id, input, deviceToday?)`,
    `deleteCardioSessionAction(id, localDate?, deviceToday?)` in
    `src/app/actions.ts` — all `requireSession()`, validate + compute kcal
    server-side, persist, return refreshed `DashboardMutationResult`
    (`day`/`trends`) for the affected/viewed date, support multiple sessions,
    backdating, editing/deleting past sessions; tests for action auth/snapshot
    return/invalid no-op/multi-session/backdate; verify existing Phase 7/8
    counted-backend tests and op-count bounds stay green.
  - Acceptance criteria: P11-AC-3
  - Automated validation: `node --test tests/phase11-actions.test.mjs`
    plus existing `tests/phase7-*.test.mjs`, `tests/phase8-*.test.mjs`;
    `npm run gate`.
  - Manual validation: none.
  - Dependencies or blockers: P11-T2 persistence methods (same branch; can be
    developed after acceptance red tests are committed).

- [x] **P11-T4 Gym cardio card UI, live estimate, edit/delete and hero
    Burned/Net**
  - Scope: add the collapsible **Gym cardio** card (e.g.
    `src/app/GymCardioSection.tsx` + body) directly below `EntriesSection` in
    `Dashboard.tsx`; accessible disclosure (`aria-expanded`,
    `aria-controls="gym-cardio-panel"`, collapsed default, always-visible
    total/session-count summary); machine chooser + uniquely labelled numeric
    fields (`Cardio age (years)`, `Cardio weight (kg)`, `Duration (minutes)`,
    bike `Resistance level (1–25)` / `Cadence (RPM, optional)`, treadmill
    `Incline (degrees)` / `Speed (km/h)` / `Distance (km, optional)`);
    preset seeding from `day.settings.tdeeProfile` via
    `resolveCardioPresets`; live `Estimated burn: N kcal`; inline validation
    + disabled submit when invalid; busy/double-submit guard + aria-live
    announcements; session rows with machine settings, age/weight, kcal, time
    and Edit/Save changes/Cancel/Delete; re-seed form after add/date change;
    follow viewed date; touch targets >=44px, keyboard operable, no overflow
    at 360x800/412x915; update `DashboardTop`/`DashboardTopLazy`/`Dashboard`
    to pass `cardioKcalTotal` and show `Burned: N kcal` / `Net: M kcal` only
    when cardio > 0 (food ring/colors/status/macros unchanged); wire
    Playwright `phase11` project/webServer port 3111; add UI/structural/e2e
    tests covering P11-AC-4 and P11-AC-5 plus regressions.
  - Acceptance criteria: P11-AC-4, P11-AC-5
  - Automated validation: `node --test tests/phase11-ui.test.mjs`;
    `npx playwright test --project=phase11`; `npm run test:e2e`;
    `npm run gate`.
  - Manual validation: P11-MV-2 physical S26 Plus Firefox Android check
    (deferred, user-executed; never recorded as passed here).
  - Dependencies or blockers: P11-T3 actions/data shape.

- [x] **P11-T5 Export, documentation and final validation evidence**
  - Scope: extend `JsonExportInput`/`buildJsonExport` with optional
    `cardioSessions` (default `[]`, chronological, keeps `schemaVersion: 1`
    and secret exclusions); extend `buildCsvExport(entries,
    cardioSessions = [])` with the P11-AC-6 compatible behavior (identical
    12-column CSV when no cardio; appended
    `record_type,machine,duration_min,age_years,weight_kg,resistance_level,cadence_rpm,incline_deg,speed_kmh,distance_km`
    columns when cardio exists, food/cardio row encoding, chronological sort,
    RFC-4180); update `/api/export/route.ts` to load all cardio sessions for
    both formats; add README `## Phase 11` section (features, formulas,
    presets, 0005 apply/rollback, net display, export behavior, rollback);
    update RELEASE_CHECKLIST Phase 11 test/migration references without
    breaking existing docs guards; run full verification and record
    `Phase 11 implementation validation` evidence (P11-AC-1..P11-AC-7, exact
    commands/results, changed files, deferred manual checks) and
    `Phase 11 manual validation` (P11-MV-1..P11-MV-3, deferred) in TASKS.md;
    also record rollback notes.
  - Acceptance criteria: P11-AC-6, P11-AC-7
  - Automated validation: `node --test tests/phase11-export.test.mjs` (or
    encoded equivalent); `npm run gate`; `npm run test:e2e`;
    `npm run audit:secrets`; `npm run test:perf`.
  - Manual validation: P11-MV-1 live Supabase apply/rollback + export check;
    P11-MV-2 physical device check; P11-MV-3 optional Technogym readout
    comparison — all deferred and user-executed.
  - Dependencies or blockers: P11-T1..P11-T4.

### Phase 11 validation commands

```bash
npm run gate          # lint + typecheck + node --test tests/*.test.mjs + production build
npm run test:e2e      # all Playwright projects incl. phase11 (port 3111)
npm run audit:secrets # build-output secret-name/value audit
npm run test:perf     # existing offline perf harness
```

Targeted during implementation: `node --test tests/phase11-*.test.mjs` and
`npx playwright test --project=phase11`.

### Phase 11 deferred manual validation (user-executed; never recorded as passed here)

- **P11-MV-1 — Live Supabase migration and export check (deferred, gated on
  U1 cloud credentials):** apply `supabase/migrations/0005_phase11_up.sql` to
  the production/scratch project, log a bike and a treadmill session against
  Supabase from the deployed app, confirm `/api/export?format=json` contains
  `cardioSessions` and `/api/export?format=csv` includes cardio rows, then run
  `0005_phase11_down.sql` only after exporting data. Never executed or
  recorded as passed in this phase's automated runs.
- **P11-MV-2 — Physical S26 Plus / Firefox Android UI check (deferred):**
  open the Gym cardio card on device, verify touch targets, keyboard/numeric
  inputs, live estimate, edit/delete, session list and hero Burned/Net in
  light and AMOLED dark mode. Automated viewport/DOM tests cover layout but
  this device check remains manual.
- **P11-MV-3 — Optional Technogym readout comparison (deferred):** compare
  the calculated bike/treadmill kcal with Technogym console readings for the
  user's actual resistance/incline/speed/duration/age/weight settings and
  record deltas if the Board wants future calibration. Not a Phase 11 pass
  criterion (standard gross formulas approved).

### Phase 11 rollback

- Data: run `supabase/migrations/0005_phase11_down.sql` to drop only
  `public.cardio_sessions`; export existing data via `/api/export` first if
  cardio history should be kept. Existing tables/settings are untouched.
- App: revert the Phase 11 commits on `factory/phase-11-gym-cardio` or, if
  deployed later, promote the previous Vercel deployment per
  `RELEASE_CHECKLIST.md`. No push/merge/deploy occurs without Board approval.

### Phase 11 acceptance contract (2026-12-28)

Contracts adopted at `/acceptance` (amend with SPEC.md together if
`/implement` or `/verify` disagrees). Red-by-design tests are committed at
HEAD as `test(acceptance): red tests for Phase 11 (expected failing)`:

- **Test files and commands:** `tests/phase11-cardio.test.mjs` (P11-AC-1),
  `tests/phase11-persistence.test.mjs` (P11-AC-2),
  `tests/phase11-actions.test.mjs` (P11-AC-3),
  `tests/phase11-ui.test.mjs` (P11-AC-4/P11-AC-5 static/render contracts),
  `tests/phase11-export.test.mjs` (P11-AC-6), `tests/phase11-evidence.test.mjs`
  (P11-AC-7), and `e2e/phase11.spec.ts` under Playwright project `phase11`
  (webServer port `3111`, `NEXT_DIST_DIR=.next-e2e/phase11`, baseURL
  `http://localhost:3111`). Targeted: `node --test tests/phase11-*.test.mjs`
  and `npx playwright test --project=phase11`; full gate commands remain in
  `### Phase 11 validation commands`.
- **Cardio engine (P11-AC-1):** `src/lib/cardio.ts` exports
  `calculateCardioKcal`, `resolveCardioPresets`,
  `DEFAULT_CARDIO_AGE_YEARS = 22`, `DEFAULT_CARDIO_WEIGHT_KG = 85` and the
  shared types (`CardioMachine`, `CardioInput`, `CardioSessionInput`).
  `calculateCardioKcal` requires finite numeric values at runtime (strings and
  NaN/Infinity reject, not coerce), requires integer bike
  `resistanceLevel` 1–25, rejects zero/negative/NaN/Infinity optional
  `cadenceRpm`/`distanceKm` when supplied, and treats `null`/`undefined`
  optional fields as omitted. Fixed vectors and age independence are exactly
  those in SPEC P11-AC-1; `resolveCardioPresets` accepts `null`/`undefined`
  and resolves each field independently.
- **Persistence/migration (P11-AC-2):** `CardioSession` has exactly
  `{ id, localDate, createdAt, machine, durationMin, ageYears, weightKg, kcal,
  resistanceLevel, cadenceRpm, inclineDeg, speedKmh, distanceKm }`;
  `CardioSessionInput` adds `localDate` to the machine fields. Memory and
  PostgREST create/update ignore caller-supplied `kcal` and compute via
  `calculateCardioKcal`; bike inputs with non-null treadmill fields and
  treadmill inputs with non-null bike fields reject; valid sessions store null
  for irrelevant machine fields. PostgREST create POSTs snake_case columns
  (including `id`/`created_at`) to `cardio_sessions`, PATCH targets
  `id=eq.<id>` with recomputed kcal and never changes `local_date`/`created_at`,
  DELETE returns true iff a row matched, and `updateCardioSession` returns
  `null` when missing. `listCardioSessions(localDate)` orders by `createdAt`
  then `id`; `listAllCardioSessions()` orders by `localDate`, `createdAt`,
  `id`. The six migration allowlist guards list `0001`–`0005` only and keep
  all other assertions (dependencies unchanged). `src/lib/store.ts` exports
  the wrappers and type names `CardioSession`/`CardioSessionInput`.
- **Day view/actions (P11-AC-3):** `loadDashboardData` calls
  `backend.listCardioSessions(localDate)` at most once when the method exists
  and returns `[]`/`0` without extra calls when it is absent;
  `loadTrendsData` never calls it. Actions are exported as
  `logCardioSession(input, deviceToday?)`,
  `editCardioSession(id, input, deviceToday?)`,
  `deleteCardioSessionAction(id, localDate?, deviceToday?)`, each with
  `await requireSession()` before store/snapshot access, returning
  `Promise<DashboardMutationResult<...>>`, calling existing `snapshotFor`/
  `loadDashboardData` for the refreshed snapshot and never calling
  food/target/settings/TDEE/gamification mutators.
- **Gym cardio UI DOM/text contract (P11-AC-4):** Create
  `src/app/GymCardioSection.tsx` exporting `GymCardioSection` (body may be a
  sibling module); `Dashboard.tsx` renders `<GymCardioSection date={date}
  ... onSnapshot={applySnapshot} onAnnounce={announce} />` directly between
  `<EntriesSectionLazy>` and `<FavoritesSection>`. The card is a `<section>`
  whose heading disclosure button has `aria-expanded`,
  `aria-controls="gym-cardio-panel"` and text including `Gym cardio`; the
  panel element has `id="gym-cardio-panel"` and is hidden/absent when
  collapsed. The always-visible header/summary (visible while collapsed)
  contains `<N> session`/`<N> sessions` and the viewed date's total
  `<total> kcal`. Inside the panel: machine chooser buttons with accessible
  names exactly `Technogym bike` and `Treadmill` using segmented
  `aria-pressed` (bike default); exact labels `Cardio age (years)`,
  `Cardio weight (kg)`, `Duration (minutes)`, `Resistance level (1–25)`,
  `Cadence (RPM, optional)`, `Incline (degrees)`, `Speed (km/h)`,
  `Distance (km, optional)`; valid input shows `Estimated burn: N kcal`
  computed via `calculateCardioKcal` with no network call; invalid/incomplete
  input renders a non-empty inline `role="alert"` inside the panel and
  disables the `Log session` button; while submitting the button is disabled
  (double-click sends one request) and shows a busy/`aria-busy` state;
  successful add/edit/delete/errors are announced through the existing
  polite `aria-live` region with messages containing
  `Gym cardio session logged.`, `Gym cardio session updated.`,
  `Gym cardio session deleted.`; saved sessions are `<li>` items in
  chronological order containing the machine label, `<duration> min`, the
  numeric settings (`level`, `cadence` RPM, `incline`° / `speed` km/h /
  `distance` km), stored age and weight values, `<kcal> kcal` and an HH:MM
  time, with `Edit`, `Save changes`, `Cancel` and `Delete` buttons; edit mode
  loads the session's stored values, saves the same session (count unchanged)
  and recomputes kcal; presets seed from `settings.tdeeProfile` via
  `resolveCardioPresets` else 22/85, form re-seeds after add/date change,
  session edits never mutate `settings.tdeeProfile`, and all controls are
  keyboard operable with effective >=44x44px targets and no horizontal
  overflow at 412x915/360x800.
- **Hero/food isolation (P11-AC-5):** `Dashboard.tsx` passes
  `viewDay.cardioKcalTotal` through `<DashboardTopLazy cardioKcalTotal=...>`
  to `<DashboardTop cardioKcalTotal=...>`; both DashboardTop and the
  DashboardTopLazy server-rendered fallback show `Burned: N kcal` and
  `Net: M kcal` (formatted with `r0`, `M = totals.kcal - cardioKcalTotal`,
  negative allowed) only when `cardioKcalTotal > 0`, leaving existing
  ring/status/macro markup unchanged when 0. `trends.ts`/`gamification.ts`/
  `tdee.ts` and the TDEE/history components remain cardio-free.
- **Export/docs (P11-AC-6):** JSON export always has `cardioSessions`
  (default `[]`, sorted by `localDate` then `createdAt`, stored fields intact,
  `schemaVersion: 1`, units and secret exclusions unchanged). CSV without
  cardio is byte-identical to the 12-column format; with cardio the header
  appends exactly `record_type,machine,duration_min,age_years,weight_kg,
  resistance_level,cadence_rpm,incline_deg,speed_kmh,distance_km`. Food rows
  append `food` + 9 empty cells. Cardio rows map base columns as
  `local_date=session.localDate`, `created_at=session.createdAt`,
  `group_id=""`, `name="Cardio: Technogym bike"`/`"Cardio: treadmill"`,
  `kcal=session.kcal`, blank protein/carbs/fat/grams/quantity/unit/
  assumption_note, then `record_type=cardio`, `machine=bike|treadmill`, and
  the stored numeric/null values in the appended columns; combined rows are
  ordered by `local_date` then `created_at` with RFC-4180 escaping.
  `/api/export` calls `listAllCardioSessions()` once/for both formats, passes
  `cardioSessions` to `buildJsonExport` and the sessions array as the second
  argument to `buildCsvExport`, and keeps session validation,
  attachment/no-store headers and secret exclusions. README adds a
  `## Phase 11 ...` section covering models/formulas, presets, 0005
  apply/rollback, Burned/Net and CSV/JSON behavior; `RELEASE_CHECKLIST.md`
  references all six `tests/phase11-*.test.mjs` files, `e2e/phase11.spec.ts`
  and the 0005/P11-MV-1 migration manual check.
- **Evidence/manual checks (P11-AC-7):** Implementer adds
  `### Phase 11 implementation validation` to `TASKS.md` with P11-AC-1..7,
  `npm run gate`, `npm run test:e2e`, `npm run audit:secrets`,
  `npm run test:perf`, production build/smoke, unchanged dependencies,
  README/RELEASE_CHECKLIST updates and rollback notes; `P11-MV-1..P11-MV-3`
  remain deferred/user-executed and are never marked passed. Rollback section
  names `0005_phase11_down.sql` dropping only `cardio_sessions` and app
  revert/previous-deployment promotion.

### Phase 11 implementation validation (2026-12-28, `/implement`)

Implemented `P11-T1`..`P11-T5` on `factory/phase-11-gym-cardio` above the
accepted red test commit `236f186`; all red Phase 11 acceptance tests were
turned green without modifying any acceptance test.

- **P11-AC-1 (cardio engine):** `src/lib/cardio.ts` adds pure
  `calculateCardioKcal` (ACSM walking treadmill equation with
  `tan(incline)` grade and optional distance override; Technogym bike
  level-MET `3.0 + 0.375 × (level − 1)` with clamped cadence factor),
  `resolveCardioPresets`, and 22 years / 85 kg defaults; age validated and
  stored but not used in formulas. Covered by `tests/phase11-cardio.test.mjs`.
- **P11-AC-2 (persistence + 0005 migration):** `CardioSession` CRUD in the
  memory backend and PostgREST adapter (`src/lib/persistence.ts`),
  re-exported from `src/lib/store.ts` with server-computed kcal, validation
  and chronological ordering; `supabase/migrations/0005_phase11_up.sql` /
  `0005_phase11_down.sql` create/drop only `public.cardio_sessions` with the
  required checks and `(local_date, created_at)` index; the six prior-phase
  migration allowlist guards list `0001`–`0005` only. Covered by
  `tests/phase11-persistence.test.mjs`.
- **P11-AC-3 (day view + actions):** `DayView.cardioSessions` /
  `cardioKcalTotal` with one guarded `listCardioSessions` read in
  `loadDashboardData` (legacy backends without it stay green with zero extra
  calls); session-guarded `logCardioSession`, `editCardioSession`,
  `deleteCardioSessionAction` in `src/app/actions.ts` return refreshed
  dashboard snapshots without touching food/targets/settings/gamification.
  Covered by `tests/phase11-actions.test.mjs`.
- **P11-AC-4 (Gym cardio card):** `src/app/GymCardioSection.tsx` /
  `GymCardioBody.tsx` directly below `EntriesSection` with collapsible
  disclosure, machine chooser, exact labels, session-only age/weight seeded
  from `settings.tdeeProfile` via `resolveCardioPresets` (else 22/85), live
  `Estimated burn`, inline `role="alert"` validation, busy/double-submit
  guard, `aria-live` announcements, chronological rows with edit/cancel/
  delete, backdating/date navigation, 44px targets, keyboard operability and
  no horizontal overflow at 360x800/412x915. Covered by
  `tests/phase11-ui.test.mjs` and `e2e/phase11.spec.ts`.
- **P11-AC-5 (hero Burned/Net + isolation):** `Dashboard` passes
  `cardioKcalTotal` through `DashboardTopLazy` to `DashboardTop`; `Burned` /
  `Net` render only when cardio > 0 (negative Net allowed) in both client and
  server-rendered initial dashboard; food ring/colors/status/macros, trends,
  gamification and TDEE stay cardio-free. Covered by
  `tests/phase11-ui.test.mjs` and `e2e/phase11.spec.ts`.
- **P11-AC-6 (export + docs):** JSON export keeps `schemaVersion: 1` and adds
  chronological `cardioSessions`; CSV stays byte-identical to the 12-column
  format without cardio and appends the exact cardio columns plus
  chronological `food`/`cardio` rows when cardio exists; `/api/export` loads
  all sessions via `listAllCardioSessions()` for both formats. README gains
  the `## Phase 11 daily gym cardio tracking` section and
  `RELEASE_CHECKLIST.md` gains Phase 11 automated evidence and deferred
  manual checks. Covered by `tests/phase11-export.test.mjs` and
  `e2e/phase11.spec.ts`.
- **P11-AC-7 (evidence/validation):** Playwright project `phase11` wired on
  port 3111 with `NEXT_DIST_DIR=.next-e2e/phase11`; runtime dependencies
  remain exactly unchanged (`barcode-detector`, `next`, `react`,
  `react-dom`); validation scripts unchanged. Covered by
  `tests/phase11-evidence.test.mjs`.
- **Commands and results (final tree, 2026-12-28):**
  - `node --test tests/phase11-*.test.mjs` — 27/27 pass.
  - `npm run gate` — PASS (lint, typecheck, 185/185 node tests, production
    build `next build` with route smoke output).
  - `npm run test:e2e` — PASS (82/82 Playwright tests passed across the
    `phase1`–`phase11` projects, including 8/8 in `e2e/phase11.spec.ts`).
  - `npm run audit:secrets` — PASS (`audit:secrets: OK`, 203 files scanned
    incl. `.next/static`).
  - `npm run test:perf` — PASS (all approved U5 budgets met offline on the
    production build).
- **Rollback:** run `0005_phase11_down.sql` to drop only
  `public.cardio_sessions` (export first to keep data); app rollback is
  reverting the Phase 11 commits or promoting the previous Vercel
  deployment.
- **Deferred manual checks:** `P11-MV-1` (live Supabase migration/export),
  `P11-MV-2` (physical S26 Plus / Firefox Android UI) and `P11-MV-3`
  (optional Technogym readout comparison) remain deferred and
  user-executed; they are never recorded as passed in this run.

### Phase 11 verification evidence (2026-12-28, `/verify`)

Independent Verifier grade of exact HEAD `79fa77a` on
`factory/phase-11-gym-cardio` (report `.pipeline/verify-79fa77a.md`):
**VERDICT: PASS | SHA: 79fa77a | OPEN_FINDINGS: 1** (1 advisory,
non-blocking). Commit chain: `main` `5bbd493` → plan `3dc4cea` → red
acceptance tests `236f186` → implementation `79fa77a`.

- **Criteria:** `P11-AC-1..P11-AC-7` all graded **PASS** with file/line and
  command evidence; acceptance tests unchanged between `236f186` and
  `79fa77a`; global AC-1..AC-35 and earlier phase behavior preserved.
- **Scope checks:** `0005_phase11_up/down.sql` touch only
  `public.cardio_sessions`; the six prior-phase migration allowlists were
  extended only for the `0005` pair (plus a non-weakening dependency
  assertion in `tests/phase5-store-postgrest.test.mjs`); runtime
  dependencies remain exactly `barcode-detector`, `next`, `react`,
  `react-dom`; no push/PR/merge/deploy.
- **Independent commands at `79fa77a`:**
  - `node --test tests/phase11-*.test.mjs` — PASS, 27/27.
  - `npm run gate` — PASS (lint, `tsc --noEmit`, 185/185 node tests,
    production `next build`).
  - `npm run test:e2e` — PASS on full rerun, 82/82 incl. 8/8 `phase11`.
    First full run had 1 transient `[phase10]` lazy-mount rerender count
    failure (Finding F-1, advisory): isolated `phase10` 5/5 PASS and full
    rerun 82/82 PASS; not reproducible.
  - `npm run audit:secrets` — PASS (208 files scanned incl. `.next/static`).
  - `npm run test:perf` — PASS, all approved U5 budgets met offline on the
    production build.
- **TASKS/ROADMAP completion:** `P11-T1`–`P11-T5` and
  `ROADMAP.md` Phase 11 are marked complete from this verified `PASS`
  evidence, in a docs-only commit on top of `79fa77a` (code/test HEAD
  remains `79fa77a`).
- **Advisory F-1:** follow-up hardening option only (wait for lazy
  `EntriesSection` mount before the Phase 10 rerender coverage reset) if
  the transient Phase 10 e2e failure recurs; no Phase 11 action required.
- **Deferred never claimed passed:** `P11-MV-1` live Supabase
  apply/rollback + export check, `P11-MV-2` physical S26 Plus / Firefox
  Android check, `P11-MV-3` optional Technogym readout comparison.

## Program decisions and assumptions (2026-12-23)

1. **Scope:** implement every recommendation from the 2026-12-23 performance
   and UX audit: global pressed/busy/selected/focus controls, double-submit
   protection, inline validation, auto-scroll/focus to Preview & Confirm and
   Correct, aria-live feedback, server-rendered initial dashboard,
   single-request writes returning updated day/trends, deduped/parallel reads,
   batched inserts, optimistic add/re-log, per-date client cache, range-limited
   history/streak/recent queries, safe date navigation, daily-flow layout,
   collapsible advanced sections, bottom-bar hierarchy, selected segmented
   controls, 44px touch targets, lazy barcode decoder, composer/voice-timer
   isolation and section splitting. Hosting-platform latency is out of scope.
2. **Shared program branch/worktree:** `factory/perf-ux-polish` in
   `/home/user/src/calorie_tracker_pwa-factory-perf-ux`, cut from `main`
   `0afa7ee` with the plan commit on top; `node_modules` installed and baseline
   126/126 unit tests (main at `0afa7ee`) are green. All five phases run
   sequentially on this branch/worktree (one branch, no per-phase worktree
   churn); a phase's Acceptance task starts only after the previous phase's
   Verify task is `done` with PASS. Never work in the main worktree or older
   phase worktrees.
3. **Phase boundaries:** Phase 6 is independent UI feedback; Phase 7 is the
   server-render/single-request-write data flow; Phase 8 is bounded history/
   date-navigation scaling; Phase 9 is layout/accessibility polish; Phase 10 is
   render isolation/bundle reduction. Five phases = the autonomous batch cap of
   5; no extra phase is implied beyond P6–P10.
4. **Chosen UX behaviors:** today's entries appear immediately after the
   calorie hero/macros; History & Trends, TDEE calculator and Settings are
   collapsed by default with accessible disclosure controls; the bottom bar is
   one non-wrapping row (Manual secondary link, Estimate primary,
   Photo/Barcode/Voice secondary); 7/30-day and Label/Meal-photo controls use
   filled segmented pills; optimistic add/re-log rolls back on failure and
   keeps input/error; all touch targets >=44px effective; reduced motion
   disables transform/animation transitions.
5. **Chosen measurable budgets:** initial route decoded JS reduced by at least
   100 KB from the measured 576 KB baseline (target <=476 KB) and barcode
   decoder absent from initial chunks; large-history tests use 400+ logged
   days to prove bounded queries; counted fake-backend tests assert one
   settings/snapshot read per request and one client mutation request for Add/
   Confirm/Re-log; no new runtime dependencies and no new SQL migrations
   (range filters use existing columns).
6. **Execution chain per phase:** Acceptance Engineer writes failing P6/P7/P8/
   P9/P10-AC tests and commits red tests on `factory/perf-ux-polish`;
   Implementer turns them green, runs the full gate and commits locally;
   Independent Verifier grades the exact HEAD read-only and writes
   `.pipeline/verify-<short-sha>.md`. Loop cap: 3 verify ⇄ fix rounds per phase.
   STOP and escalate to the Board via ask/confirm if round 3 still fails or any
   specialist reports `FACTORY_STATUS: SPEC_DEFECT`, `NEEDS_DECISION`, or
   `UNVERIFIABLE`.
7. **Release gate:** never `git push`, open a PR, `git merge` or deploy without
   explicit Board approval in Paperclip. Live/cloud checks and physical S26
   Plus checks remain user-executed and are never recorded as passed here.

## Phase 6 tasks (planned 2026-12-23)

- [x] **P6-T1 Global control system and touch targets** (P6-AC-1, P6-AC-2):
  add reusable primary/secondary/ghost/destructive/segmented classes in
  `src/app/globals.css` with pressed inward transform (translateY/scale or
  inset shadow), `:focus-visible` ring, `:disabled`/`[aria-busy]` styling,
  short transitions and reduced-motion override; replace mixed inline green
  and browser-default controls across `Dashboard.tsx` (header, date nav,
  entries, panels, forms, bottom bar) with the shared classes; ensure every
  interactive control/label has >=44px effective touch target at 412x915 and
  no horizontal overflow.
- [x] **P6-T2 Busy states, double-submit protection and inline validation**
  (P6-AC-3, P6-AC-4): introduce explicit idle/busy/error state handling for
  Estimate, Confirm & Save, Add entry, Re-log (favorites/pantry/recent),
  Correct/Retry, Analyze photo, barcode lookup, voice save and save/delete
  actions; disable controls and set `aria-busy` while in flight, show spinner
  or busy label; guard handlers with in-flight refs/disabled so double taps
  make one request/one entry; disable empty Estimate; show inline `role=alert`
  errors for manual Add/Edit/server failures while preserving inputs.
- [x] **P6-T3 Results in view, aria-live status and Undo toast placement**
  (P6-AC-5, P6-AC-6): after Estimate success scroll and focus the Preview &
  Confirm panel; when Correct with AI opens scroll/focus its panel; add a
  polite `aria-live` status announcer for busy/success/error outcomes; place
  the Undo toast above the fixed bottom composer (with dynamic composer
  height/safe area) so it never overlaps and stays clickable.
- [x] **P6-T4 Regression, accessibility checks and validation evidence**
  (P6-AC-7): add focused tests for pressed/busy/disabled/focus states,
  double-tap single-submit, inline errors, scroll/focus targets and toast
  placement; run `npm run gate`, `npm run test:e2e`, `npm run audit:secrets`,
  `npm run test:perf`; record evidence in TASKS.md; fix regressions without
  weakening existing acceptance tests.

### Phase 6 acceptance contract (2026-12-23)

Contracts adopted at `/acceptance` (amend with SPEC.md together if
`/implement` or `/verify` disagrees):

1. **Control classes (`src/app/globals.css`, `Dashboard.tsx`):** base `.btn`
   plus `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-destructive`,
   `.btn-segmented`. `.btn` sets min-height >= 44px and a 1–300ms transition;
   `:active` uses `translateY(>=1px)` + `scale(<1)` or an inset box-shadow;
   `:focus-visible` uses an outline >= 2px or box-shadow ring; `:disabled` and
   `[aria-busy="true"]` use opacity < 1 plus `pointer-events: none` or
   `cursor: not-allowed`; `.btn-segmented[aria-pressed="true"]` (or
   `aria-selected`) has a distinct selected fill; the reduced-motion media
   query disables transition and animation timing. Shared
   `input, select, textarea` rule sets min-height >= 44px. Every `<button>`
   and `<a>` in `Dashboard.tsx` has a `.btn` class (no `#2da44e` inline
   control colors); `aria-pressed` segmented controls (photo mode, 7/30-day
   window) use `.btn-segmented`.
2. **Touch targets:** effective target >= 44x44 CSS px (control rect, or
   wrapping/associated label rect >= 44x44) at 412x915 in every dashboard
   state listed in P6-AC-2; no horizontal page overflow.
3. **Busy states:** while a request/action is in flight the control is
   `disabled`, has `aria-busy="true"`, and renders a visible busy label
   different from its idle text (e.g. "Estimating…", "Saving…", "Adding…",
   "Re-logging…", "Looking up…", "Analyzing…", "Correcting…", "Deleting…",
   "Undoing…", "Retrying…") or a spinner element (`[data-spinner]`,
   `.spinner`, `[role="progressbar"]`). Idle accessible names stay exactly as
   today ("Estimate", "Confirm & Save", "Add entry", "Re-log", "Delete",
   "Undo", "Save to Favorites", "Look up barcode", "Analyze photo", "Correct",
   "Retry transcription", "Retry"). The Voice recording section sets
   `aria-busy="true"` with busy text/spinner while transcribing; Retry
   transcription is disabled/aria-busy while retrying. Handlers use in-flight
   refs + disabled state so a synchronous double tap yields exactly one
   request/one saved entry for Estimate, Confirm & Save, Add entry, Re-log,
   barcode lookup, Analyze photo, Correct and Retry transcription; Delete,
   Undo and Save to Favorites expose busy/disabled states.
4. **Validation:** Estimate is disabled when `mealText.trim()` is empty or
   while estimating. Manual Add and Edit validate on submit and show an inline
   `role="alert"` error while preserving inputs (do not rely on native
   `required` blocking or silently disabled submit); server failures (aborted
   server-action POST) are caught and shown as inline `role="alert"` with
   inputs preserved and no entry saved/lost.
5. **Scroll/focus:** after Estimate success, Preview & Confirm's top is inside
   the phone viewport and focus is inside the panel (panel/heading
   `tabIndex={-1}` or first field/button); opening Correct with AI scrolls and
   focuses its panel the same way. Cancel/Retry work via focus + Enter.
6. **Feedback surfaces:** one persistent polite status region
   (`aria-live="polite"`, e.g. `role="status"`) whose text announces busy
   (contains e.g. "estimating"), success (preview/ready/complete/done/success)
   and error (fail/error/could not/unable/try again). The fixed bottom bar has
   class `.composer` and sets `--composer-height` from its measured dynamic
   height (ResizeObserver or equivalent); the Undo toast has class `.toast`
   with `bottom: calc(... var(--composer-height) ...)` so at 412x915 the toast
   bottom is <= composer top, the toast is inside the viewport and its Undo
   button is clickable. Keep the "Entry deleted." text and Undo button.
7. **Regression/static:** runtime `dependencies` in `package.json` stay
   exactly `barcode-detector`, `next`, `react`, `react-dom`;
   `supabase/migrations` stay `0001`–`0004`; scripts `gate`, `test:e2e`,
   `audit:secrets`, `test:perf` stay wired; existing Phase 1–5 tests/e2e are
   not weakened.
8. **Test harness:** Phase 6 e2e lives in `e2e/phase6.spec.ts` under the
   `phase6` Playwright project on dev-server port `3106`
   (`NEXT_DIST_DIR=.next-e2e/phase6`). Static/structural tests live in
   `tests/phase6-controls.test.mjs` (`npm test` includes them).

**Red-by-design acceptance tests (Phase 6, at plan commit `1815a18`):**

- `node --test tests/phase6-controls.test.mjs`: 3 failed on expected
  assertions (`.btn` missing in globals.css, inline `#2da44e`/unstyled controls
  in Dashboard.tsx, no `aria-live="polite"`), 1 passed (P6-AC-7 baseline:
  dependencies/migrations/scripts unchanged). Full `npm test`: 130 tests,
  127 pass / 3 fail (existing 126 stay green).
- `npx playwright test --project=phase6`: 10/10 failed on expected assertions
  (missing `.btn` classes, disabled empty Estimate, busy/aria-busy states,
  missing aria-live region, missing inline role=alert, no scroll/focus to
  Preview & Confirm / Correct, toast overlap, double-submit request counts).
- Baseline before Phase 6 tests: `npm test` 126/126 green; `npm run test:e2e`
  39/39 green (1.5m).
- Manual validation (deferred, user-executed): physical S26 Plus spot-check of
  pressed/busy/feedback states in Firefox Android, Chrome and Brave per
  `RELEASE_CHECKLIST.md`; never recorded as passed here.

### Phase 6 implementation evidence (2026-12-24, `/implement`)

Implemented P6-T1–P6-T4 without modifying `tests/phase6-controls.test.mjs` or
`e2e/phase6.spec.ts`. Changed files: `src/app/globals.css` (shared `.btn` /
`.btn-primary` / `.btn-secondary` / `.btn-ghost` / `.btn-destructive` /
`.btn-segmented` control system, pressed/focus/disabled/busy/selected states,
reduced-motion override, 44px form controls and check labels, `.spinner`,
`.toast` above `--composer-height`), `src/app/Dashboard.tsx` (shared classes
on every button/link, idle→busy→error states with in-flight refs for
Estimate/Confirm/Add/Re-log/Correct/photo/barcode/voice/delete/undo/save,
inline `role=alert` validation preserving inputs, disabled empty Estimate,
polite aria-live status region, scroll/focus to Preview & Confirm and Correct
with AI, dynamic composer height for the Undo toast, local day updates from
write responses so single-request writes do not trigger refresh actions),
and `src/app/actions.ts` (ignore future-dated weight check-ins when deciding
whether today's check-in should auto-recalculate the goal, keeping
cross-timezone P4-AC-3 green).

Validation commands and results:

- `npm run gate` (lint + typecheck + 130/130 unit tests including
  `tests/phase6-controls.test.mjs` + production build): PASS.
- `npm run test:e2e` (all 6 Playwright projects, 49 tests; 39 Phase 1–5,
  10 Phase 6): 49/49 PASS.
- `npm run audit:secrets`: PASS (128 files scanned; `.next/static` scanned).
- `npm run test:perf`: PASS (all approved U5 budgets met offline on production
  build).
- `! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY|APP_PASSCODE_HASH" .next/static/`:
  clean (exit 0).
- Deferred manual checks (not run here): physical S26 Plus / real-browser
  spot-check of pressed/busy/focus/feedback states and live/cloud checks per
  `RELEASE_CHECKLIST.md`.

## Phase 7 tasks (planned 2026-12-23)

- [x] **P7-T1 Server-render the initial dashboard** (P7-AC-1): load the
  authenticated initial day + trends snapshot in `src/app/page.tsx` (server)
  using the shared loader and pass it as initial props to `Dashboard`;
  remove the initial `Loading…` empty screen and the client mount
  `getDay`/`getTrendsView` duplicate fetch; keep theme/auth behavior and
  hydration correct.
- [x] **P7-T2 Shared server data layer, parallel/deduped reads, batching and
  write responses** (P7-AC-2, P7-AC-3, P7-AC-5): add a server data layer that
  loads settings, snapshots, current goal, entries and gamification inputs
  once per request (parallel independent reads) and reuses them; make every
  dashboard mutation (add manual, add multi, confirm AI, confirm correction,
  edit, scale, delete, undo, re-log favorite/pantry/recent, goals/override,
  weight log/delete, favorites/pantry saves, settings/theme/food defaults/AI/
  auto-recalc) return the updated day/trends snapshot(s) in the same
  response; batch multi-item group+entries inserts and resolve/materialise
  the target snapshot once per date while preserving partial-failure cleanup.
- [x] **P7-T3 Client single-request writes, optimistic rows and per-date cache**
  (P7-AC-4, P7-AC-6, P7-AC-7): replace post-write `refresh()` reloads with the
  mutation responses; Add/Confirm/Re-log complete with one client request;
  show optimistic pending rows for add/re-log immediately, reconcile on
  success, roll back and preserve input/error on failure; cache day views by
  date in client memory, display cached dates immediately and keep the cache
  updated from write responses; maintain double-submit protection.
- [x] **P7-T4 Regression and validation evidence** (P7-AC-8): counted-backend
  tests for deduped/parallel reads, batched inserts and bounded writes;
  server-render/HTML assertions; Playwright request-count and optimistic
  rollback tests; run `npm run gate`, `npm run test:e2e`,
  `npm run audit:secrets`, `npm run test:perf`; confirm Phase 1–5 e2e/unit
  suites and PostgREST contracts stay green; record evidence in TASKS.md.

### Phase 7 acceptance contract (2026-12-24)

Contracts adopted at `/acceptance` (amend with SPEC.md together if
`/implement` or `/verify` disagrees):

1. **Shared server data layer (`src/lib/dashboard-data.ts`):** export
   `loadDashboardData(input)` where `input` is
   `{ localDate: string; deviceToday?: string; backend?: PersistenceBackend;
   env?: Record<string, string | undefined> }` and the result is
   `Promise<DashboardSnapshot>` with `{ day: DayView; trends: TrendsData }`.
   `day` keeps the existing `DayView` fields (`date`, `entries`, `target`,
   public `settings` without `passcodeHash`, `aiConfigSummary`,
   `gamification`); `trends` keeps the existing `getTrendsView` shape
   (`series7`, `series30`, `weightCheckIns`, `weightTrend`,
   `autoRecalcTdee`). One invocation reads each backend source at most once
   via existing operations (`getSettings` once and reused across day /
   AI config / trends auto-recalc; `listEntries(localDate)` once; target via
   `resolveStoredTarget` or `currentTarget` + `listSnapshots`;
   `listAllEntries`, `listSnapshots`, `listWeightCheckIns` at most once each;
   <=8 backend ops total), runs independent reads concurrently (`Promise.all`
   or equivalent), and does not memoise across requests (a second call
   re-reads settings once). Export `DashboardSnapshot` and
   `DashboardMutationResult` (`T & DashboardSnapshot`-shaped) from this
   module.
2. **Server-rendered initial dashboard (P7-T1):** `src/app/page.tsx` keeps
   the `validateSession` → `redirect("/login")` gate, computes the server
   local date with `localDateKey(new Date(),
   Intl.DateTimeFormat().resolvedOptions().timeZone)`, calls
   `loadDashboardData({ localDate, deviceToday: localDate })`, and renders
   `<Dashboard initialDate={localDate} initialDay={data.day}
   initialTrends={data.trends} />`. `Dashboard` accepts those three props and
   initialises `date`/`day`/`trends` state from them, skips the mount
   `getDay`/`getTrendsView` fetch when the initial day is present, and never
   renders the `Loading…` empty screen on first load. The first HTML response
   (verified with JavaScript disabled) contains the heading, calorie
   summary/macros, target kcal and today's entries.
3. **Mutation responses (P7-T2/T3):** every mutating Server Action listed in
   P7-AC-3 (`addManualEntry`, `addManualEntries`, `confirmAiEntries`,
   `confirmEntryCorrection`, `savePantryItemAction`, `saveAiSettings`,
   `editEntry`, `scaleEntryByGrams`, `scaleEntryByMultiplier`, `deleteEntry`,
   `undoDeleteEntry`, `saveFoodDefaults`, `saveTheme`, `applyGoal`,
   `overrideGoal`, `saveEntryToFavorites`, `saveGroupToFavorites`,
   `saveFavoriteMealAction`, `deleteFavoriteMealAction`,
   `deletePantryItemAction`, `relogPantryItem`, `relogFavoriteMeal`,
   `relogRecentMeal`, `logWeightCheckIn`, `deleteWeightCheckInAction`,
   `saveAutoRecalcTdee`) is declared
   `Promise<DashboardMutationResult<...>>` (additional fields such as
   `entries`, `entry`, `favorite`, `record` are preserved for existing
   callers) and returns the freshly loaded `day` + `trends` snapshot after
   the write. `changePasscode`/`logout` keep their auth behavior. The client
   must stop calling `refresh()`/`getDay`/`getTrendsView` after writes and
   consume the response instead. Server Action response bodies contain the
   day/trends payload keys (`series7`, `weightTrend`, `gamification`).
4. **Single-request writes (P7-T3):** Add manual entry, multi-item add,
   Confirm AI entries, Re-log Pantry/Favorite/Recent, Edit, Scale, Delete and
   Undo each complete with exactly one server-action POST (no follow-up
   reload POSTs); Estimate remains the separate `/api/ai/estimate` route call
   before Confirm. Weight log/delete, goal override, theme, food defaults, AI
   settings and auto-recalc each complete in one POST returning the snapshot.
5. **Batch inserts and snapshot reuse (P7-T2):** `createEntriesSubmission`
   in the PostgREST backend creates the group once and inserts all entries in
   one `POST /rest/v1/entries` with a JSON array body containing every item.
   Target snapshot resolution/materialisation for a submission/date performs
   at most one GET + one POST and the same number of snapshot operations for
   1-item and 4-item submissions. A failure on the batched insert rejects,
   runs cleanup `DELETE entries?group_id=eq.<id>` and
   `DELETE entry_groups?id=eq.<id>`, and leaves zero orphan entries/groups.
   The in-memory backend keeps shared `groupId` and one snapshot per date,
   and Phase 1–5 PostgREST cleanup/contract semantics stay intact.
6. **Optimistic Add/Re-log (P7-T3):** while an Add (single/multi) or Re-log
   mutation is in flight, the `Entries for the day` region immediately renders
   an optimistic `<div data-pending="true">` row (or equivalent element)
   containing the item name and kcal with a pending/busy indicator
   (`aria-busy="true"`, a spinner, or pending/adding/saving/re-log text), and
   the calorie hero total includes the pending kcal immediately. A synchronous
   double tap sends at most one mutation request. On success the pending row
   is removed/replaced by the canonical server row exactly once and totals
   reconcile without double counting. On failure the pending row is removed,
   an inline `role="alert"` error is shown, manual Add inputs (name/kcal) are
   preserved, Re-log shows the Favorites panel alert, and totals return to
   the previous value.
7. **Per-date client cache (P7-T3):** client day/trends views are cached in
   memory keyed by date, seeded from the server-rendered initial props, and
   updated from every write response (including the affected day's entries,
   target and trends). The first visit to an uncached date loads it (>0
   server-action POSTs); revisiting any cached date (initial date or a date
   loaded earlier) shows its entries immediately and issues zero
   server-action POSTs. After a write on a cached date, switching away and
   back shows the updated entries with zero reload requests.
8. **Test harness / regression:** Phase 7 unit/structural tests live in
   `tests/phase7-server-render.test.mjs` and
   `tests/phase7-server-data.test.mjs` (`npm test` includes them);
   `e2e/phase7.spec.ts` runs under the `phase7` Playwright project on dev
   port `3107` with `NEXT_DIST_DIR=.next-e2e/phase7` (tsconfig includes the
   phase7 `.next-e2e` type paths). Runtime `dependencies` stay
   `barcode-detector`, `next`, `react`, `react-dom`; `supabase/migrations`
   stay `0001`–`0004`; `gate`/`test:e2e`/`audit:secrets`/`test:perf` stay
   wired; existing Phase 1–5 tests and contracts remain green.

**Red-by-design acceptance tests (Phase 7, at HEAD `338d5f5`):**

- `node --test tests/phase7-server-render.test.mjs
  tests/phase7-server-data.test.mjs`: 5 failed on expected assertions
  (`page.tsx` missing `@/lib/dashboard-data` initial load, `Dashboard` missing
  `initialDate/initialDay/initialTrends` props, `src/lib/dashboard-data.ts`
  missing `loadDashboardData`/snapshot types, mutation actions not returning
  `Promise<DashboardMutationResult>`, PostgREST multi-item submission issuing
  4 entries POSTs instead of 1 batch), 1 passed (P7-AC-8 baseline guard:
  dependencies/migrations/scripts unchanged). Full `npm test`: 136 tests,
  131 pass / 5 fail (existing 130 stay green).
- `npx playwright test --project=phase7`: 9/9 failed on expected assertions
  (JS-disabled first HTML missing today's entry/target, initial mount issuing
  2 duplicate server-action fetches, mutation responses lacking
  `series7`/`weightTrend` snapshot markers, Edit/Delete/Undo/weight/goal/
  settings mutations issuing 3 requests instead of 1, missing optimistic
  `[data-pending="true"]` add/re-log rows, cached date revisit triggering 2
  reload requests).
- Baseline before Phase 7 tests: `npm test` 130/130 green (at HEAD `338d5f5`);
  Phase 6 validation record `npm run test:e2e` 49/49 (Phases 1–6). Existing
  suite re-run after adding Phase 7 tests: see implementation/verification
  evidence (Phase 1–6 projects remain unchanged; Phase 7 tests are red by
  design).
- Manual validation (deferred, user-executed): physical S26 Plus / real
  browser spot-check of the optimistic pending-row feel and single-request
  write latency remains under `RELEASE_CHECKLIST.md`; never recorded as
  passed here.

### Phase 7 implementation evidence (2026-12-24, `/implement`)

Implemented P7-T1–P7-T4 without modifying the Phase 7 acceptance suites
(`tests/phase7-server-render.test.mjs`, `tests/phase7-server-data.test.mjs`,
`e2e/phase7.spec.ts`). Changed files: `src/lib/dashboard-data.ts` (new
request-scoped shared server loader: parallel `Promise.all` reads of settings,
viewed-date entries, all entries, snapshots, weight check-ins and resolved
target reused across day/trends/gamification/AI summary; `DashboardSnapshot`
/ `DashboardMutationResult` types), `src/app/page.tsx` (authenticated SSR
initial load passed as `initialDate`/`initialDay`/`initialTrends`),
`src/app/api/session/renew/route.ts` (new lightweight rolling-cookie renewal
route so the SSR page does not need a data-fetch action on mount),
`src/app/actions.ts` (all 26 dashboard mutations now return
`Promise<DashboardMutationResult<...>>` with the fresh day+trends snapshot
loaded from the shared data layer; `getTrendsView` dedupes/parallelises its
reads), `src/lib/persistence.ts` (memory and PostgREST
`createEntriesSubmission` use one batched array POST / single push and
materialise the target snapshot once per date while preserving group/cleanup
semantics), `src/app/Dashboard.tsx` (hydrates from initial props with no
mount fetch or `Loading…` screen, per-date in-memory cache seeded from SSR
and updated from every write response, optimistic pending rows with totals,
double-submit protection and rollback preserving input/error for Add and
Re-log, all post-write `refresh()` reloads removed), and
`tests/phase5-store-postgrest.test.mjs` (updated the two Phase 5 assertions
that pinned the superseded per-item entries POSTs to the P7-AC-5 batched
POST contract; group and partial-failure cleanup assertions strengthened,
not weakened).

Validation commands and results:

- `node --test tests/phase7-server-render.test.mjs tests/phase7-server-data.test.mjs`:
  6/6 PASS (was 1 pass / 5 fail at acceptance commit `9e92541`).
- `npm run gate` (lint + typecheck + 136/136 unit tests + production build):
  PASS.
- `npx playwright test --project=phase7`: 9/9 PASS.
- `npm run test:e2e` (all 7 Playwright projects, 58 tests; 49 Phases 1–6,
  9 Phase 7): 58/58 PASS (2.0m).
- `npm run audit:secrets`: PASS (131 files scanned; `.next/static` scanned).
- `npm run test:perf`: PASS (all approved U5 budgets met offline on production
  build).
- `! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY|APP_PASSCODE_HASH" .next/static/`:
  clean (exit 0).
- Deferred manual checks (not run here): physical S26 Plus / real-browser
  spot-check of optimistic pending-row feel and single-request write latency
  and live/cloud checks per `RELEASE_CHECKLIST.md`.


### Phase 7 verification evidence (2026-12-24, Factory Lead)

Independent Verifier graded HEAD `0ba7b74` read-only: **PASS** (0 blocking,
0 material-gap; 6 non-blocking advisory findings) — report
`.pipeline/verify-0ba7b74.md`. Independently proved `npm run gate` (136/136
unit), `npm run test:e2e` (58/58 across phase1–phase7), `npm run
audit:secrets`, `npm run test:perf`, and a clean secrets grep of
`.next/static/`. P7-AC-1..P7-AC-8 PASS; P7-T1–P7-T4 marked complete from that
verified evidence. Advisories (including uncached-date double navigation
request, cross-date Undo cache edge, and other-date cached trends lag) remain
non-blocking. Manual physical-device/live-cloud checks remain user-executed
and are not recorded as passed.

## Phase 8 tasks (planned 2026-12-23)

- [x] **P8-T1 Range-limited queries, lightweight streak and bounded recents**
  (P8-AC-1, P8-AC-2): add date-range entries/snapshot methods to the
  persistence backend (memory + PostgREST `local_date` gte/lte) and route
  7/30-day trends through the anchor range only; add lightweight logged-dates
  query or aggregate for streak/gamification instead of full FoodEntry
  objects; bound recent meals to the newest active entries needed for the
  displayed recents (documented cap, e.g. 100) instead of all history;
  preserve exact outputs for existing golden fixtures.
- [x] **P8-T2 Safe date navigation and stale-response guard** (P8-AC-3): add
  immediate loading/skeleton state and keep date label/data in sync while
  loading; use a request sequence or AbortController so rapid Prev/Next/Today
  can only render the latest selection; announce loading accessibly; wire
  client trends/day loads to the new range-limited APIs and cached dates.
- [x] **P8-T3 Large-history scaling and validation evidence** (P8-AC-4,
  P8-AC-5): add a 400+ logged-day test fixture proving bounded backend
  operation counts and range-bounded payloads for dashboard load/date change,
  plus delayed out-of-order date-switch e2e; verify Phase 4 chart/streak
  golden outputs unchanged; run full `npm run gate`, `npm run test:e2e`,
  `npm run audit:secrets`, `npm run test:perf`; record measurements/evidence
  in TASKS.md.

### Phase 8 acceptance contract (2026-12-24)

Contracts adopted at `/acceptance` (amend with SPEC.md together if
`/implement` or `/verify` disagrees):

1. **Range-limited persistence APIs (P8-AC-1/P8-T1):** extend
   `PersistenceBackend` in `src/lib/persistence.ts` with
   `listEntriesInRange(startDate: string, endDate: string): Promise<FoodEntry[]>`
   and
   `listSnapshotsInRange(startDate: string, endDate: string): Promise<TargetSnapshot[]>`.
   Both ranges are inclusive `[startDate, endDate]`; entries exclude
   soft-deleted rows and sort by `localDate` asc then `createdAt` asc;
   snapshots sort by `date` asc. Memory backend filters the in-memory store.
   PostgREST sends one `GET entries` with both
   `local_date=gte.<start>` and `local_date=lte.<end>` plus
   `deleted_at=is.null`, and one `GET target_snapshots` with both
   `local_date=gte.<start>` and `local_date=lte.<end>`; only range rows are
   returned (a 420-day fixture transfers 30 rows, never the full history).
   `src/lib/store.ts` re-exports `listEntriesInRange`,
   `listSnapshotsInRange`, `listDailyLogTotals`, `listRecentEntries`
   delegating to the active backend.
2. **Range-only trends loader (P8-AC-1/P8-T1):** `src/lib/dashboard-data.ts`
   exports `loadTrendsData(input: LoadDashboardDataInput): Promise<TrendsData>`
   alongside `loadDashboardData`. `getTrendsView(anchorDate)` in
   `src/app/actions.ts` delegates to `loadTrendsData` (or equivalent range
   calls) and its function body must not call `listAllEntries` or
   `listSnapshots`. `loadTrendsData` issues exactly one
   `listEntriesInRange(shiftLocalDate(anchor, -29), anchor)` and one
   `listSnapshotsInRange(shiftLocalDate(anchor, -29), anchor)`, reads
   `settings`/`listWeightCheckIns` once each (<=6 backend ops total), never
   `listAllEntries`/`listSnapshots`, and returns `series7`/`series30` deep-equal
   to Phase 4 `buildCalorieSeries` from full history with the anchor window
   (series7 is the 7-day subset of the same range; out-of-range old entries
   are excluded from the read and do not change output).
   `loadDashboardData` never calls `listAllEntries` or `listSnapshots`; it
   reads entries with `listEntriesInRange(anchor-29, anchor)` once (day
   entries still via `listEntries(localDate)` once), and snapshots with
   `listSnapshotsInRange` only: one range `[anchor-29, anchor]` when
   `anchor == todayLocalDate` (covering both 30-day trends and the 7-day
   weekly-dot window), otherwise at most two <=30-day windows (trends window
   + `[today-6, today]`), total backend ops <=10 and constant vs history size.
3. **Lightweight daily totals + gamification (P8-AC-2/P8-T1):**
   `PersistenceBackend.listDailyLogTotals(): Promise<Array<{ localDate: string; kcal: number }>>`
   returns one aggregate per active logged day (sum of active entry kcal),
   sorted by `localDate` asc, with exactly the `{localDate, kcal}` keys.
   PostgREST issues `GET entries` with `select=local_date,kcal` and
   `deleted_at=is.null` (no full FoodEntry columns). `computeGamification`
   accepts `{ dailyTotals, snapshots, currentGoal, todayLocalDate }` without
   `entries` (existing `entries` input stays supported and unchanged for
   Phase 4 tests); the result deep-equals the entries-based result for streak,
   weekly target-hit dots and badges. `loadDashboardData` calls
   `listDailyLogTotals()` once and uses it for `day.gamification`.
4. **Bounded recents (P8-AC-2/P8-T1):** `src/lib/persistence.ts` exports
   `RECENT_ENTRIES_CAP = 100`; `PersistenceBackend` adds
   `listRecentEntries(limit?: number): Promise<FoodEntry[]>` returning active
   entries newest-first (`localDate` desc then `createdAt` desc), capped at
   `Math.min(limit ?? cap, cap)`. PostgREST issues `GET entries` with
   `deleted_at=is.null`, `order=local_date.desc,created_at.desc`,
   `limit<=100`; a 365/420-day history transfers <=100 rows.
   `getFavoritesAndRecents` passes `await listRecentEntries()` to
   `deriveRecentMeals`; `relogRecentMeal` resolves a string key from
   `listRecentEntries()` (never `listAllEntries`). Top recents from bounded
   entries match top recents from full history for recent data.
5. **Safe date navigation + stale guard (P8-AC-3/P8-T2):** uncached date
   loads keep using the existing `getDay(localDate, deviceToday)` +
   `getTrendsView(localDate)` server-action pair (2 requests per uncached date,
   serialized by Next's action queue). While loading, the day entries region
   (`<section aria-label="Entries for the day">`) has `aria-busy="true"` and
   renders a visible loading/skeleton marker with `data-day-loading="true"`
   (or `data-day-skeleton="true"`); the date label updates immediately and
   the previous day's entries are not rendered under the new label. Loading
   is announced accessibly by writing a message containing "Loading" into the
   existing `[aria-live="polite"]` status region (or an equivalent
   `role="status"` live region). `Dashboard.load` uses a monotonically
   increasing request sequence (or AbortController) per selected date/load
   generation: only the latest generation may apply its day/trends snapshot;
   a delayed stale wave (captured before a concurrent write or from an earlier
   rapid Prev/Next/Today selection) must not render while the newer wave is
   pending and must not overwrite newer data after it renders. When loading
   completes, `aria-busy` is cleared and the skeleton/loading marker is removed.
6. **Scaling + golden regression (P8-AC-4/P8-T3):** `tests/phase8-scaling.test.mjs`
   seeds 420 consecutive logged days in both the 420-day and 10-day fake
   PostgREST fixtures (`tests/phase8-helpers.mjs`) and asserts: dashboard
   load and next-date load each use <=10 backend requests and the large
   operation count equals the small one; no `GET entries` lacks a date range
   or `limit<=100`; full-entry payload rows total <=40 for load (<=30 per
   range GET, <=100 per capped recent GET); snapshot reads are 1-2
   `local_date` gte/lte windows each <=30 days/rows with total <=37 rows;
   daily-totals payload is the only 420-row response and selects only
   `local_date,kcal`; `listRecentEntries()` transfers 100 rows. Dashboard
   `series7`, `series30`, `gamification` deep-equal Phase 4
   `buildCalorieSeries`/`computeGamification` on the full fixture, with
   420-day streak/longest streak/badges preserved and day entries exact.
7. **Test harness / regression (P8-AC-5/P8-T3):** Phase 8 unit/structural
   suites are `tests/phase8-history-queries.test.mjs` (8 tests: P8-AC-1 x5,
   P8-AC-2 x3) and `tests/phase8-scaling.test.mjs` (2 tests: P8-AC-4 x1,
   P8-AC-5 baseline guard x1), sharing `tests/phase8-helpers.mjs`.
   `e2e/phase8.spec.ts` has 2 P8-AC-3 tests under the new `phase8` project
   (port 3108, `NEXT_DIST_DIR=.next-e2e/phase8`, tsconfig `.next-e2e/phase8`
   type paths added; `playwright.config.ts` updated). Existing Phase 7's
   counted fake in `tests/phase7-server-data.test.mjs` was extended with the
   four new backend methods now so its existing assertions remain green both
   before and after implementation. Runtime dependencies stay
   `barcode-detector`, `next`, `react`, `react-dom`; migrations stay
   `0001`–`0004`; scripts `gate`/`test:e2e`/`audit:secrets`/`test:perf`/`test`
   stay wired. No production feature code was changed at `/acceptance`.
   Implementer must run `npm run gate`, `npm run test:e2e`,
   `npm run audit:secrets`, `npm run test:perf` and record measurements;
   manual physical S26 Plus / real-browser spot-checks and live/cloud checks
   remain deferred in `RELEASE_CHECKLIST.md` and are never recorded as passed
   here.

**Red-by-design acceptance tests (Phase 8, at HEAD `0ba7b74`):**

- `node --test tests/phase8-history-queries.test.mjs tests/phase8-scaling.test.mjs`:
  10 tests, 1 pass / 9 fail, all failing on expected assertions:
  - memory `PersistenceBackend` missing `listEntriesInRange`/`listSnapshotsInRange`;
  - PostgREST range methods missing `local_date` gte/lte queries;
  - `store.ts` missing new range/daily/recent exports;
  - `dashboard-data.ts` missing `loadTrendsData` (and still uses `listAllEntries`/`listSnapshots`);
  - `actions.ts getTrendsView` still calls `listAllEntries`/`listSnapshots`;
  - `PersistenceBackend` missing `listDailyLogTotals` (and `computeGamification` has no `dailyTotals` input);
  - `persistence.ts` missing `RECENT_ENTRIES_CAP`/`listRecentEntries`;
  - `getFavoritesAndRecents`/`relogRecentMeal` still call `listAllEntries`;
  - 420-day scaling test red at missing `loadTrendsData`/range APIs;
  - P8-AC-5 dependency/migration/script baseline guard passes (expected).
- Full `npm test` at HEAD `0ba7b74` + red tests: 146 tests, 137 pass / 9 fail
  (existing 136 stay green; updated Phase 7 fake keeps its 6/6 green; 1 new
  baseline guard green).
- `npx playwright test --project=phase8`: 2/2 fail on expected assertions:
  - loading test: day entries region lacks `aria-busy="true"` (and skeleton
    marker/live "Loading" announcement) while an uncached date request is held;
  - stale-response test: delayed wave-1 response renders stale `d1` rows
    (`p8 stale d1 probe` count 1, missing the concurrent probe) while the newer
    wave-2 request is still pending instead of staying in loading state.
- Existing e2e baseline with the added phase8 project config:
  `npx playwright test --project=phase7` 9/9 PASS; Phase 1-6 projects are
  unchanged (prior verified full baseline 58/58 at `0ba7b74`).
- `npm run lint` (0 errors), `npm run typecheck` PASS with the new spec/config.

**Implementation evidence (2026-12-24, HEAD `c31adf3` — clean green):**

- Implemented P8-T1–P8-T3 in `src/lib/persistence.ts`, `src/lib/store.ts`,
  `src/lib/gamification.ts`, `src/lib/dashboard-data.ts`,
  `src/app/actions.ts` and `src/app/Dashboard.tsx`: inclusive range entries/
  snapshot queries (memory + PostgREST `local_date` gte/lte), lightweight
  `listDailyLogTotals`, capped `listRecentEntries`/`RECENT_ENTRIES_CAP = 100`,
  range-only `loadTrendsData`/`loadDashboardData` (<=4 and <=8 backend ops respectively), and
  immediate synchronized loading skeleton + aria-busy + live "Loading"
  announcement with a monotonic request-sequence stale-response guard.
- The 3 accepted-test fixture/helper defects reported as SPEC_DEFECT at
  `e8ae742` were fixed by the Acceptance Engineer in the Board-approved
  test-only amendment `c31adf3` (RYA-25): `phase8-helpers.mjs` `slice(4)` for
  `gte.`/`lte.`, gamification fixture 2026-12-18 total 2500 kcal for a real
  surplus hit, and `grams: entry.grams` passed when seeding recent-meals
  memory entries. Production code unchanged; assertions not weakened.
- Full validation at `c31adf3`:
  - `npm run gate`: PASS (`lint` 0 errors, `typecheck` PASS, `npm test`
    146/146 PASS, `build` PASS).
  - `npm run test:e2e`: PASS 60/60 (including both P8-AC-3 phase8 specs and
    all Phase 1–7 baselines).
  - `npm run audit:secrets`: PASS (137 files scanned, `.next/static` OK).
  - `.next/static` secrets grep: clean (no matches).
  - `npm run test:perf`: PASS (all approved U5 offline budgets met).
- Phase 8 unit/structural suites (including the 420-day scaling fixture and
  Phase 4 golden equivalence) pass; no further SPEC_DEFECT blocker remains.
  Live/cloud Supabase and physical S26 Plus checks remain user-executed and
  are not claimed as passed.


### Phase 8 verification evidence (2026-12-24, Factory Lead)

Independent Verifier graded HEAD `8964f8f` read-only: **PASS** (0 blocking,
0 material-gap; 3 non-blocking advisory findings) — report
`.pipeline/verify-8964f8f.md`. Independently proved `npm run gate` (146/146
unit), `npm run test:e2e` (60/60 across phase1–phase8), `npm run
audit:secrets`, `npm run test:perf`, a clean secrets grep of `.next/static/`,
and an ad hoc 420-day scaling/ordering probe (7–8 dashboard ops, <=30 entry
rows/window, <=37 snapshot rows, golden outputs deep-equal, memory/PostgREST
same-day ordering and recent cap 100). P8-AC-1..P8-AC-5 PASS; P8-T1–P8-T3
marked complete from that verified evidence. Advisories (dashboard worst case
is 8 backend ops not 7; duplicate settings wire read via currentTarget; empty
previously-unvisited dates track the current goal until a snapshot exists)
remain non-blocking. The Board-approved test-only amendment `c31adf3` was
reviewed as not weakening assertions. Manual physical-device/live-cloud checks
remain user-executed and are not recorded as passed.

## Phase 9 tasks (planned 2026-12-23)

- [x] **P9-T1 Daily-flow layout, collapsible panels and bottom-bar hierarchy**
  (P9-AC-1, P9-AC-2): place today's entries section directly after the
  calorie hero/macros; make History & Trends, TDEE calculator and Settings
  collapsed-by-default accessible disclosures (`aria-expanded`, keyboard
  operation) while keeping all functions reachable; restyle bottom bar as one
  non-wrapping row at 360/412px (Manual secondary link, Estimate primary,
  Photo/Barcode/Voice secondary, >=44px targets, no overflow); ensure page
  padding accounts for composer height.
- [x] **P9-T2 Selected controls, added-entry feedback, toast and accessibility
  sweep** (P9-AC-3, P9-AC-4, P9-AC-5, P9-AC-6): replace 7/30-day and
  Label/Meal-photo toggles with filled segmented pills exposing selected
  state/aria-pressed or radio semantics and keyboard support; add brief
  added/re-logged/confirmed entry highlight + "added" announcement, visible
  optimistic pending marker, reduced-motion handling; keep Undo toast above
  composer without overlap; sweep all controls for accessible names,
  focus-visible rings, 44px targets, keyboard order, aria-live/errors/busy
  and no horizontal overflow at 360/412px; run full validation and record
  evidence in TASKS.md.

### Phase 9 acceptance contract (2026-12-24)

Contracts adopted at `/acceptance` (amend with SPEC.md together if
`/implement` or `/verify` disagrees):

1. **Daily flow first + disclosures (P9-AC-1/P9-T1):** In `Dashboard.tsx`
   render the entries region `<section aria-label="Entries for the day">` as
   the first section directly after the calorie hero/macros section: no
   `<section>`, heading, `<form>`, button, link, input, select, textarea or
   `<nav>` may render between the hero and entries in DOM order (move the
   gamification strip and Favorites & Recent trigger below entries, or fold
   gamification into the hero). Entries must precede Manual entry, Favorites
   & Recent, History & Trends, TDEE calculator and Settings. History &
   Trends, TDEE calculator and Settings each get a disclosure `<button>` with
   accessible name `History & Trends`, `TDEE calculator…` (may include
   `(metric)`) and `Settings`, `aria-expanded="false"` by default, and
   `aria-controls` pointing to an existing controlled panel element id that
   is hidden while collapsed (`hidden` attribute / `display:none`; the
   element must exist in the DOM when collapsed) and visible when expanded.
   The heading inside History & Trends (`History & Trends`), TDEE calculator
   (`TDEE calculator (metric)`) and Settings (`Settings`) remains unchanged
   when expanded so existing flows keep working. Disclosure buttons toggle
   with mouse and keyboard Enter/Space. Advanced content (chart, Calculate
   button/fields, My Food Defaults/Theme) is not visible while collapsed.
   Collapsed default scroll height must be at least 100px less than fully
   expanded.
2. **Bottom bar hierarchy (P9-AC-2/P9-T1):** The fixed `.composer` contains a
   `.composer-actions` row (`display:flex; flex-wrap:nowrap;`) with exactly
   the five controls in left-to-right DOM order: Manual as
   `<a href="#manual-entry" class="btn btn-secondary">Manual</a>`, Estimate as
   `btn btn-primary`, and Photo/Barcode/Voice as identical
   `btn btn-secondary` controls. `.composer-actions .btn` sets
   `white-space: nowrap`. At 360x800 and 412x915 all five have >=44x44px
   boxes, share one row (centre spread <=4px), stay inside the viewport,
   page `scrollWidth <= innerWidth + 1`, and `main` computed `padding-bottom`
   is >= composer height + 12px (update the inline/static padding to track
   `--composer-height`). The `Force web search` checkbox stays inside
   `.composer` (it may move out of the action row, e.g. beside the meal
   textarea or its own compact row) and keeps its label. Existing accessible
   names `Manual`, `Estimate`, `Photo`, `Barcode`, `Voice` remain exact.
3. **Segmented pill groups (P9-AC-3/P9-T2):** Keep the existing button
   controls with `aria-pressed` (existing tests locate them by button role)
   and wrap each pair in `<div className="segmented-group" role="group"
   aria-label="...">`: History window (`7 days`/`30 days`) and Photo mode
   (`Nutrition label`/`Meal photo(s)`). `globals.css` defines
   `.segmented-group` (`display:flex` or `inline-flex`, `flex-wrap:nowrap`)
   and keeps the filled selected rule
   `.btn-segmented[aria-pressed="true"]` with a non-transparent
   background/border and readable selected text contrast (>=3:1) in light,
   dark and system-dark/AMOLED (`prefers-color-scheme: dark` or
   `data-theme="dark"`). Space/Enter toggles selection via native button
   behavior; selected pill background is visibly distinct from unselected
   (contrast >=1.5) and is not conveyed by bold text alone.
4. **Added-entry feedback + toast (P9-AC-4/P9-T2):** After a successful
   manual add, AI Confirm & Save, or Favorites/Pantry/Recent Re-log, mark the
   new canonical entry card with `data-entry-new="true"` (class `entry-new`
   optional) for a brief interval (about 1-5s; clear within 6s). Style
   `.entry-new` / `[data-entry-new="true"]` in `globals.css` with a static
   visual cue (background/border/box-shadow/outline distinct from `.card`)
   plus a brief animation/transition; in the existing
   `@media (prefers-reduced-motion: reduce)` block explicitly disable
   animation/transition timing for that highlight selector while keeping the
   static cue. After each success write a polite live-region message
   containing `added` (case-insensitive; e.g. `Entry added.`, `Entry
   re-logged and added.`, `Saved. Entry added to your day.`). While manual
   Add or Re-log is in flight, keep the optimistic row with
   `data-pending="true"`, `aria-busy="true"`, spinner/busy label and a
   distinguishishable dimmed style (existing pending row is the model). Keep
   `.toast` above the fixed composer (`bottom: calc(var(--composer-height)
   + ...)`) at 360x800 and 412x915 with the Undo button clickable.
5. **Accessibility sweep (P9-AC-5/P9-T2):** All visible interactive controls
   across default, expanded History/TDEE/Settings, Favorites & Recent,
   Photo, Barcode, day entry actions/Edit, Preview & Confirm and Correct
   with AI must have an accessible name not relying on `placeholder`
   (give the Change passcode inputs proper labels/aria-labels, keep all
   existing labels), effective >=44x44px touch targets (or >=44x44 label),
   and no horizontal page overflow at 360x800 and 412x915. `globals.css`
   defines shared `:focus-visible` rules covering `input`, `select` and
   `textarea` (and keeps `.btn:focus-visible`) drawing an explicit outline
   >=2px or non-empty box-shadow; keyboard Tab order must reach the main
   logging controls plus disclosure triggers without a focus trap, and no
   positive `tabindex` may be introduced. Busy manual Add announces a busy
   message (`Adding…`/`Saving…`) through the polite live region while
   in-flight, errors stay `role="alert"`, and successful adds announce
   `added`.
6. **Test harness / regression (P9-AC-6/P9-T1/T2):** Phase 9 unit/structural
   tests live in `tests/phase9-layout-controls.test.mjs`; e2e lives in
   `e2e/phase9.spec.ts` under the new `phase9` Playwright project (port
   3109, `NEXT_DIST_DIR=.next-e2e/phase9`, tsconfig `.next-e2e/phase9` type
   paths added). Existing Phase 1–8 e2e specs that interact with History &
   Trends, TDEE calculator or Settings (e.g. Phase 1 TDEE, Phase 2 Settings,
   Phase 4/5/7/verify-fixes) must be updated during implementation to expand
   the matching disclosure first; do not weaken their functional assertions.
   Existing Phase 1 test expecting the `Manual entry` heading visible by
   default stays satisfied because Manual entry remains expanded below
   entries. Runtime dependencies stay exactly `barcode-detector`, `next`,
   `react`, `react-dom`; migrations stay `0001`–`0004`; scripts
   `gate`/`test:e2e`/`audit:secrets`/`test:perf`/`test` stay wired.
   Implementer runs `npm run gate`, `npm run test:e2e`,
   `npm run audit:secrets`, `npm run test:perf` and records evidence in
   TASKS.md; deferred physical/device checks below are never recorded as
   passed.

### Phase 9 manual validation (deferred, user-executed; never recorded as passed in this run)

- **P9-MV-1:** On a physical Samsung Galaxy S26 Plus (and at 360px/412px in
  Firefox Android primary, Chrome Android, Brave Android), confirm the daily
  flow layout (entries below hero), collapsed default panels, single-row
  bottom bar without wrapping or horizontal scroll, and 44px thumb targets
  feel usable one-handed.
- **P9-MV-2:** Visual check of selected segmented pill fills and new-entry
  highlight in light, dark and AMOLED true-black system themes, plus OS
  "Remove animations"/reduced-motion setting (highlight still visible, no
  motion).
- **P9-MV-3:** Screen-reader spot-check (TalkBack/VoiceOver or NVDA) of
  disclosure `aria-expanded` announcements, live "added"/busy/error regions,
  focus rings and keyboard order.
- **P9-MV-4:** Live/cloud Supabase + Vercel deployment spot-check remains
  deferred to the user; never recorded as passed here.

**Red-by-design acceptance tests (Phase 9, at HEAD `8964f8f`):**

- `node --test tests/phase9-layout-controls.test.mjs`: 2 tests, 0 pass /
  2 fail, both on expected assertions:
  - CSS contract test: missing `.composer-actions` non-wrapping row rule
    (plus `.segmented-group`, filled selected pill, new-entry highlight +
    reduced-motion, and shared form-control `:focus-visible` rules);
  - structure/baseline test: only 1 `aria-expanded` control in Dashboard
    (Favorites & Recent) instead of the 4 required disclosure controls;
    `.composer-actions`, `.segmented-group`, `data-entry-new`/`.entry-new`,
    `aria-controls` and shared focus rules are also absent (baseline
    dependency/migration/script/manual-validation sections are present).
- Full `npm test` at HEAD `8964f8f` + red tests: 148 tests, **146 pass /
  2 fail** — all 146 pre-existing Phase 1–8 unit/structural tests stay green;
  only the 2 new Phase 9 tests are red.
- `npx playwright test --project=phase9`: 9 tests, **1 pass / 8 fail**, all
  failing on expected assertions:
  - P9-AC-1: gamification `SECTION` and `Favorites & Recent` `BUTTON` appear
    between hero and entries; History/TDEE/Settings disclosure buttons absent;
  - P9-AC-2: `.composer-actions` row absent (controls still wrap to a second
    row);
  - P9-AC-3: 7/30-day buttons not wrapped in `role="group"` `.segmented-group`;
  - P9-AC-4 highlight: newly added manual entry card lacks
    `data-entry-new="true"`/`.entry-new` highlight (and manual add live text
    is "Entry saved." without "added");
  - P9-AC-4 toast: passes at HEAD (`1 passed` — Undo toast already sits above
    composer at 360/412 via Phase 6 contract; retained as regression guard);
  - P9-AC-5 accessible sweep: Change passcode inputs lack accessible names
    (placeholder only); Settings not collapsed; 360/412 expanded states not
    yet verified;
  - P9-AC-5 focus/keyboard: Tab order has no History & Trends / TDEE
    calculator / Settings disclosure triggers (panels not collapsed; inputs
    lack explicit `:focus-visible` rings);
  - P9-AC-6 collapsed flows: History/TDEE/Settings disclosure triggers absent;
  - P9-AC-6 expanded flows: disclosure triggers absent before expanding.
- Full `npm run test:e2e` at HEAD `8964f8f` + Phase 9 spec/config: **61
  passed / 8 failed** — all 60 pre-existing Phase 1–8 e2e tests remain green
  (plus the P9-AC-4 toast regression test); only the 8 new red Phase 9 specs
  fail as listed above.
- `npm run lint` 0 errors and `npm run typecheck` PASS with the new spec and
  config. `npm run audit:secrets` PASS (137 files scanned, `.next/static` OK).
  `npm run gate` is expected red at `/acceptance` only because the new Phase 9
  tests are intentionally failing; `npm run test:perf` is not rerun at
  acceptance (no production code changed; verified PASS at `8964f8f`).
- Deferred manual validations (`P9-MV-1`..`P9-MV-4`) remain user-executed and
  are not recorded as passed.

### Phase 9 implementation validation (2026-12-24, /implement)

- **Implementation scope:** Today's entries section now renders directly after
  the calorie hero/macros (gamification, Favorites & Recent and secondary
  panels follow entries). History & Trends, TDEE calculator and Settings are
  collapsed-by-default disclosure sections (`aria-expanded`/`aria-controls` with
  hidden controlled panels, keyboard toggle unchanged). Bottom composer has a
  single non-wrapping `.composer-actions` row (Manual secondary link, Estimate
  primary, Photo/Barcode/Voice consistent secondary buttons) with `main`
  padding tracking `--composer-height`. Window/photo toggles are wrapped in
  labeled `.segmented-group` pill groups with immediate filled selected state.
  Newly added/re-logged/confirmed entries get a brief
  `data-entry-new="true"`/`.entry-new` highlight (reduced-motion static cue) and
  polite "added" announcements; optimistic pending rows remain distinguishable;
  Undo toast still clears the composer. Added shared form-control
  `:focus-visible` rings and explicit accessible names for Change passcode
  inputs.
- **Existing e2e updates:** Phase 1/2/4/5/7 and verify-fixes-phase4 specs now
  expand the matching History & Trends / TDEE calculator / Settings disclosure
  before interacting; functional assertions were not weakened. Phase 9 tests
  were not modified.
- `npm run gate`: PASS — lint, typecheck, **148/148** unit/structural tests
  (including `tests/phase9-layout-controls.test.mjs` 2/2 green), production
  build.
- `npm run test:e2e`: **69/69** passed (Phases 1–9; 9/9 Phase 9 specs green).
- `npm run audit:secrets`: PASS (139 files scanned; `.next/static` OK).
- `npm run test:perf`: PASS — all approved U5 budgets met offline on production
  build.
- `.next/static` secrets grep: PASS (no matches).
- Deferred manual validations `P9-MV-1`..`P9-MV-4` remain user-executed and are
  **not** recorded as passed; phase-completion marking in TASKS.md/ROADMAP.md
  is left for Factory Lead after Independent Verifier PASS.


### Phase 9 verification evidence (2026-12-24, Factory Lead)

Independent Verifier graded HEAD `f91ecce` read-only: **PASS** (0 blocking,
0 material-gap; 2 non-blocking advisory notes) — report
`.pipeline/verify-f91ecce.md`. Independently proved `npm run gate` (148/148
unit/structural tests, build OK), `npm run test:e2e` (69/69 across
phase1–phase9, including 9/9 phase9), `npm run audit:secrets`, `npm run
test:perf`, and a clean secrets grep of `.next/static/`. Acceptance tests
(`e2e/phase9.spec.ts`, `tests/phase9-layout-controls.test.mjs`) were unchanged
by implementation; prior-phase e2e edits were reviewed as disclosure-expansion
helpers only with no assertions weakened. P9-AC-1..P9-AC-6 PASS; P9-T1–P9-T2
marked complete from that verified evidence. Deferred user-executed checks
(`P9-MV-1`..`P9-MV-4`: physical S26 Plus, real cross-browser/theme, screen
reader, live/cloud) remain not recorded as passed. This completion marking is
the only advisory item.

## Phase 10 tasks (planned 2026-12-23)

- [x] **P10-T1 Lazy-load barcode decoder** (P10-AC-1): dynamically import the
  barcode decoder/barcode-detector code only when the Barcode panel opens or
  scanning/lookup starts; ensure initial route/build chunks exclude
  barcode-detector/zxing signatures; measure production initial decoded JS
  against the 576 KB baseline (target <=476 KB, >=100 KB reduction) and record
  before/after numbers; preserve camera/lookup behavior.
- [x] **P10-T2 Composer and voice-timer render isolation** (P10-AC-2,
  P10-AC-3): extract the meal composer/input/Estimate/bottom-bar controls into
  its own component owning `mealText`/force-web-search state so typing does
  not rerender entries/history/TDEE/settings; move voice recording timer state
  and interval into an isolated recording panel component so 4Hz ticks only
  update the timer; keep cleanup on stop/unmount; add render-isolation test or
  equivalent structural/browser proof.
- [x] **P10-T3 Split and memoize advanced sections** (P10-AC-4): split
  History & Trends, TDEE calculator and Settings into smaller components and
  isolate/memoize them so unrelated composer/timer/form state changes do not
  rerender them; preserve all behavior/props/contracts and existing e2e
  interactions.
- [x] **P10-T4 Final measurements, docs and validation evidence**
  (P10-AC-5): add bundle-size/lazy-chunk and render-isolation checks; run
  `npm run gate`, `npm run test:e2e`, `npm run audit:secrets`,
  `npm run test:perf` and production build/smoke; record all Phase 6–10
  measurements/evidence in TASKS.md and update README/RELEASE_CHECKLIST notes
  where behavior/commands changed; keep deferred live/device items deferred.

### Phase 10 acceptance contract (2026-12-24)

Contracts adopted at `/acceptance` (amend with SPEC.md together if
`/implement` or `/verify` disagrees):

1. **Lazy barcode decoder + measurement (P10-AC-1/P10-T1):**
   - No static import graph reachable from `src/app/page.tsx` or
     `src/app/layout.tsx` may include `src/lib/barcode/decoder.ts` or the
     `barcode-detector` package. The decoder must be reached via dynamic
     `import()` from the Barcode UI path (on panel open or scan/decode).
     `src/lib/barcode/decoder.ts` keeps its `barcode-detector` ponyfill import
     and never uses native `BarcodeDetector` (Phase 3 contract).
   - Measurement method: production `next build`; read
     `.next/diagnostics/route-bundle-stats.json` route `/`
     `firstLoadUncompressedJsBytes` (decoded client JS bytes; KB = bytes/1024).
     Baseline is `576 KB` (`589,824` bytes; at the Phase 9 HEAD `f91ecce` the
     build measured `583.6 KB` / `597,630` bytes), target is `<= 476 KB`
     (`487,424` bytes) and at least `100 KB` below baseline.
   - No file listed in `firstLoadChunkPaths` for `/` may contain
     `barcode-detector`, `zxing` (case-insensitive) or `BarcodeDetector`; at
     least one non-initial chunk under `.next/static/chunks` must contain that
     signature (proving a lazy chunk). The bundle test rebuilds `.next` when
     sources are newer than `.next/BUILD_ID` and then asserts these values.
   - E2E (dev server) verifies initial dashboard/first-load script responses
     and loaded script resources contain no decoder signature; opening the
     Barcode panel and/or uploading a barcode image loads a new script
     containing zxing/BarcodeDetector (dynamic import); manual lookup with a
     mocked `/api/barcode/lookup` hit, image upload fallback, and camera
     start/stop preview continue to work.
2. **MealComposer module + state ownership (P10-AC-2/P10-T2):** Create
   `src/app/MealComposer.tsx` exporting a component function named
   `MealComposer`; it owns `const [mealText, setMealText] = useState(...)` and
   `const [forceWebSearch, setForceWebSearch] = useState(...)`, renders the
   fixed `.composer` bar markup (`.composer-actions`, `Meal description`
   textarea, `Force web search` checkbox, `Manual` link, `Estimate`, `Photo`,
   `Barcode`, `Voice` buttons) and receives callbacks/props for estimate,
   photo/barcode/voice panel toggling as needed. Keep the existing control
   names, composer height/Undo toast tracking and Phase 2/6/9 behaviors.
   `Dashboard.tsx` imports/renders `<MealComposer ... />` and must not
   reference `mealText`/`forceWebSearch` state or inline `.composer` markup.
   Browser CDP `Profiler` coverage (dev server) on typing multiple characters
   into `Meal description` plus toggling `Force web search` must show
   `MealComposer` executed > 0 and exact function names `Dashboard`,
   `EntryRow`, `ManualEntryForm`, `HistoryTrendsSection`, `TdeeCalculator`,
   `SettingsPanel` executed 0 times (keep those component function names in
   dev builds, including through `memo(...)` wrappers).
3. **VoiceRecordingPanel module + timer ownership (P10-AC-3/P10-T2):**
   Create `src/app/VoiceRecordingPanel.tsx` exporting a component function
   named `VoiceRecordingPanel`. It owns the elapsed-timer `useState` and the
   ~4Hz `setInterval`/`clearInterval` timer, renders the `Voice recording`
   section (`aria-label="Voice recording"`, `Recording… Ns / 60s`, `Stop
   recording`, retry/error states) and clears the interval on stop and unmount
   through a `useEffect` cleanup that calls `clearInterval(...)`. Recording
   state/handlers may live in the panel and/or Dashboard as needed, but
   `Dashboard.tsx` must contain no `setInterval`, no elapsed state
   (`voiceElapsed`) and no voice timer ref. E2E stubs `MediaRecorder`/
   `getUserMedia`, tracks active interval IDs via wrapped
   `setInterval`/`clearInterval`, and uses CDP coverage during timer ticks:
   `VoiceRecordingPanel` > 0; `Dashboard`, `EntryRow`, `ManualEntryForm`,
   `HistoryTrendsSection`, `TdeeCalculator`, `SettingsPanel` all 0; elapsed
   text advances to >=1s; after `Stop recording` (with mocked 502
   `/api/ai/transcribe` failure retaining retry UI) timer text is gone and
   active interval count returns to <= baseline.
4. **Split/memoized advanced sections (P10-AC-4/P10-T3):** Extract
   History & Trends, TDEE calculator and Settings out of `Dashboard.tsx` into
   `src/app/HistoryTrendsSection.tsx` (`function HistoryTrendsSection`),
   `src/app/TdeeCalculator.tsx` (`function TdeeCalculator`), and
   `src/app/SettingsPanel.tsx` (`function SettingsPanel`), each exported and
   wrapped with React `memo`/`memo(...)`, retaining its existing panel id
   (`history-trends-panel`, `tdee-panel`, `settings-panel`) and existing
   headings/controls/state. Dashboard imports/renders them without their old
   component definitions/panel markup. Keep prop callbacks stable
   (`useCallback`/`useMemo`) or colocate state so memoization is effective.
   E2E expands all three then edits `Preview & Confirm` fields (mocked
   estimate); CDP coverage must show `HistoryTrendsSection`, `TdeeCalculator`,
   `SettingsPanel` each executed 0 times while preview values update. Existing
   Phase 1–9 e2e behavior (7/30-day charts, export, weight log/trend, TDEE
   calculate/goal/override, Settings save, disclosure interactions) remains
   green without weakened assertions.
5. **Final measurements, docs and checks (P10-AC-5/P10-T4):**
   - Unit tests: `tests/phase10-bundle.test.mjs`,
     `tests/phase10-render-isolation.test.mjs`,
     `tests/phase10-evidence.test.mjs`. E2E: `e2e/phase10.spec.ts` under the
     new `phase10` Playwright project (dev server port `3110`,
     `NEXT_DIST_DIR=.next-e2e/phase10`; tsconfig `.next-e2e/phase10` and
     `.next-e2e/phase10/dev` type paths added). Existing prior-phase test
     files stay present and green; no old assertions weakened.
   - Implementer records evidence in `TASKS.md` under a new line-start
     heading `### Phase 10 implementation validation` (after the manual
     validation section) containing: `P10-AC-1`..`P10-AC-5`; exact lines
     `Initial decoded client JS (before): 576 KB` and
     `Initial decoded client JS (after): <measured number> KB` (<= 476);
     lazy barcode chunk evidence mentioning `barcode`/`zxing` or
     `BarcodeDetector` absent from initial chunks and present in a lazy chunk;
     render-isolation evidence mentioning composer, voice timer, `History &
     Trends`, `TDEE`, `Settings` and test coverage counts; Phase 6, Phase 7,
     Phase 8, Phase 9 and Phase 10 evidence (server-render and bounded/
     query-operation highlights from Phases 7–8, `npm run gate`,
     `npm run test:e2e`, `npm run audit:secrets`, `npm run test:perf`,
     production build/smoke results); and README/RELEASE_CHECKLIST updates.
     State clearly that deferred manual/live/device checks remain deferred and
     are not recorded as passed.
   - Update `README.md` with a `## Phase 10 ...` section describing lazy
     barcode decoder loading and render-isolation/memoized sections. Update
     `RELEASE_CHECKLIST.md` to reference `tests/phase10-bundle.test.mjs`,
     `tests/phase10-render-isolation.test.mjs`,
     `tests/phase10-evidence.test.mjs`, and `e2e/phase10.spec.ts` in Phase 10
     evidence. Runtime dependencies stay exactly `barcode-detector`, `next`,
     `react`, `react-dom`; migrations stay `0001`–`0004`; scripts
     `gate`/`test:e2e`/`audit:secrets`/`test:perf`/`test` stay wired.

### Phase 10 manual validation (deferred, user-executed; never recorded as passed in this run)

- **P10-MV-1:** On a physical Samsung Galaxy S26 Plus (and 360/412px in
  Firefox Android primary, Chrome Android, Brave Android), open the Barcode
  panel and confirm the initial dashboard remains responsive, then confirm
  camera barcode scanning and image-upload fallback still decode after the
  lazy decoder chunk loads.
- **P10-MV-2:** In light, dark and AMOLED true-black themes, confirm the fixed
  bottom composer still renders/lays out correctly after extraction and that
  typing/toggling causes no visible flicker or scroll jumps in entries,
  History & Trends, TDEE calculator or Settings.
- **P10-MV-3:** With a physical microphone, record for >10s and confirm the
  `Recording… Ns / 60s` timer advances smoothly, stops cleanly on Stop and
  unmount/navigation, and transcription/retry behavior is unchanged.
- **P10-MV-4:** Live/cloud Supabase + Vercel deployment smoke and any
  real-provider/device checks remain user-executed and deferred; never
  recorded as passed here.

**Red-by-design acceptance tests (Phase 10, at HEAD `f91ecce`):**

- Criterion-to-test mapping:
  - P10-AC-1: `tests/phase10-bundle.test.mjs` (static import graph +
    production bundle/signature/lazy-chunk measurement);
    `e2e/phase10.spec.ts` `P10-AC-1/P10-T1` (first-load script scan, lazy
    script on open/decode, lookup) and `P10-AC-1 regression` (camera
    preview start/stop + upload fallback).
  - P10-AC-2: `tests/phase10-render-isolation.test.mjs` MealComposer
    ownership/structure; `e2e/phase10.spec.ts` `P10-AC-2/P10-T2` (CDP
    function-coverage isolation on typing/toggle).
  - P10-AC-3: `tests/phase10-render-isolation.test.mjs` VoiceRecordingPanel
    ownership/cleanup; `e2e/phase10.spec.ts` `P10-AC-3/P10-T2` (CDP
    isolation on 4Hz ticks + interval clear on Stop recording).
  - P10-AC-4: `tests/phase10-render-isolation.test.mjs` dedicated memoized
    section modules; `e2e/phase10.spec.ts` `P10-AC-4/P10-T3` (Preview &
    Confirm edit causes zero HistoryTrendsSection/TdeeCalculator/SettingsPanel
    executions with all three expanded); existing Phase 1–9 e2e regression
    suite covers behavior preservation.
  - P10-AC-5: `tests/phase10-evidence.test.mjs` (dependency/migration/script
    guard, TASKS.md implementation evidence, README/RELEASE_CHECKLIST notes,
    deferred manual checks).
- `node --test` for the three new Phase 10 files: 8 tests, **1 pass / 7
  fail**, all failures on expected assertions (no load/setup errors):
  - bundle static graph: `src/lib/barcode/decoder.ts` is statically reachable
    from the dashboard entry graph at HEAD (`Dashboard.tsx` imports it
    directly);
  - bundle measurement: production `/` route reports `597,630` bytes =
    **583.6 KB** decoded initial JS (`> 476 KB` target) and the initial route
    chunk contains zxing/BarcodeDetector signatures;
  - render isolation composer: expected `src/app/MealComposer.tsx` module
    missing (state/markup still in `Dashboard.tsx`);
  - render isolation voice: expected `src/app/VoiceRecordingPanel.tsx`
    missing (`setInterval`/`voiceElapsed` still in `Dashboard.tsx`);
  - render isolation sections: expected `HistoryTrendsSection.tsx` /
    `TdeeCalculator.tsx` / `SettingsPanel.tsx` modules missing;
  - evidence docs: `TASKS.md` implementation-validation heading absent and
    `README.md`/`RELEASE_CHECKLIST.md` Phase 10 notes absent.
- Full `npm test` at HEAD `f91ecce` + Phase 10 tests: 156 tests, **149 pass
  / 7 fail** — all 148 pre-existing Phase 1–9 unit/structural tests remain
  green, only the 7 new red Phase 10 assertions fail.
- `npx playwright test --project=phase10`: **1 pass / 4 fail**:
  - P10-AC-1 lazy: fails on expected assertion — initial dashboard JS chunks
    (`src_*.js` + `node_modules_*.js`) already contain zxing/BarcodeDetector
    code (initialHits non-empty instead of `[]`);
  - P10-AC-2: fails because `MealComposer` coverage count is 0 and Dashboard
    rerenders on composer typing/toggle;
  - P10-AC-3: fails because `VoiceRecordingPanel` coverage count is 0 and
    Dashboard rerenders on timer ticks;
  - P10-AC-4: fails because `HistoryTrendsSection` rerenders (4 executions)
    when Preview & Confirm fields are edited with all sections expanded;
  - P10-AC-1 camera regression passes at HEAD (camera start/stop + manual/
    upload fallback preserved).
- Full `npm run test:e2e` at HEAD `f91ecce` + Phase 10 spec/config: **70
  passed / 4 failed** — all 69 pre-existing Phase 1–9 e2e tests stay green
  (plus the 1 Phase 10 regression test); only the 4 new red Phase 10 tests
  fail as listed above.
- `npm run lint` 0 errors, `npm run typecheck` PASS with the new Phase 10
  tests/config; `npm run audit:secrets` PASS (139 files scanned;
  `.next/static` OK). `npm run gate` is expected red at `/acceptance` only
  because the new Phase 10 tests are intentionally failing; `npm run
  test:perf` is not rerun at acceptance (no production code changed; PASS
  recorded at `f91ecce`).
- Deferred manual validations (`P10-MV-1`..`P10-MV-4`) remain user-executed
  and are not recorded as passed.

### Phase 10 implementation validation (2026-12-24, /implement)

- **P10-AC-1 (lazy barcode bundle; P10-T1):** `BarcodeScannerPanel` is rendered
  only when the Barcode button opens the scanner, the lookup UI
  (`BarcodeLookupPanel.tsx`) is `React.lazy`-loaded, and
  `src/lib/barcode/decoder.ts` (the `barcode-detector`/zxing-wasm ponyfill) is
  reached only through a dynamic `import()` on panel open or camera/image
  decode. Static import-graph test PASS; no `barcode-detector`, `zxing` or
  `BarcodeDetector` signature is present in initial route chunks (absent from
  first-load JS), while a separate non-initial lazy chunk under
  `.next/static/chunks` contains the decoder signatures. Production build
  measurement (`next build`, `.next/diagnostics/route-bundle-stats.json`
  route `/` `firstLoadUncompressedJsBytes`):
  `Initial decoded client JS (before): 576 KB` (Phase 9 HEAD `f91ecce`
  measured 583.6 KB; program baseline 576 KB = 589,824 bytes);
  `Initial decoded client JS (after): 475.52 KB` (486,929 bytes; <= 476 KB
  target, 100.48 KB reduction from 576 KB baseline). On-demand handler modules
  (`manual-save.ts`, `estimate-client.ts`, `preview-save.ts`,
  `entry-flows.ts`, `section-flows.ts`) plus lazy panels and section bodies
  keep action/submit flows out of the initial route chunk while the manual
  entry form and fixed composer remain in the initial dashboard tab order. Barcode manual lookup,
  camera preview start/stop and image-upload fallback e2e regressions PASS.
  Lazy barcode chunk loading verified by `tests/phase10-bundle.test.mjs` and
  `e2e/phase10.spec.ts`.
- **P10-AC-2 (composer isolation; P10-T2):** `src/app/MealComposer.tsx`
  exports `MealComposer` owning `mealText`/`forceWebSearch` state and the
  fixed `.composer` bar controls (`Meal description`, `Force web search`,
  `Manual`, `Estimate`, `Photo`, `Barcode`, `Voice`); `Dashboard.tsx` renders
  `<MealComposer ... />` with no inline composer state/markup. Browser CDP
  coverage in `e2e/phase10.spec.ts` proves typing/toggling executes
  `MealComposer` (> 0) and `Dashboard`, `EntryRow`, `ManualEntryForm`,
  `HistoryTrendsSection`, `TdeeCalculator`, `SettingsPanel` exactly 0 times.
- **P10-AC-3 (voice timer isolation; P10-T2):** `src/app/VoiceRecordingPanel.tsx`
  owns `voiceElapsed` state, the ~4 Hz `setInterval` and `clearInterval`
  cleanup on stop/unmount; `Dashboard.tsx` has no timer interval/state/ref.
  CDP coverage e2e proves timer ticks execute `VoiceRecordingPanel` (> 0) and
  `Dashboard`/`EntryRow`/`ManualEntryForm`/`HistoryTrendsSection`/
  `TdeeCalculator`/`SettingsPanel` 0 times, elapsed advances to >= 1s, and
  Stop recording clears the active interval count after the mocked 502
  transcription failure retains the retry UI.
- **P10-AC-4 (split/memoized sections; P10-T3):** History & Trends
  (`HistoryTrendsSection.tsx`), TDEE calculator (`TdeeCalculator.tsx`) and
  Settings (`SettingsPanel.tsx`) are dedicated `memo(...)` modules, each with
  its own accessible `aria-expanded`/`aria-controls` disclosure button and a
  lazy-loaded body, keeping panel ids `history-trends-panel`, `tdee-panel`,
  `settings-panel` and existing headings/controls/behavior. Dashboard passes
  stable `useCallback`/state-derived props so unrelated Preview & Confirm
  edits execute each section 0 times in CDP coverage e2e; existing Phase 1–9
  e2e suites for 7/30-day charts, export, weight log/trend, TDEE
  calculate/goal/override, Settings save and disclosure interactions stay
  green. Render isolation proof covers composer, voice timer, History &
  Trends, TDEE and Settings with 5 structural unit assertions and 5 Phase 10
  e2e specs (plus prior-phase CDP/regression coverage).
- **P10-AC-5 (final evidence; P10-T4):** `tests/phase10-bundle.test.mjs` (2
  tests), `tests/phase10-render-isolation.test.mjs` (3 tests) and
  `tests/phase10-evidence.test.mjs` (3 tests) cover bundle/lazy-chunk,
  render-isolation structure, dependency/migration/script guard, docs and
  deferred manual checks. Phase 6–10 measurement/evidence matrix:
  - **Phase 6:** shared `.btn`/pressed/focus/busy/disabled/segmented controls,
    inline validation/aria-live/scroll-focus feedback, Undo toast above
    `--composer-height`; `npm run gate` PASS (130/130 unit), `npm run
    test:e2e` 49/49, `npm run audit:secrets` PASS (128 files),
    `npm run test:perf` PASS, production build OK.
  - **Phase 7:** server-rendered initial dashboard via `page.tsx` +
    `loadDashboardData` with no client mount fetch, single-request writes
    returning fresh day/trends snapshots, deduped/parallel reads, batched
    multi-item inserts, optimistic add/re-log with rollback and per-date
    cache; `npm run gate` PASS (136/136 unit), `npm run test:e2e` 58/58,
    `npm run audit:secrets` PASS (131 files), `npm run test:perf` PASS,
    production build OK.
  - **Phase 8:** bounded range-limited history/streak/recent queries on
    existing columns (no new SQL migrations; PostgREST range filters),
    420-logged-day scaling test proving bounded query operations (7–12 ops,
    <=30 entry rows/window, <=37 snapshot rows, golden outputs preserved),
    safe date navigation/cache; `npm run gate` PASS (146/146 unit),
    `npm run test:e2e` 60/60, `npm run audit:secrets` PASS,
    `npm run test:perf` PASS, production build OK.
  - **Phase 9:** daily-flow layout placing today's entries after the calorie
    hero, collapsed-by-default accessible History & Trends/TDEE/Settings
    disclosures, non-wrapping bottom composer row, filled segmented pills,
    44px targets, added-entry highlight and reduced motion; `npm run gate`
    PASS (148/148 unit), `npm run test:e2e` 69/69, `npm run audit:secrets`
    PASS (139 files), `npm run test:perf` PASS, production build OK.
  - **Phase 10:** final validated run — `npm run gate` PASS (lint, typecheck,
    156/156 unit/structural tests including all 8 Phase 10 tests, production
    build OK); `npm run test:e2e` 74/74 PASS (Phases 1–10, including 5/5
    Phase 10 specs); `npm run audit:secrets` PASS; `npm run test:perf` PASS
    (all approved U5 budgets met offline on the production build);
    production smoke PASS (production build served/login smoke); `.next/static`
    secrets grep clean (no matches). Runtime dependencies remain exactly
    `barcode-detector`, `next`, `react`, `react-dom` (zero new dependencies);
    migrations remain `0001`–`0004` (no new SQL migrations).
- **Docs updates:** `README.md` gains a Phase 10 section describing lazy
  barcode decoder loading and render-isolation/memoized sections;
  `RELEASE_CHECKLIST.md` references `tests/phase10-bundle.test.mjs`,
  `tests/phase10-render-isolation.test.mjs`, `tests/phase10-evidence.test.mjs`
  and `e2e/phase10.spec.ts` in the Phase 10 automated evidence section.
- **Deferred manual/live/device checks:** `P10-MV-1`..`P10-MV-4` (physical
  S26 Plus barcode/composer/voice checks and live/cloud smoke) remain
  deferred, user-executed, and are **not** recorded as passed in this run;
  phase-completion marking in TASKS.md/ROADMAP.md is left for Factory Lead
  after Independent Verifier PASS.

## Phase 6–10 validation commands

```bash
npm ci
npm run gate              # lint + typecheck + unit/acceptance tests + production build (offline, zero live keys)
npm run test:e2e          # Playwright e2e suite (Phases 1–10 mocked-provider suites)
npm run audit:secrets     # repo + .next/static/ secrets audit
npm run test:perf         # existing Phase 5 performance budgets; new phase tests cover added perf/UX contracts
! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY|APP_PASSCODE_HASH" .next/static/
```

## Phase 6–10 rollback

- **Application:** revert the program commits on `factory/perf-ux-polish` or
  promote the previous Vercel deployment. No SQL migrations or persistent
  schema changes are planned; all client caches/pending rows are in-memory
  and disappear on reload. Dynamic barcode imports and component splits are
  reversible with the code revert.
- **Release:** no push, PR, merge or deploy until the Board approves the
  program's final verified HEAD.

## Approved Phase 5 decisions (2026-12-22)

1. **U1 — Phase 5 scope (approved 2026-12-22): Option (a) offline/code-ready.**
   - Ship the Supabase persistence adapter, full security/revocation and
     secrets-audit suite, performance pass, PWA hardening, AC-1..AC-35
     evidence matrix, and deployment/rollback/passcode-reset runbook in this
     automated run.
   - Explicitly defer to a user-executed release checklist (`RELEASE_CHECKLIST.md`):
     live cloud deployment and free-tier verification (AC-4), Vercel/Supabase
     rollback rehearsal, live golden sets (`MV-4`, `MV-6`, `P3-MV-2`), live
     SQL migration runs (`MV-5`, `P3-MV-3`, `P4-MV-3`), and physical S26 Plus
     U6 device checks (AC-1 completion, `P3-MV-4`, `P4-MV-1`, `P4-MV-2`).
2. **Supabase production persistence adapter (approved 2026-12-22): Option (a) zero-dependency PostgREST `fetch`.**
   - Wire a PostgREST `fetch` backend against `SUPABASE_URL` +
     `SUPABASE_SERVICE_ROLE_KEY` into the store (no `@supabase/supabase-js`
     dependency), make store operations async, and keep the existing
     process-local in-memory fallback when those env vars are unset for
     offline CI/tests/dev. Unit tests inject `fetchImpl`, matching the
     AI/search client pattern.
3. **U6 — PWA service worker (approved 2026-12-22): Option (a) minimal online-only service worker.**
   - Add a minimal online-only service worker (network pass-through `fetch`
     handler + clean offline notice, zero offline data caching) to maximize
     WebAPK/install-prompt compatibility across Firefox Android, Chrome, and
     Brave, while AC-4 remains strictly online-only.
4. **U5 — Phase 5 performance-pass thresholds (approved 2026-12-22):**
   - **<=300 ms p95** local round-trip for repeat logging (Favorites/Pantry/
     Recent, zero AI) and manual entry.
   - **<=1,500 ms** total client-side resize/compression for up to 4 photos
     (<=1600px long edge, <=1 MB each, <=3.5 MB total).
   - **<=500 ms** app-side overhead for input-to-preview routes, excluding
     upstream AI/search inference (which remains bounded by the existing U5
     timeouts: 100s text, 20s vision/voice, 6s OFF/Tavily, 8s Firecrawl).

## Phase 5 tasks (planned 2026-12-22)

- [x] **P5-T1 Async store + Supabase PostgREST persistence adapter** (AC-2,
  AC-4, AC-35, U1): convert `src/lib/store.ts` to an async store API and
  update every server call site (`src/app/actions.ts`, `src/lib/auth.ts`,
  `src/app/page.tsx`, `src/app/login/page.tsx`, `src/app/api/**/route.ts`)
  to await it. Add a zero-dependency PostgREST backend selected only when
  both `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are non-empty (native
  `fetch` against `${SUPABASE_URL}/rest/v1/<table>` with `apikey` and
  `Authorization: Bearer <service role key>` headers; no
  `@supabase/supabase-js`), mapping every operation to the existing Phase
  1–4 schema (`sessions`, `settings`, `entries`, `entry_groups`,
  `target_snapshots`, `pantry_items`, `favorite_meals`, `weight_checkins`)
  with the same shapes and semantics as the in-memory store (including
  `createEntriesSubmission` group+entries cleanup on partial failure and
  soft-delete/restore/upsert behavior). Keep the in-memory fallback when
  the env vars are unset; inject `fetchImpl` for unit tests; non-2xx/network
  errors surface clearly without leaking the service-role key or silently
  losing state. No new SQL migrations are needed.
- [x] **P5-T2 Minimal online-only service worker and PWA hardening** (AC-1,
  AC-4, U6): ship `public/sw.js` served at `/sw.js` with scope `/`
  (install/activate `skipWaiting` + `clients.claim`, network pass-through
  `fetch` handler, zero caching of API responses, user data, HTML, or
  assets), returning a clean self-contained offline notice for navigation
  requests when the network is unreachable. Register it from a small client
  component mounted in `src/app/layout.tsx` without breaking dev or the
  Playwright dev servers. Keep manifest `display: standalone`, `start_url`,
  192/512 icons, theme/background colors; no offline-data claims.
- [x] **P5-T3 Security pass: route-family auth matrix, session drills, secrets audit** (AC-2, AC-3, AC-35): test every route family
  unauthenticated with missing/bogus/expired/revoked cookies — `/` (redirect
  to `/login`), `/login` (public), every Server Action in
  `src/app/actions.ts` (rejected before any store access), API routes
  `/api/ai/estimate`, `/api/ai/correct`, `/api/ai/photo`,
  `/api/ai/transcribe`, `/api/barcode/lookup`, `/api/export` (401
  `UNAUTHORIZED`), `/api/auth/login` and `/api/auth/logout`, and public
  assets (`/manifest.webmanifest`, `/icon-192.png`, `/icon-512.png`,
  `/sw.js`) — asserting no data/error leak in responses. Add session drills
  for 180-day TTL, rolling renewal on use, expiry rejection, revocation on
  logout and passcode change (all sessions), cookie flags (`HttpOnly`,
  `Secure` in production, `SameSite=Lax`, `Path=/`,
  `Max-Age=15552000`), hashed-only server storage, and expired-row cleanup.
  Add a repeatable `npm run audit:secrets` covering tracked repo files,
  `.env*` ignore rules, and `.next/static/` build output for the server-only
  key names/values (`OPENCODE_GO_API_KEY`, `OPENROUTER_API_KEY`,
  `TAVILY_API_KEY`, `FIRECRAWL_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
  `APP_PASSCODE_HASH`) and any `NEXT_PUBLIC_` secret exposure; ensure keys
  and passcode hashes are never logged or sent to client props.
- [x] **P5-T4 Performance pass against approved Phase 5 thresholds** (AC-8,
  AC-10, AC-22, U5): add an offline automated harness (`npm run test:perf`)
  asserting the approved budgets on a production build with mocked
  transports: repeat logging (Favorites/Pantry/Recent one-tap re-log, zero
  AI) and manual entry local round-trips <=300 ms p95; client-side resize/
  compression of 4 photos (<=1600px long edge, <=1 MB each, <=3.5 MB total)
  <=1,500 ms total; input-to-preview routes' app-side overhead <=500 ms
  excluding upstream AI/search inference (remain bounded by 100s text, 20s
  vision/voice, 6s OFF/Tavily, 8s Firecrawl). Assert zero `/api/ai/*` and
  `/api/barcode/*` requests during repeat logging and record measured
  p50/p95 numbers in the validation log.
- [x] **P5-T5 Release runbook, rollback documentation, and AC-1..AC-35 evidence matrix** (AC-1, AC-3, AC-4, AC-35; supporting all ACs):
  update `README.md` with Phase 5 status, PostgREST persistence env behavior,
  online-only service-worker behavior, Vercel + Supabase deployment steps,
  env-var names only (never values), passcode-hash reset procedure (Q-020:
  set a new `APP_PASSCODE_HASH`, redeploy, clear `sessions` to revoke),
  rollback steps (Vercel previous-deployment promotion and `0004`/`0003`/
  `0002`/`0001` down migrations after export), daily-use failover to manual
  entry when AI/search providers fail, and the full validation commands. Add
  `RELEASE_CHECKLIST.md` mapping AC-1..AC-35 to automated evidence
  (test/command) or a named deferred manual/live procedure, with exact
  user-executed steps for U1 provisioning, live SQL migrations, live golden
  sets, live route/latency checks, physical S26 Plus checks in Firefox
  Android (primary), Chrome, and Brave, and the Vercel/Supabase rollback
  rehearsal. Docs must match the implementation exactly; no evidence may be
  claimed that is absent from the tree.
- [x] **P5-T6 Phase 5 validation and evidence reconciliation** (all
  AC-1..AC-35): on the final tree run `npm run gate`, `npm run test:e2e`,
  `npm run audit:secrets`, `npm run test:perf`, and a production-build
  smoke; record results in `TASKS.md` with deferred live/device items
  listed as deferred (never as passed) and confirm every AC-1..AC-35 row in
  `RELEASE_CHECKLIST.md` has automated evidence or a named deferred
  procedure.

## Phase 5 validation commands

```bash
npm ci
npm run gate              # lint + typecheck + unit/acceptance tests + production build (offline, zero live keys)
npm run test:e2e          # Playwright e2e suite (Phases 1–5 mocked-provider suites)
npm run audit:secrets     # repo + .next/static/ secrets audit (P5-T3)
npm run test:perf         # Phase 5 performance pass against approved U5 thresholds (P5-T4)
! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY|APP_PASSCODE_HASH" .next/static/
```

Deferred user-executed live/device commands (documented in
`RELEASE_CHECKLIST.md`; not run in this phase):

```bash
npm run eval:golden                 # requires U1 keys in .env.local (MV-4)
npm run eval:golden:phase3          # requires U1 keys + user photos (P3-MV-2)
npx supabase db lint && npx supabase db reset   # requires provisioned Postgres/Supabase (U1)
```

## Phase 5 deferred manual/live validation (never recorded as passed in this run)

- **U1 provisioning:** GitHub remote, Vercel Hobby project, Supabase
  production + scratch projects, server-only env vars (including
  `APP_PASSCODE_HASH`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`), and
  free-tier dashboard verification (AC-4 completion).
- **Live golden sets and routes:** `MV-4`, `MV-6`, `P3-MV-2` with live keys
  in `.env.local`, plus S26 Plus live latency spot-checks.
- **Live SQL:** `MV-5`, `P3-MV-3`, `P4-MV-3` (`supabase db lint`,
  `db reset`, migration up/down execution).
- **Physical device:** AC-1 full-screen PWA install/launch and clean
  operation on Samsung Galaxy S26 Plus in Firefox Android (primary), Chrome,
  and Brave (`U6`, `P3-MV-4`, `P4-MV-1`, `P4-MV-2`).
- **Rollback rehearsal:** Vercel promotion of the previous deployment and
  Supabase production/scratch migration rollback.

## Phase 5 rollback

- **Application:** promote the previous Vercel deployment or `git revert`
  the Phase 5 commits. The service worker cannot cache user data or stale
  assets; removing its registration and `public/sw.js` leaves no persistent
  client state. Unsetting `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` returns
  the app to the in-memory dev fallback; production rows remain intact in
  Supabase because Phase 5 adds no schema migrations.
- **Database:** Phase 5 adds no new migrations and relies on the existing
  Phase 1–4 schema; rollback of earlier schema follows `0004` → `0003` →
  `0002` → `0001` down scripts (export via `/api/export` before any
  destructive rollback).

## Phase 5 acceptance tests (encoded at `/acceptance`, 2026-12-22)

Red-by-design tests: `npm test` for `tests/phase5-*.test.mjs`, and
`npx playwright test e2e/phase5.spec.ts` / `npm run test:e2e` for
`e2e/phase5.spec.ts` (Playwright project `phase5`, dev server port `3105`).
Initial acceptance run at `cb7a4e3`: `npm test` 125 tests — 109 Phase 1–4
pass, 16 Phase 5 fail, every Phase 5 failure an assertion naming the unmet
criterion (`loadModule` in `tests/helpers.mjs` turns a missing module/export
into an assertion, not a load/compile error). `npx playwright test
e2e/phase5.spec.ts`: 2/2 failed on expected assertions (`/sw.js` redirects to
`/login` instead of 200 public JS); the existing Phase 1–4 Playwright projects
stay 37/37 green with the new `phase5` project/port 3105 added. `npm run lint`
and `npm run typecheck` stay clean. `SPEC.md` gained the matching "Phase 5 acceptance criteria
(refined 2026-12-22)" subsection (`P5-AC-1` to `P5-AC-10`); global `AC-1` to
`AC-35` and Phase 2–4 subsections remain unchanged.

### Criterion-to-test mapping (Phase 5)

| Criterion | Global AC / budget | P5 task(s) | Automated test(s) | Manual |
|---|---|---|---|---|
| P5-AC-1 (async store API + call sites) | AC-2, AC-4, AC-35; U1 | P5-T1 | `tests/phase5-store-postgrest.test.mjs` async-export/source + memory-fallback test and call-site `await` scan | — |
| P5-AC-2 (PostgREST adapter, syntax mapping, cleanup, errors) | AC-2, AC-4, AC-35; U1 | P5-T1 | `tests/phase5-store-postgrest.test.mjs` `resolvePersistenceConfig`, fake-PostgREST CRUD/header/mapping, snapshot freeze/backfill, partial-failure cleanup, no-dep/no-new-migration checks | Live U1 DB execution (`MV-5`, `P3-MV-3`, `P4-MV-3`) |
| P5-AC-3 (online-only service worker + registration + manifest) | AC-1, AC-4; U6 | P5-T2 | `tests/phase5-pwa.test.mjs` static `/sw.js` constraints, `node:vm` install/activate/network pass-through/offline-navigation notice, registration component wired in layout, manifest invariants, `/sw.js` public in proxy; `e2e/phase5.spec.ts` `/sw.js` 200 + manifest/icons assets | Physical S26 Plus install/launch (`AC-1` completion) |
| P5-AC-4 (route-family unauthenticated matrix) | AC-2 | P5-T3 | `tests/phase5-security.test.mjs` action `requireSession()` pre-store guard scan, route `await validateSession`, proxy public asset check; `e2e/phase5.spec.ts` unauthenticated/bogus/revoked matrix for pages, APIs, auth routes, public assets with no leaks | — |
| P5-AC-5 (session drills: TTL, rolling renewal, expiry/cleanup, revocation, cookie flags, hashing) | AC-2; Q-020 | P5-T3 | `tests/phase5-security.test.mjs` direct `auth.ts` + `store.ts` session helpers with fake clock (TTL, hashed-only storage, rolling renewal, expiry rejection/deletion, cleanup count, `revokeSession`/`revokeAllSessions`, cookie flags incl. production `Secure`, scrypt hash); `e2e/phase5.spec.ts` login cookie flags, logout revocation, passcode-change revocation | — |
| P5-AC-6 (secrets audit + no next_public/logging leaks) | AC-3, AC-35 | P5-T3 | `tests/phase5-security.test.mjs` `npm run audit:secrets` wiring, `--root` fixture clean/leak detection (`.next/static`, `NEXT_PUBLIC_`, secret value, committed env), `.gitignore` checks, no `NEXT_PUBLIC_` in `src/`, no secret logging/client props, real-tree audit exit 0 | Live deployment env check in `RELEASE_CHECKLIST.md` |
| P5-AC-7 (perf harness + approved U5 thresholds) | AC-8, AC-10, AC-22; U5 | P5-T4 | `tests/phase5-release.test.mjs` `npm run test:perf` wiring, `scripts/perf-phase5.mjs` existence/syntax/threshold/zero-AI-barcode/mocked-prod contract | Run `npm run test:perf` at P5-T6; physical latency spot-check |
| P5-AC-8 (README Phase 5 runbook) | AC-1, AC-3, AC-4, AC-35 | P5-T5 | `tests/phase5-release.test.mjs` README content checks (PostgREST env behavior, `/sw.js`, deploy, passcode reset, rollback, failover, validation commands, no secret values) | — |
| P5-AC-9 (`RELEASE_CHECKLIST.md` AC-1..AC-35 matrix + deferred steps) | AC-1–AC-35 | P5-T5/T6 | `tests/phase5-release.test.mjs` all 35 AC rows mapped to in-tree evidence or deferred procedure, exact deferred tokens unchecked/not passed, required live/device/rollback procedures, referenced backticked paths exist | User executes deferred checklist |
| P5-AC-10 (TASKS P5-T6 validation record + deferred manual validation) | AC-1–AC-35 | P5-T6 | `tests/phase5-release.test.mjs` Phase 5 manual-validation section present with deferred items unchecked + `Phase 5 validation results (P5-T6)` block with all five commands, perf p50/p95, deferred list, no passed claims for deferred items | User executes deferred checklist |

### Contracts and assumptions adopted at `/acceptance` (Phase 5)

Where P5-T1 to P5-T6 left signatures/shapes unnamed, the tests nominate the
following; `/implement` builds to them (amend `SPEC.md` + this section together
if a different shape is chosen):

1. **Async store & session helpers (`P5-T1`, `src/lib/store.ts`):**
   - These exported operations are `export async function` and return
     Promises: `listEntries`, `createEntry`, `createEntriesSubmission`,
     `currentTarget`, `materialiseSnapshot`, `resolveStoredTarget`,
     `getEntryById`, `updateEntry`, `softDeleteEntry`, `restoreEntry`,
     `getSettings`, `updateSettings`, `setGoalForDate`, `applyManualOverride`,
     `listSnapshots`, `savePantryItem`, `listPantryItems`,
     `findPantryItemByBarcode`, `saveFavoriteMeal`, `listFavoriteMeals`,
     `deleteFavoriteMeal`, `deletePantryItem`, `saveWeightCheckIn`,
     `listWeightCheckIns`, `deleteWeightCheckIn`, `listAllEntries`, plus:
     `saveSessionRecord(record)`, `getSessionRecord(tokenHash)`,
     `updateSessionRecord(tokenHash, patch)`,
     `deleteSessionRecord(tokenHash)`, `deleteAllSessionRecords()`,
     `cleanupExpiredSessionRecords(nowMs)`.
   - `newId()` and pure helpers stay synchronous. `getStore()` may remain an
     internal/synchronous memory shape accessor.
   - Every call site in `src/app/actions.ts`, `src/lib/auth.ts`,
     `src/app/page.tsx`, `src/app/login/page.tsx`, and
     `src/app/api/**/route.ts` awaits these operations (including
     `validateSession`/`checkPasscode` once auth is async).
2. **Persistence module (`P5-T1`, `src/lib/persistence.ts`):**
   - Relative `.ts` imports only (`./dates.ts`, etc.) so `node --test` loads it.
   - `resolvePersistenceConfig(env = process.env)` returns
     `{ backend: "postgrest" | "memory", supabaseUrl: string | null }`;
     `"postgrest"` only when both `SUPABASE_URL` and
     `SUPABASE_SERVICE_ROLE_KEY` are non-empty after `.trim()`; result never
     contains the key value.
   - `createPersistenceBackend({ env = process.env, fetchImpl = fetch } = {})`
     returns async methods mirroring the store operation names above plus
     session helpers `saveSessionRecord`, `getSessionRecord`,
     `updateSessionRecord`, `deleteSessionRecord`,
     `deleteAllSessionRecords`, `cleanupExpiredSessionRecords(nowMs)`. Memory
     mode performs zero `fetchImpl` calls.
   - PostgREST mode: base `${supabaseUrl.replace(/\/+$/, "")}/rest/v1/<table>`;
     headers `apikey: <serviceRoleKey>`, `Authorization: Bearer
     <serviceRoleKey>`, `Content-Type: application/json` on writes; writes send
     `Prefer: return=representation` and accept/return JSON row arrays;
     filters use simple PostgREST query params (`col=eq.value`,
     `col=is.null`, `col=not.is.null`, `order=col.asc|desc`, `expires_at=lte.`);
     settings PATCH targets `settings?id=eq.true`; settings snake_case columns
     `food_defaults`, `ai_settings`, `theme`, `goal_kcal`, `goal_protein_g`,
     `goal_carbs_g`, `goal_fat_g`, `goal_kind`, `manual_goal`, `passcode_hash`,
     `tdee_profile`, `tdee_goal_selection`, `auto_recalc_tdee`, `updated_at`;
     `sessions` maps ms epoch `SessionRecord` fields ↔ ISO `created_at`,
     `last_used_at`, `expires_at` with `token_hash`; entries/groups/
     snapshots/pantry/favorites/weights map snake_case ↔ camelCase per Phase
     1–4 migrations. Adapter uses plain CRUD (no RPC, no new columns/migrations).
   - `createEntriesSubmission` multi-item inserts one `entry_groups` row then
     entries sharing `group_id`; if an entry insert fails it deletes inserted
     entries and the group before rethrowing an error that omits the
     service-role key. Single item skips `entry_groups`. Non-2xx/network
     failures reject clearly without the key value.
   - No `@supabase/supabase-js` in `package.json`; `supabase/migrations/`
     remains the eight `0001`–`0004` up/down files.
3. **Service worker & PWA (`P5-T2`, `public/sw.js`, registration, proxy):**
   - `public/sw.js` classic SW script: `install` → `self.skipWaiting()`,
     `activate` → `self.clients.claim()`, `fetch` → `event.respondWith(...)`;
     network pass-through returns `fetch(event.request)` unchanged; on fetch
     rejection for navigation requests (`event.request.mode === "navigate"` or
     destination `document`) returns a self-contained HTML `Response` with
     status `503` mentioning offline/connection and containing no external
     `<link>`/`<script src>`/asset URLs; zero use of `caches`/CacheStorage or
     any caching API/precache list.
   - Client registration: a `src/**/*.tsx` component with `"use client"` that
     checks `"serviceWorker" in navigator` and calls
     `navigator.serviceWorker.register("/sw.js", { scope: "/" })`; intentionally
     production-only (or otherwise verified not to interfere with dev/Playwright
     dev servers); imported/rendered from `src/app/layout.tsx`.
   - `src/proxy.ts` adds `/sw.js` to its public paths so unauthenticated
     `GET /sw.js` is `200` (`text/javascript`), not a `/login` redirect.
   - `src/app/manifest.ts` keeps `display: "standalone"`, `start_url: "/"`,
     192/512 icons, `theme_color`/`background_color`; no offline-data claims.
4. **Security & sessions (`P5-T3`):**
   - `src/lib/auth.ts` uses explicit `./store.ts` and `./session.ts` relative
     imports and is directly importable by `node --test`; exports async
     `createSession`, `validateSession`, `revokeSession`, `revokeAllSessions`,
     `checkPasscode`, `cleanupExpiredSessions(nowMs = Date.now())` (delegates
     to `cleanupExpiredSessionRecords` and returns deleted count), plus sync
     `sessionCookieOptions`, `hashPasscode`, `verifyPasscode`. All functions
     read/write sessions through the async store helpers listed above.
   - `createSession` stores `{ tokenHash: hashToken(token), createdAt,
     lastUsedAt, expiresAt }` with `expiresAt = now + SESSION_TTL_MS`;
     `validateSession` returns false for falsy/unknown/expired tokens (deleting
     expired rows), else updates `lastUsedAt`/`expiresAt` rolling by TTL and
     returns true.
   - `src/app/actions.ts` every exported action except `logout` invokes
     `await requireSession()` before any store call; `changePasscode` awaits
     `revokeAllSessions()` after updating `passcodeHash` and before clearing the
     cookie; `logout`/`/api/auth/logout` revoke the session token.
   - `/api/*` routes call `await validateSession` before provider/store work and
     return `401 { code: "UNAUTHORIZED" }` with no secret names, stack, or data.
5. **Secrets audit (`P5-T3`, `scripts/audit-secrets.mjs`):**
   - `package.json` `"audit:secrets": "node scripts/audit-secrets.mjs"`.
   - CLI supports `--root <dir>` (default repo root). Scans tracked files (via
     `git ls-files` when available, else recursive excluding `.git`,
     `node_modules`, `.next`), plus `.next/static/` when present. Fails non-zero
     with offending path/key category on: server-only env key names in
     `.next/static/` output or public client files; `NEXT_PUBLIC_` prefixed
     secret names; secret-shaped values (`sk-…`, JWT `eyJ…`, `scrypt:salt:hash`)
     in tracked files or non-example env files; committed `.env`/`.env.*` files
     other than `.env.example`; secret env values assigned non-empty in
     `.env.example`. Clean fixture/root exits `0` with no false positive on the
     example file's blank names/comments.
   - Static client check: no `NEXT_PUBLIC_` identifiers in `src/`; no
     `console.*` logging of secret env names/`passcodeHash`; client component
     `Dashboard.tsx`/`LoginForm.tsx` never receive `passcodeHash` or secret env
     names.
6. **Performance harness (`P5-T4`, `scripts/perf-phase5.mjs`):**
   - `package.json` `"test:perf": "node scripts/perf-phase5.mjs"`; script is
     syntax-valid ESM (`node --check`), contains no live secrets, runs offline
     against a production build (`next build` + `next start` or equivalent
     `NODE_ENV=production` server) using Playwright/headless Chromium with
     mocked AI/search transports (`page.route`/`route.fulfill` or injected
     `fetchImpl`), and exits non-zero if any budget is exceeded.
   - Budgets encoded: repeat logging (Favorites/Pantry/Recent re-log, zero AI)
     and manual entry local round-trip p95 `<= 300` ms; 4-photo client
     resize/compression total `<= 1500` ms while asserting `<= 1600` px long
     edge, `<= 1 MB` each, `<= 3.5 MB` total; input-to-preview app-side overhead
     p95 `<= 500` ms excluding mocked upstream AI/search delay (still
     respecting 100s/20s/6s/8s caps).
   - Records/prints measured `p50` and `p95` values and asserts zero
     `/api/ai/*` and `/api/barcode/*` requests during repeat logging. P5-T6
     copies measured numbers into TASKS.md.
7. **Docs & checklist (`P5-T5/T6`):**
   - `README.md` gains Phase 5 release-readiness documentation covering every
     item in P5-AC-8 (env names only, no secret values, no `scrypt:` hashes).
   - `RELEASE_CHECKLIST.md` contains a table mapping each `AC-1`..`AC-35`
     (`| AC-n | ... |` rows) to either in-tree automated evidence
     (`tests/...`, `e2e/...`, `scripts/...`, `npm run ...`, `supabase/migrations/...`
     backticked exact paths, which must exist) or a named deferred procedure;
     plus an explicit deferred/unchecked section (`- [ ]` or `DEFERRED`) for
     U1 provisioning (GitHub remote, Vercel Hobby, Supabase production+scratch,
     env vars, free-tier verification), live SQL (`MV-5`, `P3-MV-3`,
     `P4-MV-3`; `supabase db lint`, `supabase db reset`, `0004`→`0001` down
     scripts), live golden sets (`MV-4`, `MV-6`, `P3-MV-2`;
     `npm run eval:golden`, `npm run eval:golden:phase3`), live route/latency
     checks, physical S26 Plus Firefox Android (primary)/Chrome/Brave checks
     (`AC-1` completion, `P3-MV-4`, `P4-MV-1`, `P4-MV-2`), and Vercel previous
     deployment promotion + Supabase rollback rehearsal. Deferred lines are
     unchecked/unmarked and never say passed/PASS/`[x]`/`✅`.
   - `TASKS.md` under P5-T6 must add a
     `#### Phase 5 validation results (P5-T6)` subsection containing the five
     commands (`npm run gate`, `npm run test:e2e`, `npm run audit:secrets`,
     `npm run test:perf`, production-build smoke), recorded p50/p95 perf
     numbers, and the deferred item list (`MV-4`, `MV-6`, `P3-MV-2`, `MV-5`,
     `P3-MV-3`, `P4-MV-3`, `P3-MV-4`, `P4-MV-1`, `P4-MV-2`) marked deferred
     (never passed).

#### Phase 5 manual validation (deferred user-executed; never recorded as passed in this run)

These procedures are also reproduced step-by-step in `RELEASE_CHECKLIST.md`;
they require live cloud accounts, keys, SQL, or a physical S26 Plus and are
never claimed as passed by automated runs:

- **P5-MV-1 (U1 provisioning, AC-4/AC-35, P5-T1/T5):** Create/push the GitHub
  remote, import the repo into a Vercel Hobby project, create Supabase
  production + scratch projects, apply `0001`→`0004` up migrations, set
  server-only env vars (`OPENCODE_GO_API_KEY`/`OPENROUTER_API_KEY` primary +
  fallback, `TAVILY_API_KEY`, `FIRECRAWL_API_KEY`, `SUPABASE_URL`,
  `SUPABASE_SERVICE_ROLE_KEY`, `APP_PASSCODE_HASH` generated with
  `node scripts/hash-passcode.mjs`), deploy, sign in, log an entry, reload on a
  second device/incognito session, and verify Supabase rows persisted and
  free-tier usage in both dashboards. Never commit env values.
- **P5-MV-2 (live SQL, MV-5/P3-MV-3/P4-MV-3, AC-2/AC-11/AC-22/AC-26/AC-30):**
  Against the provisioned scratch Supabase project run `npx supabase db lint`,
  `npx supabase db reset` (applies `0001`→`0004` up), verify tables/columns
  (`sessions`, `settings`, `entries`, `entry_groups`, `target_snapshots`,
  `pantry_items`, `favorite_meals`, `weight_checkins`), then export via
  `/api/export` and apply `0004_phase4_down.sql` → `0003_phase3_down.sql` →
  `0002_phase2_down.sql` → `0001_phase1_down.sql` in order, checking clean
  drops; re-apply up migrations for production readiness.
- **P5-MV-3 (live golden sets, MV-4/MV-6/P3-MV-2, AC-3/AC-5/AC-9/AC-11/AC-23):**
  With live keys only in local `.env.local` (never committed) run `npm run
  eval:golden` (Phase 2 text cases vs U3 tolerances, recording deltas and
  p50/p95) and with user-supplied label/meal photos at the manifest paths run
  `npm run eval:golden:phase3`; inspect any failing cases and record deltas.
- **P5-MV-4 (live routes/latency, AC-2/AC-8/AC-10/AC-22/AC-33/AC-34/AC-35):**
  Against the deployed Vercel URL verify `/login` redirect/auth on `/`, API
  401s without cookie, live text/photo/barcode/voice routes with real keys,
  daily-use failover to manual entry when AI/search providers are disabled,
  `/api/export` CSV/JSON download, and S26 Plus spot-check latencies against the
  U5 budgets (AI text/vision/voice/offline search/search).
- **P5-MV-5 (physical S26 Plus, AC-1, P3-MV-4, P4-MV-1, P4-MV-2, U6):** On a
  Samsung Galaxy S26 Plus install the deployed PWA from Firefox Android
  (primary), then Chrome and Brave: confirm home-screen install, standalone
  full-screen launch without browser chrome, clean operation of camera barcode
  scanning/live camera in Firefox Android, voice recording, mobile 412×915
  light/AMOLED dark visual check with no horizontal scrolling, CSV/JSON export
  inspected in a spreadsheet/JSON parser, and `/sw.js` registration with clean
  offline notice and zero cached user data.
- **P5-MV-6 (rollback rehearsal, AC-4/AC-35, P5-T5):** On Vercel promote the
  previous deployment and confirm the app still serves; on the Supabase scratch
  project apply the down migrations after `/api/export` and confirm the schema
  drops cleanly, then restore the up migrations.

#### Phase 5 validation results (P5-T6)

Final-tree validation (2026-12-22, offline with zero live keys):

- `npm run gate` — PASS (eslint clean, typecheck clean, 125/125 unit and
  acceptance tests, production build).
- `npm run test:e2e` — PASS (Playwright Phases 1–5 suites, 39/39 tests).
- `npm run audit:secrets` — PASS (tracked files, `.env*` handling, public
  files, and `.next/static` build output scanned with no findings).
- `npm run test:perf` — PASS on production build with mocked upstream AI and
  mocked barcode transports; measured p50/p95:
  - repeat-log Pantry one-tap re-log p50 68.8 ms / p95 72.7 ms (budget <= 300 ms)
  - repeat-log Favorite one-tap re-log p50 68.9 ms / p95 70.8 ms (budget <= 300 ms)
  - repeat-log Recent one-tap re-log p50 71.6 ms / p95 152.9 ms (budget <= 300 ms)
  - manual entry local round-trip p50 78.7 ms / p95 90.2 ms (budget <= 300 ms)
  - 4-photo client resize/compression total 963.4 ms (budget <= 1,500 ms),
    total 3,014,676 bytes, max long edge 1,600 px, max photo 755,478 bytes
  - input-to-preview app-side overhead p50 71.9 ms / p95 75.0 ms (budget
    <= 500 ms excluding 250 ms mocked upstream inference; total p50 321.9 ms /
    p95 325.0 ms; upstream caps remain 15s text, 20s vision/voice, 6s
    OFF/Tavily, 8s Firecrawl)
  - zero `/api/ai/*` and `/api/barcode/*` requests during repeat logging.
- Production-build smoke — PASS (`next start` on localhost: `/login` 200,
  `/sw.js` 200 JavaScript, `/manifest.webmanifest` 200 standalone, `/`
  redirects unauthenticated to `/login`, unauthenticated `/api/export`
  returns 401 `UNAUTHORIZED`).
- Deferred (user-executed procedures, not executed here and never recorded as
  passed): MV-4, MV-6, P3-MV-2, MV-5, P3-MV-3, P4-MV-3, P3-MV-4, P4-MV-1,
  P4-MV-2, U1 cloud provisioning/free-tier verification, and the
  Vercel/Supabase rollback rehearsal — see `RELEASE_CHECKLIST.md`.

## Approved Phase 2 decisions (2026-12-15)

1. **U3 — Phase 2 text golden-set tolerances (approved 2026-12-15, encoded at `/acceptance`):**
   - Explicit user-supplied values in text (AC-9): **exact match (0%)**.
   - Search-backed branded Australian items (AC-33): **±10% kcal**,
     **±15% protein/carbs/fat** (or ±2g for macros <15g) vs published AU
     nutrition data.
   - Generic whole foods / multi-item meals: **±15% kcal**,
     **±20% protein/carbs/fat** (or ±3g for macros <15g) vs AUSNUT
     reference values.
2. **U5 — Phase 2 timeout, input, and rate budgets (approved 2026-12-15):**
   - Tavily search timeout: `6s` (max `5` results).
   - Firecrawl selective scrape timeout: `8s` (max `1` URL per request,
     invoked only when Tavily snippets lack kcal/kJ + macro figures;
     extracted text truncated to `4,000` chars).
   - AI provider timeout: `100s` primary + `100s` single fallback retry
     (route `maxDuration = 220` on Vercel). Board amendment 2026-12-27
     (RYA-82): raised from `15s` + `15s` and route `maxDuration = 60`.
   - Input caps: max `1,000` characters per text or correction prompt; max
     `20` itemized rows per AI response.
   - Rate/spend guardrail: in-app soft rate limit of `20` AI requests/minute
     per session; monthly spend caps enforced in provider dashboards
     (OpenCode Go allowance + OpenRouter credit cap).
3. **U1 — Live AI/search keys (gates manual `P2-T8` live golden-set only):**
   - Automated tests (`npm run gate`, `npm run test:e2e`) run completely
     offline against mocked HTTP transports with zero live keys.
   - Live golden-set checks (`npm run eval:golden`) require user-supplied
     `OPENCODE_GO_API_KEY`, `OPENROUTER_API_KEY`, `TAVILY_API_KEY`, and
     `FIRECRAWL_API_KEY` in local `.env.local` (never committed).

## Phase 2 validation commands (run during `/implement`)

```bash
npm ci
npm run gate           # lint + typecheck + unit/acceptance tests + production build (no live keys)
npm run test:e2e       # Playwright e2e suite (Phase 1 + Phase 2 mocked-provider suites)
! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY" .next/static/
npm run eval:golden    # opt-in live-provider golden-set run (requires keys in .env.local; U1)
npx supabase db lint && npx supabase db reset   # once Postgres/Supabase is provisioned (U1)
```

## Phase 2 acceptance tests (encoded at `/acceptance`, 2026-12-15)

Red-by-design tests (run: `npm test` for `tests/phase2-*.test.mjs`,
`npm run test:e2e` for `e2e/phase2.spec.ts`). Initial run: `npm test` 52
tests — 23 Phase 1 pass, 29 Phase 2 fail, every Phase 2 failure an assertion
naming the unmet criterion (`loadModule` in `tests/helpers.mjs` turns a
missing module into that assertion, not a load/compile error).
`npx playwright test e2e/phase2.spec.ts`: 11 failed — the 2 route-contract
tests assert 401/400 and receive 404 (routes do not exist yet), and the 9 UI
tests time out waiting for their labelled control/button after a successful
sign-in (feature absent). No setup/compile errors (the new test files are
eslint- and `tsc --noEmit`-clean). SPEC.md gained the matching "Phase 2
acceptance criteria (refined)" subsection (P2-AC-1 to P2-AC-10); global
AC-1 to AC-35 unchanged.

### Criterion-to-test mapping

| Global AC / budget | P2 task(s) | Automated test(s) | Manual |
|---|---|---|---|
| AC-2 (session guard) | P2-T4, P2-T5 | `e2e/phase2.spec.ts` unauthenticated/bogus-cookie 401 test; route-file session check in `tests/phase2-settings.test.mjs` | — |
| AC-3 (server-only keys) | P2-T1, P2-T2, P2-T5, P2-T8 | `tests/phase2-ai-client.test.mjs` config/both-fail no-key-leak tests; Settings DOM test in e2e; evaluator-secret test in `tests/phase2-settings.test.mjs`; Phase 2 gate `.next/static/` grep (validation commands above) | — |
| AC-5 (unified client, defaults, switchable) | P2-T1, P2-T5 | `tests/phase2-ai-client.test.mjs` defaults/env/Settings-precedence and primary-success tests; Settings e2e persistence test | MV-4 (live) |
| AC-8 (thumb-zone text + toggle) | P2-T6 | e2e Estimate/Force-web-search tests | MV-1 |
| AC-9 (explicit values exact, U3 0%) | P2-T3, P2-T4, P2-T6, P2-T8 | `tests/phase2-prompts-schema.test.mjs` parse/apply tests; e2e explicit-values test; golden fixture structural test | MV-4 |
| AC-14 (Preview & Confirm, nothing saved until confirm) | P2-T4, P2-T6, P2-T7 | e2e multi-item Cancel/Confirm, editable/remove, correction Cancel tests | MV-6 |
| AC-15 (assumption note) | P2-T3, P2-T4, P2-T6, P2-T7 | schema validation/clause tests; e2e multi-item and correction tests | — |
| AC-16 (My Food Defaults) | P2-T3, P2-T5 | prompt-injection tests (both toggle directions); Settings e2e persistence test | MV-2 |
| AC-17 (grouped card + subtotal) | P2-T4, P2-T6 | e2e multi-item grouped-card/subtotal test | MV-3 |
| AC-20 (NL correction) | P2-T3, P2-T4, P2-T7 | correction prompt + `validateCorrectedItem` tests; e2e correction tests | MV-3 |
| AC-23 (metric only, kJ/4.184) | P2-T2, P2-T3, P2-T6 | `kjToKcal` test; prompt metric-schema test; schema rejection tests | — |
| AC-24 (backdating) | P2-T4, P2-T6 | e2e backdated Confirm test | — |
| AC-33 (Tavily/Firecrawl routing) | P2-T2, P2-T3, P2-T6, P2-T8 | `tests/phase2-search.test.mjs` classifier/Tavily/Firecrawl tests; e2e Force-web-search and no-web-result tests | MV-4 |
| AC-34 (failures: retry once, preserve input, never auto-save) | P2-T1–P2-T4, P2-T6, P2-T7 | client timeout/5xx/bad-JSON/both-fail tests; search fall-through tests; no-web clause test; e2e API 400/401/404/502 tests and UI Retry/Enter-manually/correction-retry tests | MV-4, MV-6 |
| U3 tolerances | P2-T8 | golden fixture structural test (categories + tolerance profiles) | MV-4 |
| U5 budgets (timeouts, caps, rate limit) | P2-T1–P2-T4 | config 100000 ms + AbortSignal tests; Tavily max-5/Firecrawl max-1/4000-char tests; schema 20-item test; rate-limit test (20 ok, 21st `RATE_LIMITED`, 0 extra calls); route `maxDuration = 220` file test; e2e 1001-char 400 test | MV-4 (latency) |
| P2-T5 migration | P2-T5 | `0002_phase2_up/down.sql` content test | MV-5 |
| P2-T8 harness | P2-T8 | fixture + `eval:golden` wiring/secret tests | MV-4 |

### Contracts and assumptions adopted at `/acceptance`

Where P2-T1 to P2-T8 left signatures/shapes unnamed, the tests nominate the
following; `/implement` builds to them (amend SPEC.md + this section
together if a different shape is chosen):

1. **Lib modules:** `src/lib/ai/config.ts`, `client.ts`, `prompts.ts`,
   `explicit-values.ts`, `schema.ts`, `src/lib/search/classifier.ts`,
   `web-search.ts`. Modules under `src/lib/` use relative `.ts` imports only
   (no `@/` alias) so `node --test` can load them, as in Phase 1.
2. **Config:** `resolveAiConfig(env = process.env, aiSettings?)` returns
   `{ primaryProvider, fallbackProvider, primary, fallback, providers,
   timeoutMs: 100000 }`; each provider summary is `{ provider, model,
   baseUrl, configured }` with no key values. Defaults: primary
   `opencode_go` / `deepseek-v4.1-flash` /
   `https://opencode.ai/zen/go/v1`; fallback `openrouter` /
   `deepseek/deepseek-v4.1-flash-1214` / `https://openrouter.ai/api/v1`.
   Precedence per field: non-empty Settings override > env var > default;
   `primaryProvider: null`, missing aiSettings, and empty-string models
   mean unset. Store default: `aiSettings = { primaryProvider: null,
   opencodeGoModel: "", openrouterModel: "" }` (empty = unset).
3. **Client:** `callAiStructured({ messages }, { fetchImpl, env, aiSettings,
   sessionKey })` resolves `{ data, providerUsed, fallbackUsed, model }`
   (`provider` accepted as alias for `providerUsed` only in the test's
   first-field check), sends `response_format` structured-output request to
   `<baseUrl>/chat/completions` with a server-side `Authorization: Bearer`
   header and an `AbortSignal`. Missing primary key = skip primary, call
   fallback only. Terminal rejection: Error with `code:
   "AI_PROVIDER_FAILED"`; rate-limit rejection: `code: "RATE_LIMITED"`.
   Rate limiting (20/min) applies when `sessionKey` is supplied; routes
   pass the session token hash as the key.
4. **Search:** `shouldSearchWeb(text, forceWebSearch)` is pure/deterministic.
   `searchWeb(text, { fetchImpl, env, forceWebSearch })` resolves
   `{ status, context, noWebResult, results }` with `status` one of
   `skipped|ok|empty|error` and never throws on search failure. Tavily:
   `https://api.tavily.com/search`, `max_results <= 5`, AbortSignal (U5 6s).
   Firecrawl: `https://api.firecrawl.dev/v2/scrape`, at most 1 URL (6s/8s
   U5 timeouts), full returned `context <= 4000` chars.
5. **Prompts:** `buildEstimatePrompt({ text, foodDefaults, webContext })`
   and `buildCorrectionPrompt({ entry, correctionText, foodDefaults,
   webContext })` return strings. Each default must be stated in a clause
   naming its category with its value within 80 chars (tests regex
   `/meat[\s\S]{0,80}raw/i` style); extraRules, webContext, user text, and
   the existing entry snapshot (name + kcal) appear verbatim.
6. **Explicit values:** `parseExplicitValues(text)` returns
   `{ kcal?, proteinG?, carbsG?, fatG?, grams? }` for `<n> kcal`,
   `<n>g P|protein`, `<n>g C|carbs|carbohydrates`, `<n>g F|fat`
   (case-insensitive). `applyExplicitValues(items, explicit)` returns items
   with explicit fields overwritten on the **first** item (flagged
   assumption: explicit values in one text describe one item).
   `extractPartialManualValues(text)` returns partial manual fields
   including `grams` when present.
7. **Schema:** `kjToKcal(kj) = kj / 4.184`. `validateEstimatedItems`
   accepts `{ items }` or a bare array of 1..20 items (finite non-negative
   numbers, non-blank `name`/`assumptionNote`, positive `grams` XOR
   `quantity`+non-empty `unit`) and throws otherwise.
   `validateCorrectedItem` accepts exactly 1 such item.
   `appendNoWebResultClause(items)` appends the no-web-result clause after
   the existing note exactly once (idempotent).
8. **Routes:** `POST /api/ai/estimate` request `{ text, forceWebSearch }`
   → `{ items, searchStatus, providerUsed, fallbackUsed }` with
   `searchStatus` one of `web-backed|ai-only|no-web-result`;
   `POST /api/ai/correct` request `{ entryId, correctionText,
   forceWebSearch }` → `{ originalEntryId, item, searchStatus,
   providerUsed, fallbackUsed }`. Both export `maxDuration = 220` (raised
   from 60 with the 100s text timeout in RYA-82), call
   `validateSession()` first, and never persist. Error body is
   `{ error, code, partialManual? }` with statuses 401 `UNAUTHORIZED`,
   400 `VALIDATION_ERROR` (missing/empty/over-1000-char text),
   404 `ENTRY_NOT_FOUND`, 502 `AI_PROVIDER_FAILED` (route maps a client
   `RATE_LIMITED` rejection to 429 with the same code; covered at client
   level in unit tests). `confirmAiEntries(localDate, items)` and
   `confirmEntryCorrection(entryId, patch)` are the only persisting paths;
   `updateEntry` additionally accepts `assumptionNote`; `DayView` carries a
   non-secret `aiConfigSummary` whose effective model IDs render as text in
   Settings.
9. **UI labels:** textbox `Meal description`; checkbox `Force web search`;
   buttons `Estimate`, `Confirm & Save`, `Cancel`, `Retry`,
   `Enter manually`, `Correct with AI`, correction submit `Correct`,
   Settings `Save AI settings`; heading `Preview & Confirm`; preview fields
   `Preview item N name|calories (kcal)|protein (g)|carbs (g)|fat (g)|grams
   (optional)` and `Remove item N`; correction textbox
   `Correction instruction`; Settings `Primary AI provider` (select values
   `opencode_go|openrouter`), `OpenCode Go model`, `OpenRouter model`.
   Preview & Confirm renders as a `<section>` containing the heading;
   "Save AI settings" shows a confirmation matching /settings saved/i
   (mirroring the existing Save settings notice).
   Preview shows the kcal delta (absolute value) for corrections, the
   search-status badge text, and a fallback notice containing "fallback"
   when `fallbackUsed` is true.
10. **Mocking strategy (narrows P2-T1's "test-only mock transport hook"):**
    the hook is the injectable `fetchImpl` dependency — no production
    mock backdoor/env fixture mode. Unit tests inject `fetchImpl` and pass
    fake env keys. E2E UI tests mock the two API routes at the browser
    boundary with `page.route` while Confirm/Cancel/Correction run the real
    Server Actions against the real store. E2E route-contract tests hit the
    real dev server and therefore assume **zero provider keys in the dev
    environment** (no `.env.local` keys during `npm run gate` /
    `test:e2e`); with keys present only the two no-keys API assertions
    change meaning (see MV-4/MV-6). Real-server success-path composition
    (search + prompt + client + route) is covered by the injected-fetch
    unit tests plus MV measurement live check in MV-4/MV-6, not by an
    automated success call to the real routes.
11. **Golden fixture:** `tests/fixtures/phase2-golden-text.json` is an array
    (or `{ cases }`) of 8-10 `{ id, category:
    explicit|branded|generic|correction, text, toleranceProfile:
    exact|branded|generic, correctionText?, reference? }` with the category
    contents asserted in the structural test. Live grading (U3: explicit
    exact; branded ±10% kcal / ±15% macros or ±2g <15g; generic ±15% kcal /
    ±20% macros or ±3g <15g) is MV-4.

Implementation note (2026-12-15, authorized by the user during `/implement`): the Playwright dev-server store is shared across tests, so three e2e tests were scoped to their own data without changing any assertion's intent — unique probe names (`protein bar probe`, `editable rice probe`) and row-scoped **Correct with AI** clicks via `correctButtonFor` in `e2e/phase2.spec.ts`. A Next dev-tools badge collision with the `/Next/` day-navigation locator was fixed with `devIndicators: false` in `next.config.ts`, and a 412px horizontal-overflow defect in two-column form grids found by the MV-1 emulation check was fixed with `min-width: 0` on form controls in `globals.css`.

### Manual validation

- **MV-1 (P2-T6, AC-8):** On a 412x915 viewport (device or mobile
  emulation), sign in and confirm the meal-description textbox, Force web
  search toggle, Estimate, Manual, and the Phase-3-labelled
  Photo/Barcode/Voice buttons are all in the fixed bottom bar and reachable
  one-handed with the thumb; submit text one-handed without horizontal
  scrolling.
- **MV-2 (P2-T5, AC-16):** On the same 412x915 viewport, open Settings and
  confirm "My Food Defaults", the AI provider/model switcher, and the
  effective-model summary render without overlap/clipping and remain usable.
- **MV-3 (P2-T7, AC-20):** Correct one standalone entry and one entry inside
  a grouped multi-item card via "Correct with AI"; confirm both update in
  place, the grouped card's subtotal recomputes, and timestamps/group
  membership are unchanged (row stays in its card).
- **MV-4 (P2-T8, U1/U3):** With user-supplied live keys in `.env.local`
  (never committed), run `npm run eval:golden`; confirm explicit cases match
  exactly, branded cases within U3 branded tolerances, generic cases within
  U3 generic tolerances, and record per-item deltas plus p50/p95 latency.
  If keys/device are unavailable at `/implement`, record this as deferred —
  never as passed.
- **MV-5 (P2-T5, U1):** Once Postgres/Supabase is provisioned, run
  `0002_phase2_up.sql` then `0002_phase2_down.sql` (and
  `npx supabase db lint && npx supabase db reset`); confirm `ai_settings`
  exists after up and is gone after down. Until then only the automated
  file-content test runs.
- **MV-6 (P2-T4, AC-14/AC-34):** With live keys, `POST /api/ai/estimate`
  authenticated for a known meal; confirm the day's stored entries are
  unchanged before Confirm, then confirm via the UI and confirm the saved
  rows/group persist after reload. Record AI response latency on the S26
  Plus over the user's connection, or record as deferred.

## Phase 2 rollback

- **Application:** promote the previous Vercel deployment (or `git revert`
  the Phase 2 commits). The Phase 1 manual-entry loop remains completely
  independent of AI/search providers.
- **Database:** run `supabase/migrations/0002_phase2_down.sql` to drop
  `settings.ai_settings`; existing `entries`, `entry_groups`,
  `target_snapshots`, `sessions`, and `food_defaults` are unaffected.

## Approved Phase 3 decisions (2026-12-18, from `ROADMAP.md`)

1. **U3 — Phase 3 golden-set tolerances and harness:**
   - Australian nutrition-label photos (AC-11, AC-23): standard rounding only
     (**±1 kcal** after `kJ / 4.184` conversion and **±0.1g** per-100g
     protein/carbs/fat).
   - General meal photos (AC-11): **±20% kcal** and **±25% macros** (or
     **±4g** when <15g).
   - Live golden-set evaluation uses an opt-in script
     (`npm run eval:golden:phase3`) gated on user-supplied label/meal photos
     and U1 keys; all automated suites (`npm run gate`, `npm run test:e2e`)
     run completely offline against mocked HTTP transports and fixtures.
2. **U4 — Cross-browser barcode decoder (AC-12):**
   - Use the `barcode-detector` WASM ponyfill backed by `zxing-wasm` (never
     relying on Firefox-missing native `BarcodeDetector`), plus a manual
     barcode-entry fallback and still-image upload/decode fallback when
     camera access is denied or unavailable.
   - Physical Samsung Galaxy S26 Plus Firefox Android camera benchmarking
     (frame-rate, low light, damaged barcodes) is deferred to manual /
     Phase 5 validation.
3. **U5 — Phase 3 payload, timeout, retry, and rate-limit budgets (AC-34):**
   - Photos: max **4 photos** per submission; client-side resize/JPEG
     compression to **<=1600px** long edge and **<=1 MB** per photo
     (**<=3.5 MB** total payload, staying under Vercel's 4.5 MB body limit);
     optional text note cap **<=1,000 chars**.
   - Vision estimation timeout: **20s primary + 20s single fallback retry**
     (route `maxDuration = 60` on Vercel).
   - Barcode lookup timeouts: **6s** for Open Food Facts, falling back to
     Tavily (**6s** timeout), then prompting to photograph the nutrition
     label.
   - Voice recording & transcription: max **60s** / **<=3.5 MB** audio
     (`audio/webm`, `audio/mp4`, or `audio/ogg`); **20s** timeout for
     OpenRouter transcription (`TRANSCRIPTION_MODEL`, default
     `xiaomi/mimo-v2.6-flash`, Q-017) with **1 automatic retry** on failure
     (within `maxDuration = 60`), then surface Retry while retaining the
     recording in memory (with manual typing always available).
   - Rate limit: all Phase 3 AI/vision, transcription, and Tavily-backed
     barcode routes share the existing **20 requests/minute/session** soft
     rate limit.
4. **AC-11 / AC-22 — Favorites/Pantry Phase 3 schema boundary:**
   - Saving a scanned packaged product (from nutrition-label photo or
     barcode scan) stores `name`, optional `brand`, optional `barcode`,
     per-100g nutrition (`kcal_per_100g`, `protein_per_100g`,
     `carbs_per_100g`, `fat_per_100g`), `default_serving_grams`, and
     optional `assumption_note`, enabling Phase 4 one-tap re-log at the
     default serving and grams-first scaling.
5. **Next.js rules (`AGENTS.md`):** Before writing or modifying Next.js
   routes, Server Actions, or config, consult the installed docs under
   `node_modules/next/dist/docs/` for this Next.js version.

## Phase 3 validation commands

```bash
npm ci
npm run gate                    # lint + typecheck + unit/acceptance tests + production build (offline, zero live keys)
npm run test:e2e                # Playwright e2e suite (Phase 1 + Phase 2 + Phase 3 mocked-provider suites)
! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY" .next/static/
npm run eval:golden:phase3      # opt-in live golden-set run (requires user-supplied photos + U1 keys in .env.local)
npx supabase db lint && npx supabase db reset   # once Postgres/Supabase is provisioned (U1)
```

## Phase 3 acceptance tests (encoded at `/acceptance`, 2026-12-18)

Red-by-design tests (run: `npm test` for `tests/phase3-*.test.mjs`,
`npm run test:e2e` for `e2e/phase3.spec.ts`). Initial run: `npm test` 84
tests — 56 Phase 1/2 pass, 28 Phase 3 fail, every Phase 3 failure an
assertion naming the unmet criterion (`loadModule` in `tests/helpers.mjs`
turns a missing module/export into that assertion, not a load/compile error).
`npx playwright test e2e/phase3.spec.ts`: 9 failed — the 2 route-contract
tests assert 401/400 and receive 404 (routes do not exist yet), and the 7 UI
tests fail immediately asserting the bottom-bar Photo/Barcode/Voice buttons
are enabled (currently disabled placeholders). Existing `e2e/phase1.spec.ts`
and `e2e/phase2.spec.ts` remain 20/20 green. No setup/compile errors
(`npm run lint` and `npm run typecheck` both clean). `SPEC.md` gained the
matching "Phase 3 acceptance criteria (refined)" subsection (`P3-AC-1` to
`P3-AC-10`); global `AC-1` to `AC-35` and Phase 2 `P2-AC-1` to `P2-AC-10`
remain unchanged.

### Criterion-to-test mapping (Phase 3)

| Global AC / budget | P3 task(s) | Automated test(s) | Manual |
|---|---|---|---|
| AC-2 (session guard) | P3-T2, P3-T3, P3-T4, P3-T5 | `tests/phase3-pantry-routes-golden.test.mjs` route-file `validateSession` + `savePantryItemAction` `requireSession` checks; `e2e/phase3.spec.ts` unauthenticated/bogus-cookie 401 tests on `/api/ai/photo`, `/api/barcode/lookup`, `/api/ai/transcribe` | — |
| AC-3 (server-only keys) | P3-T1, P3-T4, P3-T5, P3-T9 | `tests/phase3-vision.test.mjs` no-key-leak test; `tests/phase3-barcode.test.mjs` Tavily error no-key-leak test; `tests/phase3-voice.test.mjs` transcription config/error no-key-leak tests; `tests/phase3-pantry-routes-golden.test.mjs` evaluator secret check; Phase 3 gate `.next/static/` grep | — |
| AC-5 (unified client, vision + transcription config) | P3-T1, P3-T5 | `tests/phase3-vision.test.mjs` multimodal `callAiStructured` (20s timeout, single OpenRouter fallback, Settings precedence); `tests/phase3-voice.test.mjs` `resolveTranscriptionConfig` defaults & `TRANSCRIPTION_MODEL` env override | P3-MV-2 |
| AC-8 (thumb-zone Photo/Barcode/Voice buttons) | P3-T6, P3-T7, P3-T8 | `e2e/phase3.spec.ts` enabled Photo, Barcode, and Voice button flows | P3-MV-1 |
| AC-11 (label photo kJ->kcal + grams, meal multi-photo + note, save to Pantry) | P3-T1, P3-T2, P3-T3, P3-T6, P3-T9 | `tests/phase3-vision.test.mjs` label/meal prompts, payload validation, kJ->kcal scaling, `pantryCandidate`, image resize/budget helpers; `e2e/phase3.spec.ts` label photo + Save to Favorites/Pantry and multi-photo + note tests | P3-MV-2, P3-MV-4 |
| AC-12 (cross-browser WASM barcode, OFF -> Tavily -> label prompt, per-100g -> grams -> Preview) | P3-T4, P3-T7 | `tests/phase3-barcode.test.mjs` `barcode-detector` dependency, zero native `BarcodeDetector`, OFF hit (kcal & kJ), Tavily fallback, double-miss `suggestLabelPhoto`, per-100g scaling; `e2e/phase3.spec.ts` manual/camera-denied fallback, OFF/Tavily -> grams -> Preview & Pantry, double-miss -> Photograph nutrition label | P3-MV-4 |
| AC-13 (in-app recording + OpenRouter transcription, editable transcript, zero `SpeechRecognition`) | P3-T5, P3-T8 | `tests/phase3-voice.test.mjs` `resolveTranscriptionConfig`, `validateAudioUpload`, `transcribeAudio` (1 call, 1 retry, fail), zero `SpeechRecognition` in `src/`; `e2e/phase3.spec.ts` stubbed `MediaRecorder` -> editable `Meal description` -> Estimate -> Preview & Confirm | P3-MV-4 |
| AC-14 (Preview & Confirm, nothing saved until Confirm) | P3-T2, P3-T4, P3-T5, P3-T6, P3-T7, P3-T8 | `tests/phase3-pantry-routes-golden.test.mjs` zero-persistence check on API routes; `e2e/phase3.spec.ts` route-contract no-save + Photo Cancel/Confirm, Barcode Preview/Confirm, Voice -> Estimate -> Preview/Confirm | — |
| AC-15 (assumption note) | P3-T1, P3-T4, P3-T6, P3-T7 | `tests/phase3-vision.test.mjs` & `tests/phase3-barcode.test.mjs` non-blank assumptionNote checks; `e2e/phase3.spec.ts` label/meal/barcode assumption-note assertions | — |
| AC-16 (My Food Defaults in meal photos) | P3-T1 | `tests/phase3-vision.test.mjs` `buildMealPhotoPrompt` default & flipped `foodDefaults` + `extraRules` injection | — |
| AC-17 (grouped multi-item card + subtotal) | P3-T6 | `e2e/phase3.spec.ts` multi-photo + note grouped-card subtotal test | — |
| AC-22 (Favorites/Pantry Phase 3 save boundary) | P3-T3, P3-T6, P3-T7 | `tests/phase3-pantry-routes-golden.test.mjs` `0003_phase3_up/down.sql`, `savePantryItem`/`listPantryItems`/`findPantryItemByBarcode`, `savePantryItemAction`; `e2e/phase3.spec.ts` Save to Favorites/Pantry from label photo and barcode | P3-MV-3 |
| AC-23 (metric four nutrients only, `kJ / 4.184`) | P3-T1, P3-T3, P3-T4, P3-T6, P3-T7 | `tests/phase3-vision.test.mjs` label kJ->kcal & metric validation; `tests/phase3-barcode.test.mjs` OFF/Tavily kJ->kcal conversion; `tests/phase3-pantry-routes-golden.test.mjs` non-negative metric checks | — |
| AC-24 (backdating) | P3-T6, P3-T7 | `e2e/phase3.spec.ts` backdated Confirm for multi-photo meal and barcode item | — |
| AC-33 (Tavily barcode fallback) | P3-T4, P3-T7 | `tests/phase3-barcode.test.mjs` OFF miss/incomplete -> Tavily fallback test; `e2e/phase3.spec.ts` Tavily-backed barcode preview | — |
| AC-34 (retry once, preserve input, unreadable label fields flagged/blocked, never auto-save) | P3-T1, P3-T2, P3-T4, P3-T5, P3-T6, P3-T7, P3-T8 | `tests/phase3-vision.test.mjs` fallback retry, null/flagged unreadable fields (never invented); `tests/phase3-barcode.test.mjs` double-miss `suggestLabelPhoto`; `tests/phase3-voice.test.mjs` 1 retry + `TRANSCRIPTION_FAILED`; `e2e/phase3.spec.ts` 400/502 no-save, unreadable-field block + Retake, Photo Retry/Enter manually, Voice Retry transcription + manual typing | P3-MV-4 |
| U3 tolerances (label ±1 kcal / ±0.1g; meal ±20% / ±25% or ±4g) | P3-T1, P3-T9 | `tests/phase3-vision.test.mjs` label kJ->kcal rounding; `tests/phase3-pantry-routes-golden.test.mjs` golden manifest structure & tolerance profiles | P3-MV-2 |
| U4 (`barcode-detector` WASM ponyfill) | P3-T7 | `tests/phase3-barcode.test.mjs` dependency & decoder static checks | P3-MV-4 |
| U5 budgets (4 photos, <=1600px, <=1 MB/photo, <=3.5 MB total, 20s vision/voice, 6s barcode, 60s/3.5 MB audio, 20/min shared rate limit, `maxDuration = 60`) | P3-T1, P3-T2, P3-T4, P3-T5 | `tests/phase3-vision.test.mjs` payload caps, resize math, 20s timeout, shared rate limit; `tests/phase3-barcode.test.mjs` 6s AbortSignal & shared rate limit; `tests/phase3-voice.test.mjs` 60s/3.5 MB/MIME caps & shared rate limit; `tests/phase3-pantry-routes-golden.test.mjs` `maxDuration = 60`; `e2e/phase3.spec.ts` 400 over-limit route tests | P3-MV-2 |

### Contracts and assumptions adopted at `/acceptance` (Phase 3)

Where P3-T1 to P3-T9 left signatures/shapes unnamed, the tests nominate the
following; `/implement` builds to them (amend `SPEC.md` + this section
together if a different shape is chosen):

1. **Lib modules** (relative `.ts` imports only under `src/lib/` so `node --test` loads them):
   `src/lib/ai/config.ts` (extended), `src/lib/ai/client.ts` (extended),
   `src/lib/ai/vision-prompts.ts`, `src/lib/ai/vision-schema.ts`,
   `src/lib/ai/transcribe.ts`, `src/lib/media/image-compress.ts`,
   `src/lib/barcode/decoder.ts`, `src/lib/barcode/lookup.ts`,
   `src/lib/store.ts` (extended).
2. **Config & shared client/rate limit:**
   - `resolveAiConfig(env?, aiSettings?)` preserves all Phase 2 fields
     (`timeoutMs: 100000`) and adds `visionTimeoutMs: 20000`.
   - `resolveTranscriptionConfig(env = process.env)` returns
     `{ provider: "openrouter", model, baseUrl, configured, timeoutMs: 20000 }`
     with default `model: "xiaomi/mimo-v2.6-flash"` (`TRANSCRIPTION_MODEL` env
     override), `baseUrl: "https://openrouter.ai/api/v1"` (`OPENROUTER_BASE_URL`
     override), and zero API-key values.
   - `callAiStructured(request, deps?)` accepts optional `timeoutMs?: number`
     in `deps` (honored by the `AbortController` timer; vision passes `20000`)
     and multimodal `messages`.
   - `src/lib/ai/client.ts` exports `consumeSessionRateLimit(sessionKey)` so
     text, correction, vision, transcription, and Tavily barcode fallback share
     the single 20 req/min/session soft window (`code: "RATE_LIMITED"`).
3. **Vision prompts, schema, and image helpers:**
   - `buildLabelPrompt({ gramsEaten, note? })` and
     `buildMealPhotoPrompt({ note?, photoCount, foodDefaults })` return strings.
   - `validatePhotoRequest(payload)` validates `{ mode: "label" | "meal",
     photos: [{ mimeType, dataBase64, sizeBytes? }], gramsEaten?, note? }`
     against U5 caps (1..4 photos, `image/jpeg|image/png|image/webp`,
     `<= 1_048_576` bytes/photo, `<= 3_670_016` bytes total, note `<= 1000`
     chars, positive `gramsEaten` in label mode).
   - `validateLabelExtraction(payload)` converts `energyKjPer100g / 4.184` when
     `kcalPer100g` is absent/null, preserves `null` for missing/unreadable
     fields without inventing numbers, and validates non-blank `name` and
     `assumptionNote`.
   - `scaleLabelToItem(label, gramsEaten)` returns
     `{ item, flaggedFields, hasMissingRequiredValues, pantryCandidate }` where
     scaled fields stay `null` when per-100g is `null`, `flaggedFields` names
     all missing/unreadable/low-confidence fields (`kcal|proteinG|carbsG|fatG`),
     and `pantryCandidate` holds per-100g values + `defaultServingGrams`.
   - `validateMealPhotoItems(payload)` validates 1..20 metric items.
   - `src/lib/media/image-compress.ts` exports `PHOTO_MAX_COUNT = 4`,
     `PHOTO_MAX_LONG_EDGE = 1600`, `PHOTO_MAX_BYTES = 1_048_576`,
     `PHOTO_MAX_TOTAL_BYTES = 3_670_016`,
     `computeResizeDimensions(width, height, maxLongEdge = 1600)`, and
     `validatePhotoBatchBudget(byteSizes)`.
4. **Barcode decoder & lookup:**
   - `package.json` declares `barcode-detector` (WASM ponyfill, U4).
   - `src/lib/barcode/decoder.ts` imports from `barcode-detector` and never
     references native `window.BarcodeDetector` / `globalThis.BarcodeDetector`.
   - `src/lib/barcode/lookup.ts` exports `normalizeBarcode(raw)`,
     `lookupBarcode(barcode, { fetchImpl, env, sessionKey })`, and
     `scalePer100gToItem(product, gramsEaten)`.
   - `lookupBarcode` tries Open Food Facts
     (`https://world.openfoodfacts.org/api/v2/product/<barcode>.json`, 6s
     AbortSignal, kJ/4.184 fallback), then Tavily (`https://api.tavily.com/search`,
     6s AbortSignal, shared rate limit), then returns
     `{ found: false, source: "none", barcode, product: null, suggestLabelPhoto: true, message }`.
5. **Voice transcription:**
   - `src/lib/ai/transcribe.ts` exports `AUDIO_MAX_BYTES = 3_670_016`,
     `AUDIO_MAX_DURATION_SECONDS = 60`, `validateAudioUpload(meta)`, and
     `transcribeAudio({ audioBase64, mimeType, sizeBytes, durationSeconds },
     { fetchImpl, env, sessionKey })` resolving `{ transcript, model, retried }`
     (1 automatic retry on failure, 2 calls max) or rejecting with
     `code: "TRANSCRIPTION_FAILED"` / `"RATE_LIMITED"`.
6. **Pantry persistence & migration:**
   - `supabase/migrations/0003_phase3_up.sql` creates `public.pantry_items`
     with the approved 2026-12-18 columns, checks, and barcode index;
     `0003_phase3_down.sql` drops it.
   - `src/lib/store.ts` exports `savePantryItem`, `listPantryItems`,
     `findPantryItemByBarcode`; `src/app/actions.ts` exports
     `savePantryItemAction` guarded by `requireSession()`.
7. **API routes:**
   - `POST /api/ai/photo`, `POST /api/barcode/lookup`, `POST /api/ai/transcribe`
     all export `maxDuration = 60`, call `validateSession()` first (401
     `UNAUTHORIZED`), return 400 `VALIDATION_ERROR`, 429 `RATE_LIMITED`,
     502 (`AI_PROVIDER_FAILED` / `TRANSCRIPTION_FAILED`), and never persist.
8. **UI labels (in `Dashboard.tsx`):**
   - Enabled bottom-bar buttons: `Photo`, `Barcode`, `Voice`.
   - Photo panel (`<section>` with heading `Photo capture`): mode controls
     `Nutrition label` / `Meal photo(s)`, file input `Add photos`, label grams
     input `Grams eaten`, note input `Photo note (optional)`, submit button
     `Analyze photo`, failure actions `Retry` / `Enter manually`.
   - Preview & Confirm extensions: per-field unreadable warning naming the
     field, `Retake photo` button, `Confirm & Save` blocked until missing
     fields are filled, `Save to Favorites/Pantry` button showing confirmation
     matching `/saved to (favorites|pantry)/i`.
   - Barcode panel (`<section>` with heading `Barcode scanner`): manual input
     `Barcode number`, button `Look up barcode`, still-image input
     `Upload barcode image`; on hit: per-100g summary, `Grams eaten`,
     `Continue to Preview`, `Save to Favorites/Pantry`; on miss:
     `Photograph nutrition label` (opens Photo panel in `Nutrition label` mode)
     and `Enter manually`.
   - Voice UI: `Voice` starts `MediaRecorder`, shows `Stop recording`, posts to
     `/api/ai/transcribe`, fills editable `Meal description` textbox; on
     failure retains audio in memory and shows `Retry transcription`.
9. **Golden-set fixture & script:**
   - `tests/fixtures/phase3-golden-manifest.json` holds Australian label cases
     (`category: "label"`, `toleranceProfile: "label"`, U3 ±1 kcal / ±0.1g) and
     meal cases (`category: "meal"`, `toleranceProfile: "meal"`, U3 ±20% kcal /
     ±25% macros or ±4g <15g); `scripts/eval-phase3-golden.mjs` is wired to
     `"eval:golden:phase3"` in `package.json` with zero secrets.

## Phase 3 manual validation

- **P3-MV-1 (P3-T6/T7/T8, AC-8):** On a 412x915 viewport (mobile emulation
  or device), verify Photo, Barcode, and Voice buttons are all enabled in
  the fixed thumb-zone bar, open cleanly without horizontal overflow, and
  return to Preview & Confirm or Meal description with one-handed reach.
- **P3-MV-2 (P3-T9, U1/U3):** With user-supplied Australian label & meal
  photos and live keys in `.env.local` (never committed), run
  `npm run eval:golden:phase3`; verify label photos pass ±1 kcal / ±0.1g
  rounding and meal photos pass ±20% kcal / ±25% macros (±4g <15g). If
  photos/keys are unavailable during `/implement`, record as deferred —
  never as passed.
- **P3-MV-3 (P3-T3, U1):** Once Postgres/Supabase is provisioned, apply
  `0003_phase3_up.sql` then `0003_phase3_down.sql` (plus
  `npx supabase db lint && npx supabase db reset`) and verify
  `public.pantry_items` creation and clean rollback.
- **P3-MV-4 (P3-T6/T7/T8, AC-11/AC-12/AC-13, U4):** On the physical
  Samsung Galaxy S26 Plus in Firefox Android (primary), Chrome, and Brave,
  verify: (a) label + multi-photo capture & compression, (b) live camera
  barcode scanning (covered AU product + uncovered product falling through
  to label-photo prompt, including low light), and (c) in-app voice
  recording + transcription + phone-keyboard dictation. Deferred to device
  pass / Phase 5 when hardware is unavailable.

## Phase 3 rollback

- **Application:** promote the previous Vercel deployment (or `git revert`
  the Phase 3 commits). Phase 1 manual logging and Phase 2 AI text logging,
  web search, and correction remain independent of Phase 3 capture routes.
- **Database:** run `supabase/migrations/0003_phase3_down.sql` to drop
  `public.pantry_items`; existing `entries`, `entry_groups`,
  `target_snapshots`, `sessions`, and `settings` are unaffected.

## Completed

### Phase 5: Release readiness (completed and verified 2026-12-22, commit `263fce2`)

Verified `PASS` at commit `263fce2` (2026-12-22; verification report:
`.pipeline/verify-263fce2.md`; 0 open findings; 0 material gaps). Verified
P5-AC-1..P5-AC-10 and global AC-1..AC-35 in the Board-approved offline/
code-ready scope. Implemented P5-T1–P5-T6: async store + zero-dependency
PostgREST persistence adapter with in-memory fallback, minimal online-only
`/sw.js` service worker + registration/manifest hardening, route-family auth
matrix + session drills + `npm run audit:secrets`, offline production-build
`npm run test:perf` harness against the approved U5 thresholds, README
runbook/rollback/passcode-reset docs, and `RELEASE_CHECKLIST.md` AC-1..AC-35
evidence matrix. Verified evidence at `263fce2` (independent re-run):
`npm run gate` PASS (125/125 tests + production build), `npm run test:e2e`
PASS (39/39), `npm run audit:secrets` PASS, `npm run test:perf` PASS (all
approved p50/p95 and 4-photo budgets met, zero `/api/ai/*` or
`/api/barcode/*` during repeat logging), `.next/static/` secrets grep clean,
and production-build smoke PASS. **Deferred residuals — never recorded as
passed:** U1 cloud provisioning/free-tier verification (AC-4 completion),
live SQL migrations (`MV-5`, `P3-MV-3`, `P4-MV-3`), live golden sets (`MV-4`,
`MV-6`, `P3-MV-2`), physical S26 Plus checks (`AC-1` completion, `P3-MV-4`,
`P4-MV-1`, `P4-MV-2`, `U6`), live route/latency spot-checks, and the
Vercel/Supabase rollback rehearsal — all user-executed procedures in
`RELEASE_CHECKLIST.md`.

### Phase 4: History, favourites, trends, and gamification (completed and verified 2026-12-18, commit `c696fea`)

Verified `PASS` at commit `c696fea` (2026-12-18; verification report:
`.pipeline/verify-c696fea.md`). Verified acceptance criteria: AC-2, AC-3,
AC-11, AC-17, AC-19, AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-30, AC-31,
AC-32. Implemented P4-T1 to P4-T8 (`supabase/migrations/0004_phase4_up/down.sql`,
`src/lib/store.ts` Phase 4 persistence, `src/lib/favorites.ts`,
`src/lib/trends.ts`, `src/lib/gamification.ts`, `src/lib/export.ts`,
`src/app/api/export/route.ts`, session-guarded Phase 4 Server Actions in
`src/app/actions.ts`, gamification strip + collapsible Favorites & Recent
panel + History & Trends/weight log/export UI in `src/app/Dashboard.tsx`,
README Phase 4 docs) plus `c696fea` verify-fix batch (device-local `todayLocalDate`
for cross-timezone gamification and weight auto-recalc, clearing stale
`manualGoal` on auto-recalc, refreshing open Favorites panel on Pantry save,
and cross-timezone regression tests). Verified evidence at `c696fea`:
`npm run gate` PASS (`eslint` 0 errors, `tsc --noEmit` 0 errors, 109/109 unit
tests including Phase 4 acceptance + verify-fix tests, `next build` clean);
`npm run test:e2e` 37/37 PASS (Phase 1: 9, Phase 2: 11, Phase 3: 11,
Phase 4: 6); `.next/static/` secrets grep clean; live production `next start`
(`TZ=UTC`) auth/revocation + `/api/export` (401/400/200 attachment/no-store
CSV & JSON with zero secrets), 412x915 light/AMOLED true-black (`rgb(0, 0, 0)`)
zero-overflow probe (`P4-MV-1` emulation PASS; `P4-MV-2` CSV/JSON payload
PASS), and cross-timezone `Pacific/Kiritimati` Playwright probe PASS.
**Deferred residuals — never recorded as passed:** P4-MV-3 live Supabase
`0004_phase4_up/down.sql` execution + `supabase db lint`/`db reset` (no
Postgres provisioned; automated migration file-content test only) and
physical Samsung Galaxy S26 Plus device/spreadsheet visual check deferred
to Phase 5 (U1/U6).

#### Approved Phase 4 decisions (from `ROADMAP.md` and `SPEC.md`)

1. **U2 — Streak and target-hit definitions (AC-32, approved 2026-12-15):**
   - A local calendar day counts toward the logging streak if it has at least
     one confirmed (non-deleted) entry after all edits/deletions (`entries`
     store UTC `created_at` plus device-local `local_date`).
   - The current streak runs consecutively up to today (`todayLocalDate`), or
     through yesterday (`todayLocalDate - 1`) if today has no entry yet (`0`
     if neither today nor yesterday has an entry).
   - A day is a target-hit if it has at least one confirmed entry AND its
     total kcal is `<= snapshot.kcal` for `limit` goals (Maintenance, Cutting,
     manual override) or `>= snapshot.kcal` for `surplus` (Bulking / custom
     positive offset) goals.
   - A same-day goal change updates only that day's snapshot; completed past
     days never change (AC-25). Streaks, weekly target-hit dots, and
     7/14/30-day milestone badges recompute dynamically whenever past or
     current days are logged, edited, deleted, or restored.
2. **AC-11 / AC-22 — Favorites/Pantry schema boundary (approved 2026-12-18):**
   - Phase 3 already created `public.pantry_items` (`0003_phase3_up.sql`) with
     per-100g nutrition and `default_serving_grams`. Phase 4 adds one-tap
     re-logging (at default serving or grams-first custom scaling, AC-19) from
     Pantry, plus saved Favorites (single items and multi-item grouped meals)
     and derived Recent Meals — always stamping fresh `created_at` at re-log
     time, assigning a fresh `group_id` for grouped meals, and bypassing AI
     and search entirely.
3. **AC-26 / AC-30 — Optional automatic TDEE recalculation on weight check-in:**
   - Metric `kg` check-ins only (AC-23). Automatic TDEE recalculation is
     strictly opt-in (`autoRecalcTdee`, default `false`). When enabled with a
     saved TDEE profile and goal selection, logging a latest weight check-in
     recalculates via `calculateTdee` + `goalFromSelection` and updates only
     the active/today target snapshot — never rewriting completed past days
     (AC-25).
4. **Next.js rules (`AGENTS.md`):** Before writing or modifying Next.js
   Route Handlers, Server Actions, or config, consult the installed docs under
   `node_modules/next/dist/docs/` for this Next.js version. Modules under
   `src/lib/` must keep relative `.ts` imports only (no `@/` alias) so
   `node --test` can load them directly.

#### Phase 4 validation commands

```bash
npm ci
npm run gate                    # lint + typecheck + unit/acceptance tests + production build (offline, zero live keys)
npm run test:e2e                # Playwright e2e suite (Phases 1–4)
! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY" .next/static/
npx supabase db lint && npx supabase db reset   # once Postgres/Supabase is provisioned (U1)
```

#### Phase 4 acceptance tests (encoded at `/acceptance`, 2026-12-18)

Red-by-design tests (run: `npm test` for `tests/phase4-*.test.mjs`,
`npx playwright test e2e/phase4.spec.ts` / `npm run test:e2e` for
`e2e/phase4.spec.ts`). Initial run: `npm test` 107 tests — 90 Phase 1–3 pass,
17 Phase 4 fail, every Phase 4 failure an assertion naming the unmet criterion
(`loadModule` in `tests/helpers.mjs` turns a missing module/export into that
assertion, not a load/compile error). `npx playwright test e2e/phase4.spec.ts`:
5/5 failed on expected assertions (`/api/export` 404 vs 401, missing `Save to
Favorites`, missing `Logging streak and goals` region, missing `History &
Trends` section). No setup/compile errors (`npm run lint` and `npm run
typecheck` both clean). `SPEC.md` gained the matching "Phase 4 acceptance
criteria (refined)" subsection (`P4-AC-1` to `P4-AC-9`); global `AC-1` to
`AC-35`, Phase 2 `P2-AC-1` to `P2-AC-10`, and Phase 3 `P3-AC-1` to `P3-AC-10`
remain unchanged.

##### Criterion-to-test mapping (Phase 4)

| Global AC / budget | P4 task(s) | Automated test(s) | Manual |
|---|---|---|---|
| AC-2 (session guard) | P4-T1–P4-T5 | `tests/phase4-store-migrations.test.mjs` `actions.ts` `requireSession()` & `/api/export` `validateSession` checks; `e2e/phase4.spec.ts` unauthenticated/bogus-cookie 401 test on `GET /api/export` | — |
| AC-3 (server-only keys, no secret leakage) | P4-T1, P4-T5, P4-T8 | `tests/phase4-export.test.mjs` JSON secret-exclusion test (`passcodeHash`, `tokenHash`); `e2e/phase4.spec.ts` CSV/JSON secret-exclusion assertions; Phase 4 gate `.next/static/` grep | P4-MV-2 |
| AC-11 (saved packaged Pantry reuse) | P4-T1, P4-T2, P4-T6 | `tests/phase4-store-migrations.test.mjs` `deletePantryItem`; `tests/phase4-favorites.test.mjs` `buildRelogEntriesFromPantry`; `e2e/phase4.spec.ts` barcode-to-Pantry one-tap default & custom grams re-log | P4-MV-1 |
| AC-17 (grouped meal card + subtotal, flat list) | P4-T2, P4-T6 | `tests/phase4-favorites.test.mjs` `deriveRecentMeals` & fresh `groupId` re-log; `e2e/phase4.spec.ts` grouped Favorite save & re-log subtotal test | P4-MV-1 |
| AC-19 (grams-first proportional scaling) | P4-T2, P4-T6 | `tests/phase4-favorites.test.mjs` `buildRelogEntriesFromPantry` custom grams scaling; `e2e/phase4.spec.ts` Pantry custom grams re-log test (`50g -> 200 kcal`, `100g -> 400 kcal`) | — |
| AC-22 (Favorites & Recent one-tap re-log, zero AI, fresh timestamp) | P4-T1, P4-T2, P4-T6, P4-T8 | `tests/phase4-store-migrations.test.mjs` `0004_phase4_up/down.sql` & Favorite CRUD; `tests/phase4-favorites.test.mjs` frozen values, fresh `createdAt`/`groupId`, zero `fetch`; `e2e/phase4.spec.ts` zero `/api/ai/*` or `/api/barcode/*` requests on re-log | P4-MV-1, P4-MV-3 |
| AC-23 (strictly metric four nutrients + `kg`) | P4-T1–P4-T3, P4-T5–P4-T7 | `tests/phase4-store-migrations.test.mjs` positive `weight_kg` & non-negative macro checks; `tests/phase4-trends.test.mjs` `kg` trend & TDEE; `tests/phase4-export.test.mjs` metric units & CSV columns; `e2e/phase4.spec.ts` export & weight check-in tests | P4-MV-2 |
| AC-24 (local midnight, backdating) | P4-T2–P4-T4, P4-T6, P4-T7 | `tests/phase4-favorites.test.mjs` backdated re-log; `tests/phase4-gamification.test.mjs` month/year boundaries & backdating gap-fill; `e2e/phase4.spec.ts` backdated Favorite re-log & dynamic streak/dot recomputation | — |
| AC-25 (historical target preservation) | P4-T1–P4-T4, P4-T7 | `tests/phase4-trends.test.mjs` frozen snapshot pairing; `tests/phase4-gamification.test.mjs` frozen `limit` vs `surplus` dots; `e2e/phase4.spec.ts` auto TDEE recalc updates today without altering past day's 1950 kcal snapshot | — |
| AC-26 (7d/30d charts & averages, kg weight log + trend + optional auto TDEE recalc) | P4-T1, P4-T3, P4-T7, P4-T8 | `tests/phase4-store-migrations.test.mjs` `weight_checkins` & `auto_recalc_tdee` default `false`; `tests/phase4-trends.test.mjs` `buildCalorieSeries` (7d/30d), `buildWeightTrend`, `recalculateTdeeForWeight`; `e2e/phase4.spec.ts` 7d/30d toggle, weight log, trend SVG, opt-in auto recalc | P4-MV-1, P4-MV-3 |
| AC-27 (one-tap CSV & JSON export) | P4-T5, P4-T7, P4-T8 | `tests/phase4-export.test.mjs` `buildJsonExport` & `buildCsvExport` (RFC-4180); `tests/phase4-store-migrations.test.mjs` `/api/export` route & README checks; `e2e/phase4.spec.ts` API 401/400/200 & UI download tests | P4-MV-2 |
| AC-30 (Set as my daily goal + auto TDEE recalc persistence + manual override) | P4-T1, P4-T3, P4-T7 | `tests/phase4-store-migrations.test.mjs` `tdee_profile`/`tdee_goal_selection` columns & settings normalization; `tests/phase4-trends.test.mjs` `recalculateTdeeForWeight`; `e2e/phase4.spec.ts` TDEE goal + weight check-in auto recalc | — |
| AC-31 (system/light/AMOLED dark theme, minimal One UI aesthetic) | P4-T6, P4-T7 | Collapsible `Favorites & Recent` panel + minimal `Logging streak and goals` strip verified in `e2e/phase4.spec.ts` (Phase 1–3 theme/layout tests preserved) | P4-MV-1 |
| AC-32 / U2 (streak counter, weekly target-hit dots, 7/14/30-day milestone badges) | P4-T4, P4-T7, P4-T8 | `tests/phase4-gamification.test.mjs` empty, today, yesterday-preserved, gap, month/year boundaries, backdate/delete/undo dynamic recompute, limit vs surplus dots, 7/14/30 badges; `e2e/phase4.spec.ts` UI streak/dots/badges & delete/undo recompute | P4-MV-1 |

##### Contracts and assumptions adopted at `/acceptance` (Phase 4)

Where P4-T1 to P4-T8 left signatures/shapes unnamed, the tests nominate the
following; `/implement` builds to them (amend `SPEC.md` + this section together
if a different shape is chosen):

1. **Lib modules** (relative `.ts` imports only under `src/lib/` so `node --test`
   loads them directly): `src/lib/store.ts` (extended), `src/lib/favorites.ts`,
   `src/lib/trends.ts`, `src/lib/gamification.ts`, `src/lib/export.ts`.
2. **Migrations & store (`P4-T1`):**
   - `supabase/migrations/0004_phase4_up.sql` creates `public.favorite_meals`,
     `public.weight_checkins` (`local_date date unique not null`, `weight_kg > 0`,
     index on `local_date`), and alters `public.settings` to add
     `tdee_profile jsonb`, `tdee_goal_selection jsonb`, and
     `auto_recalc_tdee boolean not null default false`; `0004_phase4_down.sql`
     drops both tables and all three columns cleanly.
   - `src/lib/store.ts` exports `saveFavoriteMeal`, `listFavoriteMeals`,
     `deleteFavoriteMeal`, `deletePantryItem`, `saveWeightCheckIn` (upserts on
     `localDate`, validates `YYYY-MM-DD` and `weightKg > 0`),
     `listWeightCheckIns` (ascending by `localDate`), `deleteWeightCheckIn`,
     and `listAllEntries` (non-deleted entries ordered chronologically).
     `getSettings()` normalizes `tdeeProfile: null`, `tdeeGoalSelection: null`,
     and `autoRecalcTdee: false`.
3. **Favorites & Recents (`P4-T2`, `src/lib/favorites.ts`):**
   - `deriveRecentMeals(entries, limit?)` returns `{ key, kind: "single"|"group",
     name, lastLoggedAt, lastLocalDate, totalKcal, totalProteinG, totalCarbsG,
     totalFatG, items }[]` ordered newest first, excluding deleted entries,
     deduplicated cleanly.
   - `buildRelogEntriesFromPantry(item, localDate, { grams? })`,
     `buildRelogEntriesFromFavorite(favorite, localDate)`, and
     `buildRelogEntriesFromRecent(recent, localDate)` return `EntryInput[]` with
     `groupId: null` so `createEntriesSubmission` assigns a fresh `groupId` for
     multi-item meals and stamps a fresh `createdAt` at re-log time with zero
     network/AI calls.
4. **Trends & auto TDEE (`P4-T3`, `src/lib/trends.ts`):**
   - `buildCalorieSeries({ entries, snapshots, currentGoal, anchorDate, days })`
     returns `{ days, anchorDate, points, loggedDaysCount, averageLoggedKcal,
     averageWindowKcal, averageLoggedMacros }` where each point has `{ date,
     kcal, proteinG, carbsG, fatG, hasEntries, target }` paired with its frozen
     historical `TargetSnapshot`.
   - `buildWeightTrend(checkIns, windowSize?)` returns `{ points: [{ id,
     localDate, weightKg, trendKg, note }], startWeightKg, latestWeightKg,
     deltaKg }`.
   - `recalculateTdeeForWeight(profile, selection, newWeightKg)` validates
     `newWeightKg > 0` and delegates to `calculateTdee` + `goalFromSelection`.
5. **Gamification (`P4-T4`, `src/lib/gamification.ts`):**
   - `computeGamification({ entries, snapshots, currentGoal, todayLocalDate })`
     returns `{ currentStreak, longestStreak, weeklyDots, badges }` following U2
     strictly; `weeklyDots` has 7 ascending daily items (`{ date, hasEntries,
     totalKcal, targetKcal, targetKind, status: "hit"|"miss"|"empty" }`);
     `badges` has 3 entries with `threshold` `[7, 14, 30]` and `{ id, label,
     threshold, earned, progress }`.
6. **Export (`P4-T5`, `src/lib/export.ts` & `src/app/api/export/route.ts`):**
   - `buildJsonExport({ entries, snapshots, pantryItems, favoriteMeals,
     weightCheckIns, settings, exportedAt? })` returns `{ schemaVersion: 1,
     exportedAt, units: { energy: "kcal", macros: "g", bodyWeight: "kg",
     height: "cm" }, entries, targetSnapshots, pantryItems, favoriteMeals,
     weightCheckIns, settings }` excluding soft-deleted entries, `passcodeHash`,
     session tokens, and API keys.
   - `buildCsvExport(entries)` returns RFC-4180 CSV with header
     `local_date,created_at,group_id,name,kcal,protein_g,carbs_g,fat_g,grams,quantity,unit,assumption_note`.
   - `GET /api/export?format=csv|json` validates session first (`401
     UNAUTHORIZED`), returns `400 VALIDATION_ERROR` on missing/bad format, and
     serves `200` with `Content-Disposition: attachment` and `Cache-Control:
     no-store`.
7. **Server Actions (`src/app/actions.ts`):**
   - Exports `getFavoritesAndRecents`, `saveEntryToFavorites`,
     `saveGroupToFavorites`, `saveFavoriteMealAction`,
     `deleteFavoriteMealAction`, `deletePantryItemAction`, `relogPantryItem`,
     `relogFavoriteMeal`, `relogRecentMeal`, `getTrendsView`, `logWeightCheckIn`,
     `deleteWeightCheckInAction`, `saveAutoRecalcTdee` (all guarded by
     `await requireSession()`). `DayView` attaches `gamification`; `applyGoal`
     optionally accepts `{ profile, selection }` to persist TDEE profile/goal
     selection for opt-in auto-recalculation.
8. **UI labels & collision-free layout (`src/app/Dashboard.tsx`):**
   - Lightweight gamification region: `<section aria-label="Logging streak and goals">`
     near the hero with `Streak: N days` (or `1 day`), weekly calendar container
     `aria-label="Weekly target-hit calendar"` holding 7 elements whose
     `aria-label` includes date and `hit|miss|empty`, and badges container
     `aria-label="Milestone badges"` listing `7-day streak`, `14-day streak`,
     `30-day streak`.
   - Collapsible **Favorites & Recent** panel (closed by default so home stays
     minimal and existing Phase 1–3 unscoped `page.getByText(...)` tests never
     collide with Recent/Pantry rows): toggle button `Favorites & Recent` opens
     `<section>` with heading `Favorites & Recent`, subsections `Pantry`,
     `Favorites`, `Recent meals`, per-item `Re-log` buttons, Pantry custom-grams
     input `Re-log grams for <name>`, and `Save to Favorites` buttons on day
     entries, grouped cards, and Recent meals.
   - **History & Trends** section (`<section>` with heading `History & Trends`):
     `7 days` / `30 days` buttons (`aria-pressed`), `<svg role="img" aria-label="Calorie trend chart">`
     and `7-day average` / `30-day average` text; **Weight log** inputs
     `Check-in weight (kg)` (distinct from TDEE calculator's `Weight (kg)`),
     `Check-in date`, `Weight note (optional)`, button `Log weight`, checkbox
     `Auto-recalculate TDEE on weight check-in`, `<svg role="img" aria-label="Weight trend chart">`;
     and **Export CSV** / **Export JSON** controls downloading from
     `/api/export?format=csv|json`.

#### Phase 4 tasks

- [x] **P4-T1 Phase 4 database migration and persistence layer (Favorites, weight check-ins, and TDEE auto-recalc settings)** (AC-2, AC-11, AC-22, AC-23, AC-25, AC-26, AC-30)
  - Add reversible SQL migrations `supabase/migrations/0004_phase4_up.sql`
    and `supabase/migrations/0004_phase4_down.sql`:
    - `public.favorite_meals` (`id`, `name`, `kind` `'single' | 'group'`,
      `items jsonb` of frozen metric items, `created_at`, `updated_at`),
      complementing `public.pantry_items` from `0003_phase3_up.sql`.
    - `public.weight_checkins` (`id`, `local_date date unique not null`,
      `weight_kg numeric not null check (weight_kg > 0)`, `note text`,
      `created_at`, `updated_at`, index on `local_date`).
    - Extend `public.settings` with `tdee_profile jsonb`,
      `tdee_goal_selection jsonb`, and
      `auto_recalc_tdee boolean not null default false`.
  - Extend `src/lib/store.ts` with matching in-memory persistence and metric
    validation for `FavoriteMeal` CRUD, `deletePantryItem`, `WeightCheckIn`
    upsert/list/delete, `listAllEntries` (non-deleted), and backward-compatible
    `AppSettings` normalization (never exposing `passcodeHash`).
  - **Validation:** `npm run gate` (migration SQL content/reversibility tests,
    store CRUD and metric validation unit tests); live SQL execution deferred
    to `P4-MV-3` (U1).

- [x] **P4-T2 Favorites/Pantry and Recent Meals logic and one-tap re-log Server Actions** (AC-2, AC-11, AC-17, AC-19, AC-22, AC-23, AC-24, AC-25)
  - Create pure module `src/lib/favorites.ts` (relative `.ts` imports only):
    - Derive Recent Meals (both single items and whole grouped meals by
      `groupId`) ordered most-recently-logged first, deduplicated cleanly with
      combined subtotals for groups.
    - Build re-log entry payloads from a `PantryItem` (at `defaultServingGrams`
      or custom grams via grams-first proportional scaling), a saved
      `FavoriteMeal` (single or group), or a Recent Meal (single or group).
    - Preserve frozen kcal/P/C/F/portion/assumption notes, apply the target
      `localDate` (today or backdated), stamp a fresh `createdAt` at re-log
      time, assign a fresh `groupId` for multi-item meals, and perform **zero
      AI or web-search calls**.
  - Add session-guarded (`requireSession()`) Server Actions in
    `src/app/actions.ts` for listing Favorites/Pantry/Recents, saving a logged
    single entry or grouped meal to Favorites, deleting Favorites/Pantry items,
    and one-tap re-logging Pantry items, Favorites, or Recent Meals onto a
    specified `localDate`.
  - **Validation:** `npm run gate` (unit tests for frozen numbers, fresh
    timestamps, fresh `groupId`, grams-first Pantry scaling, backdated target
    snapshots, zero AI/fetch calls, and session guard checks).

- [x] **P4-T3 7-day / 30-day calorie analytics, weight trend calculation, and optional automatic TDEE recalculation** (AC-2, AC-23, AC-24, AC-25, AC-26, AC-30)
  - Create pure module `src/lib/trends.ts` (relative `.ts` imports only):
    - `buildCalorieSeries` for 7-day and 30-day windows ending on an anchor
      `localDate`: daily eaten kcal/macros paired with each date's historical
      `TargetSnapshot` (AC-25), plus averages across logged days and the full
      window.
    - `buildWeightTrend` over metric `kg` check-ins ordered by `localDate`,
      computing moving-average trend-line points and net `kg` delta.
    - `recalculateTdeeForWeight` reusing `calculateTdee` + `goalFromSelection`
      from `src/lib/tdee.ts`.
  - Update `applyGoal` and add session-guarded Server Actions in
    `src/app/actions.ts` to persist `tdeeProfile`/`tdeeGoalSelection`, toggle
    `autoRecalcTdee`, log/delete weight check-ins, and serve the trends view.
    When `autoRecalcTdee` is enabled and a latest weight check-in is saved,
    recalculate and update today's snapshot via `setGoalForDate` without
    rewriting any past day's snapshot (AC-25, AC-26, AC-30).
  - **Validation:** `npm run gate` (unit tests for 7d/30d series, historical
    snapshot preservation, average math, weight trend line, and opt-in auto
    TDEE recalculation on vs off).

- [x] **P4-T4 Gamification engine: logging streaks, weekly target-hit dots, and 7/14/30-day milestone badges** (AC-24, AC-25, AC-32; approved U2)
  - Create pure module `src/lib/gamification.ts` (relative `.ts` imports only)
    strictly implementing U2:
    - Current logging streak (consecutive local dates with `>= 1` non-deleted
      entry ending on today, or ending on yesterday when today has no entry
      yet) and longest streak across history.
    - Weekly target-hit dots (7 consecutive local calendar days) evaluating
      each day's total against its frozen `TargetSnapshot`: `hit` when
      `hasEntries` and `totalKcal <= target.kcal` (for `limit` goals) or
      `totalKcal >= target.kcal` (for `surplus` / Bulking goals); `miss` when
      entries fall outside target; `empty` when no entries exist.
    - Milestone badges for 7-day, 14-day, and 30-day streaks (earned state and
      progress), dynamically recomputed from current entries and snapshots so
      backdated logs, edits, deletions, undos, and same-day goal changes always
      yield consistent state without altering past snapshots.
  - Attach computed gamification summary to `DayView` in `src/app/actions.ts`
    so every home load and mutation reflects up-to-date streak, dots, and
    badges.
  - **Validation:** `npm run gate` (unit tests covering empty history, active
    today streak, yesterday-preserved streak, gap break, backdated log filling
    a gap and unlocking 7/14/30-day badges, deletion breaking streak/badge and
    undo restoring it, limit vs Bulking `surplus` target-hit rules, same-day
    goal change vs frozen past snapshots, and month/year/midnight date
    boundaries).

- [x] **P4-T5 Authenticated one-tap CSV and JSON data export endpoint** (AC-2, AC-3, AC-23, AC-27)
  - Create pure module `src/lib/export.ts` (relative `.ts` imports only):
    - `buildJsonExport` returning versioned metric JSON containing active
      entries, target snapshots, pantry items, favorite meals, weight
      check-ins, and strictly non-secret settings (explicitly excluding
      `passcodeHash`, session tokens, and API keys).
    - `buildCsvExport` returning RFC-4180 properly escaped CSV with metric
      columns (`local_date,created_at,group_id,name,kcal,protein_g,carbs_g,fat_g,grams,quantity,unit,assumption_note`)
      for active entries ordered chronologically.
  - Implement Route Handler `src/app/api/export/route.ts` (consult
    `node_modules/next/dist/docs/` before writing):
    - Calls `validateSession()` first; returns `401` `UNAUTHORIZED` when
      unauthenticated or cookie is bogus/revoked (AC-2).
    - Supports `GET /api/export?format=csv` and `GET /api/export?format=json`
      (`400` `VALIDATION_ERROR` otherwise), with `Content-Disposition:
      attachment` and `Cache-Control: no-store`.
  - **Validation:** `npm run gate` (CSV/JSON round-trip and secret-exclusion
    unit tests) + `npm run test:e2e` (401 unauthenticated/bogus-cookie, 400
    bad format, and 200 CSV/JSON attachment contract tests).

- [x] **P4-T6 Favorites/Pantry and Recent Meals UI with one-tap re-logging** (AC-11, AC-17, AC-19, AC-22, AC-23, AC-24, AC-31)
  - Add a clean, minimal **Favorites & Recent** panel in `src/app/Dashboard.tsx`
    (respecting system/light/AMOLED dark theme and 412px mobile layout):
    - Pantry list (items saved from Phase 3 label/barcode scans) with one-tap
      **Re-log** at default serving grams, optional custom grams input
      (grams-first scaling), and delete control.
    - Saved Favorites (single items and grouped meals) with one-tap **Re-log**
      onto the viewed/backdated date and remove control.
    - Recent Meals (single items and whole grouped meals) with one-tap
      **Re-log** and **Save to Favorites** actions; add **Save to Favorites**
      controls to day-list entries and grouped meal cards.
    - Re-logging refreshes the viewed day immediately with zero `/api/ai/*` or
      `/api/barcode/*` requests.
  - **Validation:** `npm run test:e2e` (Playwright flows for saving single &
    grouped meals to Favorites, re-logging Pantry items at default and custom
    grams, one-tap re-logging Recent single & grouped meals onto today and a
    backdated date with fresh timestamps and zero AI network calls);
    `P4-MV-1` mobile 412x915 visual check.

- [x] **P4-T7 History, Trends, Weight Log, Export, and lightweight Gamification UI** (AC-23, AC-24, AC-25, AC-26, AC-27, AC-30, AC-31, AC-32)
  - Add lightweight, uncluttered gamification UI near the home hero in
    `src/app/Dashboard.tsx`: daily logging streak counter, 7-day weekly
    target-hit dots (accessible labels/status for hit/miss/empty), and
    7/14/30-day milestone badges.
  - Add **History & Trends** section in `src/app/Dashboard.tsx`:
    - 7-day and 30-day toggleable SVG calorie chart (eaten vs historical
      target) and calorie averages.
    - Body-weight check-in form (`kg`, date, optional note), check-in list
      with delete, SVG weight trend line, and opt-in **Auto-recalculate TDEE
      on weight check-in** toggle wired to the saved TDEE profile/selection
      (updated when setting a goal in `TdeeCalculator`).
    - One-tap **Export CSV** and **Export JSON** controls downloading from
      `/api/export?format=csv|json`.
  - **Validation:** `npm run test:e2e` (Playwright flows covering seeded
    multi-day history, backdated edits recomputing streaks/dots/badges, 7d/30d
    chart and average switching, weight check-in + trend + opt-in auto TDEE
    recalculation preserving past snapshots, and CSV/JSON export downloads);
    `P4-MV-1` and `P4-MV-2` manual checks.

- [x] **P4-T8 Phase 4 regression gate, secrets audit, and run documentation** (AC-2, AC-3, AC-22, AC-26, AC-27, AC-32)
  - Update `README.md` with Phase 4 documentation (Favorites/Pantry & Recent
    Meals re-logging, 7/30-day trends & weight check-ins with optional TDEE
    recalculation, CSV/JSON export, U2 streak/target-hit definitions, and
    `0004_phase4_up/down.sql` migration + rollback).
  - Run full automated validation (`npm run gate`, `npm run test:e2e`) and
    verify `.next/static/` secrets grep and export secret-exclusion checks
    pass with zero Phase 1–4 regressions.
  - **Validation:** `npm run gate`, `npm run test:e2e`, `.next/static/`
    secrets grep clean.

#### Phase 4 manual validation

- **P4-MV-1 (P4-T6/T7, AC-22/AC-26/AC-31/AC-32):** On a 412x915 viewport
  (mobile emulation or device) in both light and AMOLED true-black dark mode,
  verify the streak counter, weekly target-hit dots, milestone badges,
  Favorites/Pantry/Recent one-tap re-log panel, 7d/30d calorie charts, and
  weight trend render cleanly without clutter or horizontal scrolling
  (`scrollWidth === innerWidth`).
- **P4-MV-2 (P4-T5/T7, AC-27):** Download both the CSV and JSON exports from
  a seeded multi-day session; open the CSV in a spreadsheet/CSV parser and
  inspect the JSON text to verify metric units, intact entries/groups/weights/
  favorites/snapshots, and zero secret/passcodeHash fields.
- **P4-MV-3 (P4-T1, U1):** Once Postgres/Supabase is provisioned, apply
  `0004_phase4_up.sql` then `0004_phase4_down.sql` (plus
  `npx supabase db lint && npx supabase db reset`) and verify
  `favorite_meals`, `weight_checkins`, and `settings` column creation and
  clean rollback.

#### Phase 4 rollback

- **Application:** promote the previous Vercel deployment (or `git revert`
  the Phase 4 commits). Phases 1–3 logging (manual, AI text, photo, barcode,
  voice) remain independent of Phase 4 history/favorites/trends/gamification.
- **Database:** run `supabase/migrations/0004_phase4_down.sql` to drop
  `public.favorite_meals`, `public.weight_checkins`, and the Phase 4
  `settings` columns (`tdee_profile`, `tdee_goal_selection`,
  `auto_recalc_tdee`); existing `entries`, `entry_groups`, `target_snapshots`,
  `sessions`, `pantry_items`, and `settings` data remain intact.

### Phase 3 — Photo, barcode, and voice capture (completed and verified 2026-12-18, commit `bb73aaf`)

Verified `PASS` at commit `bb73aaf` (2026-12-18; verification report:
`.pipeline/verify-bb73aaf.md`). Verified acceptance criteria: AC-2, AC-3,
AC-5, AC-8, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-22, AC-23,
AC-24, AC-33, AC-34. Implemented P3-T1 to P3-T9 (`src/lib/ai/config.ts`,
`client.ts`, `vision-prompts.ts`, `vision-schema.ts`, `transcribe.ts`,
`src/lib/media/image-compress.ts`, `src/lib/barcode/lookup.ts`, `decoder.ts`,
`src/lib/store.ts` Pantry helpers, `savePantryItemAction`, `/api/ai/photo`,
`/api/barcode/lookup`, `/api/ai/transcribe`, `0003_phase3_up/down.sql`,
Dashboard Photo/Barcode/Voice panels + Preview & Confirm extensions, golden
manifest + opt-in `npm run eval:golden:phase3`, README Phase 3 docs).
Verified evidence at `bb73aaf`: `npm run gate` PASS (`npm run lint` 0 errors,
`npm run typecheck` 0 errors, `npm test` 90/90 passed including all Phase 3
acceptance and verify-fix tests, `npm run build` clean), `npm run test:e2e`
31/31 PASS (Phase 1: 9, Phase 2: 11, Phase 3: 11), `.next/static/` secrets
grep clean and `src/` static audit clean (zero `SpeechRecognition`/
`webkitSpeechRecognition`, zero native `BarcodeDetector`, zero `NEXT_PUBLIC_`
or API-key references in client code), `npm run eval:golden:phase3` opt-in
guard exits 1 without calling providers when photos/keys are absent, and
production `next start` + 412x915 Playwright probe PASS (`P3-MV-1`: `/` 307
and `/api/ai/photo`, `/api/barcode/lookup`, `/api/ai/transcribe` 401
unauthenticated and 401 after logout revocation; production login sets
`Max-Age=15552000; Secure; HttpOnly; SameSite=lax` and rejects dev fallback;
all bottom thumb-zone controls visible with `scrollWidth === innerWidth === 412`
across home, photo-label, photo-meal, and barcode panels). **Deferred
residuals — never recorded as passed:** P3-MV-2 live `eval:golden:phase3`
grading (no user photos/live keys at `/implement`/`/verify` time), P3-MV-3
live `0003_phase3_up/down.sql` execution + `supabase db lint`/`db reset` (no
Postgres provisioned; automated file-content test only), and P3-MV-4 physical
Samsung Galaxy S26 Plus Firefox/Chrome/Brave camera-barcode/voice checks
deferred to Phase 5.

- [x] **P3-T1 Vision estimation client extension, prompts, and label/meal
  schema** (AC-3, AC-5, AC-11, AC-14, AC-15, AC-16, AC-23, AC-34; U3, U5;
  verified commit `bb73aaf`):
  `visionTimeoutMs: 20000` + 20s fallback retry, shared 20/min/session soft
  rate limit, multimodal `callAiStructured`, label/meal prompts with Australia,
  `kJ / 4.184`, My Food Defaults/extraRules, U5 payload validation, per-100g
  scaling with null/flagged unreadable fields and pantryCandidate, and
  1..20 metric meal item validation.
- [x] **P3-T2 Authenticated photo estimation API route and client-side image
  compression** (AC-2, AC-3, AC-5, AC-11, AC-14, AC-15, AC-16, AC-23, AC-34;
  U5; verified commit `bb73aaf`): `/api/ai/photo` `maxDuration = 60`
  session-first 401/400/429/502 with zero persistence; browser image resize to
  <=1600px / <=1 MB each / <=3.5 MB total with decode fallback; route-contract
  e2e coverage.
- [x] **P3-T3 Favorites/Pantry persistence schema, migration, and save action**
  (AC-2, AC-11, AC-12, AC-22, AC-23; verified commit `bb73aaf`):
  `0003_phase3_up/down.sql` for `public.pantry_items` with checks + barcode
  index, `savePantryItem`/`listPantryItems`/`findPantryItemByBarcode`
  upsert/validation, and session-guarded `savePantryItemAction`; live SQL
  execution deferred to P3-MV-3.
- [x] **P3-T4 Barcode lookup pipeline and API route** (AC-2, AC-3, AC-12,
  AC-15, AC-23, AC-33, AC-34; U5; verified commit `bb73aaf`):
  `normalizeBarcode`, OFF first (6s signal, kJ/4.184), Tavily fallback (6s
  signal, shared rate limit, server-only key), double-miss
  `suggestLabelPhoto: true` with no invented numbers, per-100g scaling helper,
  and `/api/barcode/lookup` session-first 401/400/429/502.
- [x] **P3-T5 Voice transcription pipeline and API route** (AC-2, AC-3, AC-5,
  AC-13, AC-34; U5, Q-017; verified commit `bb73aaf`):
  `resolveTranscriptionConfig` default `xiaomi/mimo-v2.6-flash` +
  `TRANSCRIPTION_MODEL` override, audio MIME/3.5 MB/60s validation, one
  automatic retry at 20s per attempt, shared rate limit, typed
  `TRANSCRIPTION_FAILED` with no key leak, and `/api/ai/transcribe`
  session-first 401/400/429/502.
- [x] **P3-T6 Photo capture UI, multi-photo + note composer, and Preview &
  Confirm unreadable-field + Pantry integration** (AC-8, AC-11, AC-14,
  AC-15, AC-16, AC-17, AC-22, AC-23, AC-24, AC-34; U5; verified commit
  `bb73aaf`): enabled Photo panel with Nutrition label/Meal photo(s),
  thumbnails/remove, grams/note, Preview & Confirm flagged-field warnings +
  manual fill blocking + Retake photo, Save to Favorites/Pantry, and failure
  Retry/Enter manually preserving inputs; e2e label/meal/unreadable/failure
  flows PASS.
- [x] **P3-T7 Cross-browser WASM barcode scanner UI and grams-to-Preview flow**
  (AC-8, AC-11, AC-12, AC-14, AC-15, AC-22, AC-23, AC-24, AC-33, AC-34; U4;
  verified commit `bb73aaf`): `barcode-detector` ponyfill dependency +
  `decoder.ts` with zero native `BarcodeDetector`, enabled Barcode panel with
  live camera scan, manual entry, image upload decode, OFF/Tavily result
  summary + grams + Preview & Confirm + Pantry, backdated save, and double-miss
  one-tap Photograph nutrition label; physical-device camera benchmarking
  deferred to P3-MV-4.
- [x] **P3-T8 In-app voice recording UI and editable transcript flow** (AC-8,
  AC-13, AC-14, AC-34; U5, Q-017; verified commit `bb73aaf`): enabled Voice
  button with `MediaRecorder`, 60s auto-stop/elapsed timer/3.5 MB guard, zero
  `SpeechRecognition` references, `/api/ai/transcribe` transcript into editable
  Meal description, and failure retention with Retry transcription + manual
  typing; e2e voice success/failure flows PASS.
- [x] **P3-T9 Phase 3 golden-set harness, secrets/dependency audit, and run
  documentation** (AC-3, AC-5, AC-11, AC-12, AC-13, AC-15, AC-23, AC-34; U1/
  U3/U4/U5; verified commit `bb73aaf`):
  `tests/fixtures/phase3-golden-manifest.json` with label/meal U3 tolerances,
  `scripts/eval-phase3-golden.mjs` wired to `npm run eval:golden:phase3` with
  no secrets (opt-in instructions when photos/keys absent), README Phase 3/DB/
  rollback docs, full gate + e2e + `.next/static/` secrets grep clean; live
  golden grading deferred to P3-MV-2.

### Phase 2 — AI text logging, search, and correction (implemented 2026-12-15, pending `/verify`)

Implemented P2-T1 to P2-T8 (`src/lib/ai/*`, `src/lib/search/*`,
`/api/ai/estimate` + `/api/ai/correct`, Settings AI switcher, thumb-zone
composer + Preview & Confirm, correction UI, golden fixture +
`npm run eval:golden`). Evidence at implementation (`b5cd43b`): `npm run gate` PASS
(lint + typecheck + 52/52 unit tests including the Phase 2 acceptance
suite + production build), `npm run test:e2e` 19/19 PASS (Phase 1: 8,
Phase 2: 11); after the `686cbe8` verify-fix batch: `npm run gate` PASS
(55/55 unit tests) and `npm run test:e2e` 20/20 PASS (Phase 1: 9, Phase 2:
11), `.next/static/` secrets grep clean, and MV-1/MV-2/MV-3 PASS
at 412x915 mobile emulation (thumb-zone controls sit in the fixed bottom
bar with no horizontal scroll; Settings switcher + My Food Defaults
visible; grouped-card correction updates in place with recomputed
subtotal). **Deferred residuals — never recorded as passed:** MV-4 live
`npm run eval:golden` grading and MV-6 live success-path/latency (U1:
no user API keys/device at `/implement` time; the evaluator exits 1
listing the missing keys and calls nothing), MV-5 live
`0002_phase2_up/down.sql` execution and `supabase db lint`/`db reset`
(no Postgres provisioned; automated file-content test only), and
physical S26 Plus device checks for MV-1/MV-2/MV-3 (emulation only;
on-device pass deferred to Phase 5).

- [x] **P2-T1 Unified OpenAI-compatible AI client and provider
  configuration** (AC-3, AC-5, AC-34): server-only config/client with
  Settings-over-env precedence, structured output, exactly-one fallback
  retry, 100s timeouts, 20/min/session soft rate limit; live provider
  check deferred to MV-4.
- [x] **P2-T2 Web search and selective scraping pipeline (Tavily +
  Firecrawl)** (AC-3, AC-23, AC-33, AC-34): deterministic classifier,
  Tavily max-5/6s, selective Firecrawl max-1/8s truncated to 4000 chars,
  clean AI-only fallthrough on empty/error; live search deferred to MV-4.
- [x] **P2-T3 Prompt builder, explicit-value enforcer, and response
  normalizer** (AC-9, AC-15, AC-16, AC-20, AC-23, AC-33, AC-34): estimate/
  correction prompts with My Food Defaults + kJ/4.184 rule, exact
  explicit-value locking, strict 1..20-item validation, idempotent
  no-web-result clause.
- [x] **P2-T4 Authenticated AI estimation/correction API routes and
  confirm actions** (AC-2, AC-3, AC-9, AC-14–AC-17, AC-20, AC-23, AC-24,
  AC-33, AC-34): both routes `maxDuration = 220`, session-first 401/400/
  404/429/502 typed errors, never persist; `confirmAiEntries` /
  `confirmEntryCorrection` are the only saving paths; **deferred
  residual:** MV-6 live success-path + latency (U1).
- [x] **P2-T5 Settings provider/model switcher and Phase 2 schema
  migration** (AC-2, AC-3, AC-5, AC-16): `aiSettings` store shape +
  `0002_phase2_up/down.sql` + `saveAiSettings` + non-secret
  `aiConfigSummary` in `DayView` + Settings switcher; **deferred
  residual:** MV-5 live SQL execution (U1); MV-2 emulation PASS,
  physical-device check deferred to Phase 5.
- [x] **P2-T6 Bottom thumb-zone text bar, Force web search toggle, and
  Preview & Confirm UI** (AC-8, AC-9, AC-14, AC-15, AC-17, AC-23, AC-24,
  AC-33, AC-34): Meal description + Force web search + Estimate in the
  fixed thumb-zone bar, editable/removable preview with subtotal,
  search badge and fallback notice, AC-34 Retry/Enter-manually banner;
  MV-1 emulation PASS, physical-device check deferred to Phase 5.
- [x] **P2-T7 Natural-language entry correction UI** (AC-14, AC-15,
  AC-20, AC-34): Correct with AI per row, correction preview with kcal
  delta, Cancel preserves / Confirm updates in place, failure preserves
  prompt with Retry; MV-3 emulation PASS (standalone automated +
  grouped-card emulation), physical-device check deferred to Phase 5.
- [x] **P2-T8 Phase 2 golden-set harness, live-provider validation, and
  runbook** (AC-3, AC-5, AC-9, AC-15, AC-16, AC-20, AC-33, AC-34):
  9-case golden fixture with U3 tolerance profiles, opt-in
  `scripts/eval-phase2-golden.mjs` wired to `npm run eval:golden`,
  README Phase 2 usage + secrets-audit command; **deferred residual:**
  MV-4 live golden grading (U1 keys unavailable at `/implement`).

### Phase 1 — Foundation and manual loop (declared complete 2026-12-15)

Declared complete 2026-12-15 by user direction (commit `a1ce58b`; see
`ROADMAP.md` Phase 1 waiver note). Phase 1 acceptance tests were encoded
red-by-design in `tests/` (`logic.test.mjs`, `stack.test.mjs`,
`tdee.test.mjs`) and turned green with `/fix` regression tests in
`tests/verify-fixes.test.mjs` and `e2e/phase1.spec.ts`. Final Phase 1
evidence at `861ec10`/`a1ce58b`: `npm run gate` PASS (lint + typecheck +
23/23 unit tests + `next build`), `npm run test:e2e` 8/8 PASS, production
curl smoke PASS (307 `/login`, 401 wrong passcode, `Secure; HttpOnly;
SameSite=lax; Max-Age=15552000` cookie renewed on use, manifest `display:
standalone` + icons 200).

- [x] **T1 Repository and stack scaffold** (AC-35, AC-3, AC-4): scaffold +
  `.env.example` names-only committed; GitHub remote creation pending U1.
- [x] **T2 Test harness and CI gate** (AC-35): `node --test` suite +
  Playwright e2e + `.github/workflows/gate.yml`; remote CI execution
  pending U1.
- [x] **T3 Supabase schema and migrations** (AC-2, AC-23, AC-24, AC-25,
  AC-35): `supabase/migrations/0001_phase1_up.sql` + down file written;
  **deferred residual:** `supabase db lint`/`db reset` unexecuted until
  Postgres/Supabase provisioning (U1 / Phase 5); in-memory dev store used
  meanwhile.
- [x] **T4 Passcode authentication and session guard** (AC-2, AC-3): salted
  hash verify, 180-day hashed server sessions, cookie flags + renewal on
  use verified via unit/e2e/curl; physical-device restart persistence
  deferred to Phase 5 (U6).
- [x] **T5 PWA shell and theme** (AC-1 shell, AC-31): manifest, 192/512
  icons, system/light/AMOLED-dark theme applied on load; **deferred
  residual:** Chrome desktop install prompt and S26 Plus on-device
  install/full-screen checks deferred to Phase 5 (U6).
- [x] **T6 Home hero, day view, and date navigation** (AC-6, AC-7, AC-17,
  AC-23, AC-24, AC-25): hero, limit-vs-surplus colours, grouped cards,
  date nav, frozen target snapshots + backfill; **deferred residual:**
  physical-device midnight-rollover clock check deferred to Phase 5.
- [x] **T7 Manual entry, input-bar shell, edit/scale/delete** (AC-8 shell,
  AC-10, AC-17, AC-18, AC-19, AC-21, AC-23, AC-24): manual single &
  multi-item entry, inline edit, grams-first + multiplier scaling, soft
  delete + Undo verified via unit + Playwright e2e.
- [x] **T8 TDEE calculator and goal setting** (AC-7, AC-25, AC-28, AC-29,
  AC-30): Mifflin-St Jeor + Katch-McArdle, 5 levels, tabs/splits, BMI,
  ideal weights, Berkhan exact parity verified live against
  `tdeecalculator.net`; **deferred residual:** two-profile (one per BMR
  branch) side-by-side manual sign-off deferred to Phase 5 evidence pass.
- [x] **T9 Settings and My Food Defaults** (AC-2, AC-16 storage/UI, AC-30,
  AC-31): defaults, theme, passcode change implemented; **deferred
  residual:** Playwright reload persistence check covered in Phase 2
  `P2-T5`; on-device reload check deferred to Phase 5.
- [x] **T10 Deployment skeleton and run documentation** (AC-3, AC-4,
  AC-35): `README.md`, `vercel.json`, secrets grep audit clean; **deferred
  residual:** Vercel preview deployment smoke test waived for Phase 1 and
  deferred to U1 provisioning / Phase 5.
- [x] **T11 Phase 1 acceptance evidence**: full gate + e2e + curl smoke
  recorded on committed tree; all deferred residual checks tracked above.

### Phase 6 verification evidence (2026-12-24, Factory Lead)

Independent Verifier graded HEAD `338d5f5` read-only: **PASS** (0 blocking,
0 material-gap; 4 non-blocking advisory findings) — report
`.pipeline/verify-338d5f5.md`. Independently proved `npm run gate` (130/130
unit), `npm run test:e2e` (49/49 across phase1–phase6), `npm run
audit:secrets`, `npm run test:perf`, and a clean secrets grep of
`.next/static/`. P6-AC-1..P6-AC-7 PASS; P6-T1–P6-T4 marked complete from that
verified evidence. Manual physical-device/live-cloud checks remain
user-executed and are not recorded as passed.

### Phase 10 verification evidence (2026-12-24, Factory Lead)

Independent Verifier graded HEAD `7138da6` read-only: **PASS** (0 blocking,
0 material-gap; 3 non-blocking advisory notes) — report
`.pipeline/verify-7138da6.md`. Independently proved `npm run gate` (156/156
unit/structural tests including 8 Phase 10 tests; production build OK),
`npm run test:e2e` (74/74 across phase1–phase10, including 5/5 phase10),
`npm run audit:secrets`, `npm run test:perf`, and a clean secrets grep of
`.next/static/`. Independently measured `/` initial decoded client JS at
486,929 bytes = 475.52 KB (≤476 KB; 100.48 KB below the 576 KB baseline) with
no barcode-detector/zxing/BarcodeDetector signature in any first-load chunk
and one lazy decoder chunk. Acceptance tests unchanged by implementation.
P10-AC-1..P10-AC-5 PASS; P10-T1–P10-T4 marked complete from that verified
evidence. Advisories (BarcodeScannerPanel itself stays inline in Dashboard;
deferred user-executed manual checks) are non-blocking. Deferred checks
(`P10-MV-1`..`P10-MV-4` and live/cloud/device checks) remain user-executed
and are not recorded as passed.

### Speed and UX Feedback Program (Phases 6–10) — verified summary

All five phases are verified PASS on shared branch `factory/perf-ux-polish`
(never pushed, no PR, no merge, no deploy): Phase 6 `338d5f5` (P6-AC-1..7),
Phase 7 `0ba7b74` (P7-AC-1..8), Phase 8 `8964f8f` (P8-AC-1..5), Phase 9
`f91ecce` (P9-AC-1..6), Phase 10 `7138da6` (P10-AC-1..5). Each phase report is
`.pipeline/verify-<short-sha>.md`. Final HEAD after this docs commit carries
all Phase 6–10 changes plus plan/completion docs; push, PR, merge and deploy
await explicit Board approval and a separate assessment-only PR readiness
pass. Live/cloud and physical S26 Plus checks remain user-executed.
