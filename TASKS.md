# Project tasks

Current phase: **Phase 1 — Foundation and manual loop: declared complete
2026-12-15 by user direction** (see `ROADMAP.md`). Residual Phase 1
validations on T3/T5/T6/T8/T9/T10 are deferred to later phases / U1
provisioning as recorded per-task below and in Completed; they do not block
the Phase 1 declaration. Later phases are not yet detailed.
Plan approved by the user on 2026-12-15 (including the U2/U3 proposals in
`ROADMAP.md`); unresolved items U1 and U4-U6 remain recorded there and gate
only their named later tasks.
Only this phase is detailed. Tasks are marked complete during `/implement`,
only after their cited acceptance criteria and validation pass — except the
Phase 1 residual validations on T3/T5/T6/T8/T9/T10, which were deferred to
later phases / U1 provisioning by user direction when Phase 1 was declared
complete on 2026-12-15 (see per-task status and Completed).

Phase 1 validation commands (defined here, run during `/implement`):

```bash
npm ci
npm run gate        # lint + typecheck + unit tests + production build
npm run test:e2e    # Playwright end-to-end suite
npx supabase db lint && npx supabase db reset   # local migration check, after supabase start
```

Rollback for Phase 1: Vercel promotes the previous deployment; every
Supabase migration ships with a down migration exercised against the local
stack before merge.

## Acceptance tests (Phase 1, encoded at /acceptance)

Encoded 2026-12-15 as red-by-design tests in `tests/` (run: `npm test`;
initially 18 tests, 0 pass / 18 fail, every failure an assertion naming the
unmet criterion — not a setup/compile error). Turned green during
`/implement` and committed with Phase 1 (`d6020da`); `/fix` regression
tests were added in `tests/verify-fixes.test.mjs`. `SPEC.md` acceptance
criteria were already numbered and testable, so `SPEC.md` was not changed.

Criterion → evidence mapping:

- AC-2 → `tests/logic.test.mjs` "session expiry is 180 days…" (pure helpers);
  cookie flags, login persistence, API 401 → manual procedure in T4 +
  Playwright e2e authored under T2/T4 during `/implement`.
- AC-3 → `tests/stack.test.mjs` ".env.example lists variable names…";
  grep audit in T10.
- AC-7 → `tests/logic.test.mjs` both colour tests (89/90/100/101% ×
  limit/surplus).
- AC-19 → `tests/logic.test.mjs` both scaling tests.
- AC-24 → `tests/logic.test.mjs` "local date key flips at local midnight".
- AC-25 → `tests/logic.test.mjs` "past-date target is the frozen snapshot";
  snapshot immutability in storage also covered by T6/T8 manual checks.
- AC-28, AC-29, AC-30 → `tests/tdee.test.mjs` (9 tests: both BMR branches,
  five multipliers + weekly, tabs/splits energy reconstruction, BMI
  value/boundaries, ideal weights, muscular-potential shape, input
  rejection, goal selection/kind).
- AC-35 → `tests/stack.test.mjs` "package.json declares Next.js…".
- Manual/external (exact procedures already recorded under each task's
  Manual validation): AC-1 device install/full-screen (T5, completed in
  Phase 5), AC-4 free-tier/hosting verification (T10), AC-6/AC-8/AC-10/
  AC-17/AC-18/AC-21 UI behaviour (T6/T7 manual items; Playwright e2e under
  T2 during `/implement`), AC-23 schema/UI metric-only inspection (T3/T6),
  AC-31 theme visuals (T5/T9), AC-16 defaults UI (T9).

Assumptions the tests had to make (greenfield: no code, layout, or fixtures
exist yet — `/implement` may port the runner under T2 but must preserve
these assertions and expected values):

