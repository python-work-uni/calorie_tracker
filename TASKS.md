# Project tasks

Current phase: **Phase 2 — implemented 2026-12-15, pending `/verify`**
(see `## Completed` for evidence and the deferred residuals MV-4/MV-5/MV-6).
Phases 3–5 remain outlined in `ROADMAP.md`.
Tasks are marked complete during `/implement`, only after their cited
acceptance criteria and required validation pass.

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
   - AI provider timeout: `15s` primary + `15s` single fallback retry
     (route `maxDuration = 60` on Vercel).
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
| U5 budgets (timeouts, caps, rate limit) | P2-T1–P2-T4 | config 15000 ms + AbortSignal tests; Tavily max-5/Firecrawl max-1/4000-char tests; schema 20-item test; rate-limit test (20 ok, 21st `RATE_LIMITED`, 0 extra calls); route `maxDuration = 60` file test; e2e 1001-char 400 test | MV-4 (latency) |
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
   timeoutMs: 15000 }`; each provider summary is `{ provider, model,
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
   Firecrawl: `https://api.firecrawl.dev/v1/scrape`, at most 1 URL (6s/8s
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
   providerUsed, fallbackUsed }`. Both export `maxDuration = 60`, call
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

## Current phase

None — Phase 2 (P2-T1 to P2-T8) is complete and recorded under
`## Completed` below, pending `/verify`. Phases 3–5 remain outlined
in `ROADMAP.md`; the next phase is entered via its own `/plan` +
`/acceptance` cycle.

## Completed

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
  retry, 15s timeouts, 20/min/session soft rate limit; live provider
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
  AC-33, AC-34): both routes `maxDuration = 60`, session-first 401/400/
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