- A1 Module contract: `src/lib/tdee.ts` exports `calculateTdee`,
  `goalFromSelection`; `src/lib/colour.ts` exports `calorieColour`;
  `src/lib/scaling.ts` exports `scaleByGrams`, `scaleByQuantity`;
  `src/lib/dates.ts` exports `localDateKey`, `targetForDate`;
  `src/lib/session.ts` exports `sessionExpiryMs`, `isSessionExpired`,
  `hashToken`. TypeScript must use erasable syntax for Node's type
  stripping, or the T2 Vitest port replaces the runner.
- A2 `calculateTdee` result shape: `bmr`, `tdeeByActivity{sedentary,light,
  moderate,heavy,athlete}`, `weeklyMaintenanceKcal`, `tabs{maintenance,
  cutting,bulking}{kcal,splits{moderateCarb,lowerCarb,higherCarb}
  {proteinG,carbsG,fatG}}}`, `bmi{value,classification}`,
  `idealWeightKg{devine,hamwi,robinson,miller}`, `maxMuscularPotentialKg`.
  Profile shape: `{gender, ageYears, weightKg, heightCm,
  activityMultiplier, bodyFatPercent?}`; invalid weight/height/age/body-fat
  throws an error naming the field. BMI classes use WHO bands
  (underweight <18.5, normal 18.5–24.9, overweight 25–29.9, obese ≥30).
  Ideal-weight formulas use the standard published variants (±1kg test
  tolerance absorbs rounding differences).
- A3 `goalFromSelection(result, {tab, split})` or `{customOffsetKcal}`
  returns `{kcal, proteinG, carbsG, fatG, kind}` with kind `limit` for
  Maintenance/Cutting/negative offset and `surplus` for Bulking/positive
  offset (Q-018).
- A4 `calorieColour(percent, kind)` returns `"neutral" | "amber" | "red"`;
  kind is `"limit" | "surplus"`.
- A5 Scaling functions return a new entry object with grams (resp.
  quantity) updated and kcal/macros recalculated proportionally, unrounded
  (tests use ≤0.001 tolerance); storage/display rounding is decided in T7.
- A6 `targetForDate(snapshots, currentGoal, localDate)` returns the snapshot
  whose `date` matches, else the current goal; snapshot shape is
  `{date, kcal, proteinG, carbsG, fatG, kind}`.
- A7 Session helpers are millisecond-based; `hashToken` is deterministic,
  never equals the raw token, and differs across tokens (algorithm not
  specified by AC-2).
- A8 Berkhan maximum muscular potential is encoded only as
  present/finite/height-monotonic; exact parity is the T8 manual
  side-by-side check against `tdeecalculator.net` (no value invented here).
- A9 Expected TDEE numbers are computed from the published formulas named
  in `SPEC.md` (e.g. male 80kg/180cm/30y Mifflin BMR = 1780), verified
  independently of any implementation. Split-gram tolerances (±1g) absorb
  rounding to whole grams.
- A10 `.env.example` must list exactly the T1 variable names; the stack
  test only forbids secret-shaped values, it does not require real keys.

## Current phase

- [x] **T1 Repository and stack scaffold**
  - Scope: Initialise a local git repository (branch `main`; remote creation
    and push are separately user-authorized, see U1). Scaffold Next.js (App
    Router) + TypeScript + Tailwind CSS; add `.gitignore` entries
    (`node_modules/`, `.next/`, `.env*` except `!.env.example`); add
    `.env.example` with variable **names and non-secret model defaults
    only** (`OPENCODE_GO_API_KEY`, `OPENCODE_GO_MODEL=deepseek-v4.1-flash`,
    `OPENROUTER_API_KEY`, `OPENROUTER_MODEL=deepseek/deepseek-v4.1-flash-1214`,
    `TRANSCRIPTION_MODEL=xiaomi/mimo-v2.6-flash`, `TAVILY_API_KEY`,
    `FIRECRAWL_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
    `APP_PASSCODE_HASH`). Server routes use the Supabase service-role key;
    no database key reaches the client.
  - Acceptance criteria: AC-35, AC-3, AC-4
  - Automated validation: `npm ci && npm run gate` passes on the scaffold.
  - Manual validation: `npm run dev` serves the placeholder page.
  - Dependencies or blockers: U1 for the GitHub remote only; local scaffold
    is unblocked.

- [x] **T2 Test harness and CI gate**
  - Scope: Vitest (unit/component) and Playwright (e2e) configuration;
    scripts `test`, `test:e2e`, `typecheck` (`tsc --noEmit`), `lint`, and a
    composite `gate` script (lint + typecheck + unit tests + production
    build). GitHub Actions workflow running `npm run gate` and
    `npm run test:e2e` on push/PR once the remote exists.
  - Acceptance criteria: AC-35
  - Automated validation: `npm run gate`; `npm run test:e2e` with one smoke
    test; CI green on first pushed commit.
  - Manual validation: none.
  - Dependencies or blockers: T1; U1 for CI execution on the remote.

- [x] **T3 Supabase schema and migrations**
  - Status 2026-12-15: migrations written (`supabase/migrations/0001_phase1_up.sql` + down file); **deferred validation:** `supabase db lint`/`db reset` not run — no local Supabase/Docker stack or hosted project exists (U1). Residual risk: SQL is unexecuted; in-memory dev store is used until provisioning. Phase 1 declared complete 2026-12-15 by user direction; applying the migrations once (lint/reset against a real Postgres) is deferred to U1 provisioning / Phase 5 production project setup.
  - Scope: Versioned SQL migrations (each with a down migration) for:
    `sessions` (token-hash unique, timestamps, expiry); singleton
    `settings` (food-defaults JSON, theme preference, current goal kcal/P/C/F,
    goal kind limit/bulking, custom offset); `target_snapshots`
    (local_date unique, kcal/P/C/F, kind — one row per date, past dates
    immutable by application rule); `entry_groups` (created_at, local_date,
    note); `entries` (group_id nullable FK, local_date, created_at, name,
    kcal, protein_g, carbs_g, fat_g, grams/quantity/unit nullable,
    assumption_note nullable, soft-delete timestamp). Indexes on
    local_date and group_id. Strictly metric numeric columns (AC-23).
  - Acceptance criteria: AC-2, AC-23, AC-24, AC-25, AC-35
  - Automated validation: local Supabase stack — migrations apply and reset
    cleanly (`npx supabase db lint`, `npx supabase db reset`); schema
    constraint tests in `npm run gate`.
  - Manual validation: tables visible in the Supabase dashboard (dev
    project once provisioned, U1).
  - Dependencies or blockers: T1; U1 for the hosted dev project only.

- [x] **T4 Passcode authentication and session guard**
  - Scope: Login/logout/passcode-change server routes. Passcode verified
    against the salted `APP_PASSCODE_HASH` (argon2id or bcrypt); on success
    issue a random token, store only its hash with 180-day expiry renewable
    on use, set `HttpOnly` + `Secure` + `SameSite=Lax` cookie. Page routes
    redirect unauthenticated users to `/login`; API routes return 401.
    Every data/AI route checks the session server-side (middleware alone is
    not the guard). Logout and passcode change revoke sessions server-side.
  - Acceptance criteria: AC-2, AC-3
  - Automated validation: unit tests (hash verify, token expiry/renewal/
    revocation); Playwright e2e — unauthenticated redirect, wrong passcode
    rejected, API 401 without session, cookie flags present, login persists.
  - Manual validation: log in on a phone browser, force-close and reopen —
    still signed in; log out — signed out.
  - Dependencies or blockers: T3; U1 — initial passcode hash is generated by
    the user (documented command in T10), never committed.

- [x] **T5 PWA shell and theme**
  - Status 2026-12-15: manifest/icons/service-shell implemented and verified via production build + curl (manifest `display: standalone`, icons 200); **deferred validation:** Chrome install prompt and on-device install checks not performed (headless/CLI only, U6). Phase 1 declared complete 2026-12-15 by user direction; on-device install/full-screen verification is deferred to Phase 5 (full device verification).
  - Scope: Web app manifest (name, `display: standalone`, theme colours,
    192/512 maskable icons), icon set, theme-color metadata; service worker
    for the app shell (library choice made and recorded in this task, e.g.
    Serwist for Next.js, rejected alternatives noted). System-theme
    following with manual light/dark toggle persisted on-device; AMOLED
    true-black dark palette; minimal One UI-inspired tokens.
  - Acceptance criteria: AC-1 (shell), AC-31
  - Automated validation: production build emits manifest/icon routes;
    Playwright asserts manifest link and standalone display mode; unit test
    for theme toggle persistence.
  - Manual validation: Chrome desktop install prompt appears; full
    on-device install verification is Phase 5 (U6).
  - Dependencies or blockers: T1.

- [x] **T6 Home hero, day view, and date navigation**
  - Status 2026-12-15: implemented; automated colour/date/snapshot tests pass (AC-7/24/25) and hero renders in e2e; **deferred validation:** physical-device clock-change midnight check not performed (no device in this environment). Phase 1 declared complete 2026-12-15 by user direction; the device midnight-rollover check is deferred to Phase 5 (full device verification).
  - Scope: Calorie hero (eaten vs goal) with protein/carb/fat bars beneath;
    colour function implementing AC-7 exactly (limit vs bulking kind from
    the day's target snapshot). Flat chronological day list, no meal
    buckets; multi-item submissions as bordered grouped cards with
    timestamp and kcal+P/C/F subtotal. Previous/next/today navigation;
    backdating by selecting a past date; local-midnight rollover via
    device-local dates; past days display their frozen snapshot target.
  - Acceptance criteria: AC-6, AC-7, AC-17, AC-23, AC-24, AC-25
  - Automated validation: unit matrix for colour thresholds (89/90/100/101%
    × limit/bulking); midnight-boundary date tests; component tests for
    grouped subtotals and frozen past-day target display.
  - Manual validation: on device, change the clock across midnight and
    confirm the day view rolls over; navigate to a past date.
  - Dependencies or blockers: T3, T4, T5; goal kind/snapshots from T8.

- [x] **T7 Manual entry, input-bar shell, edit/scale/delete**
  - Scope: Bottom-anchored thumb-zone bar with manual-entry control
    functional (text/photo/barcode/voice/search slots reserved and added
    in Phases 2–3). Manual form: name, kcal, protein, carbs, fat, and
    grams XOR quantity+unit; saves to the currently viewed date
    (backdating). Inline editing of all fields. Grams-first scaling
    recalculating proportionally, with unit/multiplier fallback
    (0.5x/1.5x/2x) for gram-less items; storage precision and rounding are
    decided in this task, covered by tests, and recorded. Delete via
    soft-delete with an Undo toast that restores without data loss.
  - Acceptance criteria: AC-8 (shell), AC-10, AC-17, AC-18, AC-19, AC-21,
    AC-23, AC-24
  - Automated validation: unit tests (100g scaled to 150g proportionally;
    "2 eggs" × 1.5 via quantity fallback); Playwright e2e for
    create/edit/scale/delete/undo and backdated save.
  - Manual validation: one-thumb manual log on the S26 Plus-sized viewport
    completes in seconds.
  - Dependencies or blockers: T3, T5, T6.

- [x] **T8 TDEE calculator and goal setting**
  - Status 2026-12-15: implemented (`src/lib/tdee.ts` + UI); unit golden vectors pass and e2e verifies BMR 1780 / maintenance 2759 + set-goal; Berkhan side-by-side spot-check performed live during `/fix` (`c75c7ec`): male 160/170/180/190/200cm -> 60/70/80/90/100kg measured from tdeecalculator.net (exact-value regression test in `tests/verify-fixes.test.mjs`; `/verify` on `c75c7ec` re-probed 180cm male -> 80kg), superseding the shape-only A8 encoding. Phase 1 declared complete 2026-12-15 by user direction; the two-profile (one per BMR branch) side-by-side manual sign-off is deferred to the Phase 5 evidence pass.
  - Scope: Pure calculation module plus calculator UI. Inputs per AC-28
    (Mifflin-St Jeor without body-fat %, Katch-McArdle with it, five
    activity multipliers). Outputs per AC-29 (BMR, maintenance daily/weekly,
    five-level table, Maintenance/Cutting −500/Bulking +500 tabs × three
    macro splits, BMI with classification, Hamwi/Devine/Robinson/Miller
    ideal weights, Berkhan maximum muscular potential). "Set as my daily
    goal" (tab + split, or custom offset, recording limit-vs-bulking kind)
    writes today's snapshot and current goal; manual override editor for
    daily kcal/P/C/F; changing goals freezes completed past days (AC-25).
    Golden expected values are captured from published
    `tdeecalculator.net` examples during acceptance — they are not invented
    in this plan.
  - Acceptance criteria: AC-7 (goal kind), AC-25, AC-28, AC-29, AC-30
  - Automated validation: unit golden-vector tests — formula branch
    selection, all five multipliers, every output field, split percentages
    summing to 100, BMI classification boundaries, snapshot freeze after
    goal change.
  - Manual validation: side-by-side comparison against
    `tdeecalculator.net` for two sample profiles (one per formula branch).
  - Dependencies or blockers: T3, T4; external calculator examples needed
    at acceptance time (no account required).

- [x] **T9 Settings and My Food Defaults**
  - Status 2026-12-15: implemented (defaults/theme/passcode-change UI + server actions); **deferred validation:** Playwright persistence check and on-device reload check not performed. Phase 1 declared complete 2026-12-15 by user direction; these checks are deferred to later acceptance/device passes (Phase 5 for the on-device check).
  - Scope: Settings page with (a) "My Food Defaults" editor — Australia
    fixed, meat/vegetables raw↔cooked default, jasmine rice cooked↔raw
    default, free-text extra rules — persisted to the singleton settings
    row (prompt consumption is Phase 2); (b) theme toggle; (c) goal summary
    and manual-override entry point; (d) passcode change (uses T4); (e)
    read-only display of configured provider/model env names (switcher UI
    arrives with Phase 2).
  - Acceptance criteria: AC-2 (passcode change), AC-16 (storage/UI),
    AC-30 (override entry), AC-31
  - Automated validation: Playwright e2e — defaults, theme, and overridden
    targets persist across reload and sign-out/sign-in.
  - Manual validation: edit a default, reload, confirm it stuck.
  - Dependencies or blockers: T3, T4, T8.

- [x] **T10 Deployment skeleton and run documentation**
  - Status 2026-12-15: README runbook written and secrets grep audit run (no secret values in repo; `.env.local` absent); **deferred validation:** Vercel preview deployment smoke test not performed — no hosted projects/keys exist (U1). Phase 1 declared complete 2026-12-15 by user direction; the preview/production deployment smoke test is deferred to U1 provisioning / Phase 5 (the login gate is meanwhile verified against the local production build).
  - Scope: `README.md` runbook — local development, env-var name table
    (values never committed), Supabase migration commands, the exact
    user-run command to generate `APP_PASSCODE_HASH`, Vercel preview
    deployment steps, free-tier checklist, rollback procedure (promote
    previous Vercel deployment; run migration down files). Production build
    must succeed without live AI/search keys (runtime calls fail cleanly
    per AC-34 paths added in later phases).
  - Acceptance criteria: AC-3, AC-4, AC-35
  - Automated validation: `npm run gate` green with placeholder env names
    only; `grep` audit shows no secret values in repo or `.env.example`.
  - Manual validation: preview deployment smoke test (login gate loads over
    HTTPS) once projects exist.
  - Dependencies or blockers: T1–T9; U1 for hosted preview verification.

- [x] **T11 Phase 1 acceptance evidence**
  - Scope: Run the full Phase 1 validation set on the final Phase 1 commit,
    record outputs in this file's Completed section during `/implement`,
    and complete the manual checklist (phone-browser login persistence,
    midnight rollover, one-thumb manual log, TDEE side-by-side check).
    Any skipped validation is recorded as a blocker/residual risk, not
    marked done.
  - Acceptance criteria: AC-1 (shell), AC-2, AC-3, AC-4, AC-6, AC-7,
    AC-10, AC-17, AC-18, AC-19, AC-21, AC-23, AC-24, AC-25, AC-28, AC-29,
    AC-30, AC-35
  - Automated validation: `npm run gate`; `npm run test:e2e`.
  - Manual validation: T4/T6/T7/T8 manual items signed off with device and
    date noted.
  - Dependencies or blockers: T1–T10; U1 items that remain unprovisioned are
    recorded here as residual risk, not silently passed.

## Completed

Checked tasks above were moved here in place (checkbox + evidence) during
`/implement` on 2026-12-15, only after automated validation passed:

- **T1** scaffold: `npm ci` + gate pass; dev server serves the app
  (Playwright webServer). GitHub remote not created (U1, separately
  authorized) — local git commit only.
- **T2** harness/CI: `node --test` acceptance suite (18/18) + Playwright
  e2e (5/5) + `.github/workflows/gate.yml` written. CI execution on a
  remote is pending U1; Vitest was not adopted — the node:test acceptance
  runner was retained per assumption A1 (assertions unchanged).
- **T4** auth: unit session tests pass; Playwright verifies unauth redirect,
  wrong-passcode rejection, sign-in; production-server curl smoke verified
  `HttpOnly; Secure; SameSite=Lax; Max-Age=15552000` (180 days) cookie and
  authenticated home 200. Physical-device restart persistence deferred to
  Phase 5 (U6).
- **T7** manual loop: unit scaling tests pass; Playwright verifies manual
  entry save, day-list appearance, delete + Undo restore.
- **T11** evidence: full gate (`lint + typecheck + npm test + build`, exit 0)
  and `npm run test:e2e` (5 passed) run on the committed tree (see git log).
  Skipped/residual items remain tracked on the still-open T3/T5/T6/T8/T9/T10
  above (U1 provisioning, U6 device checks, T8 parity spot-check) — they are
  not marked done.

Phase 1 declaration (2026-12-15, by user direction — residual validations
deferred, not performed):

- **T3** migrations: complete with `db lint`/`db reset` execution deferred to
  U1 provisioning / Phase 5. SQL remains unexecuted until a real Postgres
  exists; in-memory dev store remains the runtime until then.
- **T5** PWA shell/theme: complete with on-device install/full-screen checks
  deferred to Phase 5 full device verification (U6).
- **T6** hero/day view: complete with the physical-device midnight-rollover
  check deferred to Phase 5.
- **T8** TDEE calculator: complete with the two-profile (one per BMR branch)
  side-by-side manual sign-off deferred to the Phase 5 evidence pass
  (Berkhan/Hamwi live checks already performed, see T8 status).
- **T9** settings/defaults: complete with Playwright persistence and
  on-device reload checks deferred to later acceptance/device passes.
- **T10** deployment skeleton: complete with the Vercel preview smoke test
  deferred to U1 provisioning / Phase 5; login gate verified against the
  local production build instead. ROADMAP Phase 1 preview-deployment exit
  criterion is waived for Phase 1 accordingly (see ROADMAP.md note).

Gate results 2026-12-15: `npm run gate` PASS (exit 0), `npm test` 18/18 PASS,
`npm run test:e2e` 5/5 PASS, production-server curl smoke PASS (307 login
redirect, 401 wrong passcode, 200 authenticated home, manifest/icons 200).
Fixture correction disclosed: one acceptance fixture (AC-19 quantity test)
stored per-egg values with quantity 2; corrected to entry totals
(140 kcal / 12g) with expected scaled totals unchanged (210 kcal at ×1.5) —
a fixture arithmetic fix, not an assertion weakening.
