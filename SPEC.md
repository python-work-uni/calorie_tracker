# Specification

## Destination

Deliver a single-user, mobile-first installable Progressive Web App (PWA) for
the Samsung Galaxy S26 Plus (Android / One UI), pinned to the home screen and
opening full-screen without browser chrome. Daily calorie intake is the primary
visual focus, with protein, carbs, and fat calculated, stored, and visible on
the main screen; a metric-only TDEE calculator with full
`tdeecalculator.net` parity sets the daily targets those numbers are judged
against.

This specification is the stopping point for the `/spec` stage: a bounded,
confirmed destination ready to be turned into an implementation plan by
`/plan`. It does not itself implement the app. Source discovery:
`PROJECT_SPEC.md` (2026-12-14). Destination and the recommended stack/model
defaults were confirmed on 2026-12-15 (see `ANSWERS.md` Q-015 to Q-020);
remaining fog in `MAP.md` is carried into `/plan`.

Phase 11 (RYA-88, 2026-12-28) extends the same dashboard with a daily gym
cardio area for Technogym cycling and treadmill sessions: gross calorie
estimates from entered machine settings, editable age/weight presets, daily
Burned/Net figures, backdating, and CSV/JSON export, while leaving food
totals, targets, streaks and gamification unchanged.

## Acceptance criteria

1. **AC-1:** The app installs to the S26 Plus home screen as a PWA, opens
   full-screen without browser chrome, and works cleanly in Firefox Android
   (primary), Chrome Android, and Brave Android.
2. **AC-2:** An unauthenticated visitor cannot view logs or invoke any
   AI/search capability; the single authorized user signs in with a passcode
   (stored only as a salted hash, never plaintext) and stays signed in for
   180 days (renewable on use) via a server-side session whose random token
   is stored hashed server-side and carried in an `HttpOnly`, `Secure`,
   `SameSite=Lax` cookie; sessions are revocable server-side.
3. **AC-3:** All API keys (OpenCode Go, OpenRouter, Tavily, Firecrawl,
   Supabase) exist only as server-side environment variables on the host and
   are never exposed to the client.
4. **AC-4:** Hosting and database run on $0/month free tiers (Vercel +
   Supabase), and the app is online-only: it requires an internet connection
   for AI logging and data sync.
5. **AC-5:** AI/provider calls go through one unified OpenAI-compatible
   client with OpenCode Go as primary and OpenRouter as fallback, switchable
   via environment variables and an optional Settings switcher; defaults are
   `deepseek-v4.1-flash` on OpenCode Go (`OPENCODE_GO_MODEL`) and
   `deepseek/deepseek-v4.1-flash-1214` on OpenRouter (`OPENROUTER_MODEL`),
   both vision-capable with structured output, overridable by configuration
   alone with no code change.
6. **AC-6:** The home screen hero shows calories eaten versus goal, with
   protein, carb, and fat progress bars/pills directly beneath it.
7. **AC-7:** Calorie progress is neutral/green below ~90% of goal and amber
   at 90%–100%; above 100% it is red for Maintenance, Cutting, and
   manual-override (limit) goals, while on a Bulking goal (including a
   custom positive offset) exceeding 100% stays neutral/green and shows the
   amount over the bulking target explicitly, never red.
8. **AC-8:** A bottom-anchored, thumb-zone input bar (one-handed use on a
   6.7" screen) offers text entry, photo, barcode, voice, manual entry, and
   a manual "Force web search" toggle in one place.
9. **AC-9:** Natural-language text (e.g. "200g chicken breast and a bowl of
   white rice") produces itemized estimates; explicit user-supplied values
   in the text (e.g. "protein bar 210 kcal 20g P") are respected as given.
10. **AC-10:** Manual numeric entry logs exact calories/macros directly with
    no AI estimation involved.
11. **AC-11:** Photo logging accepts a photograph of a Nutrition Information
    Panel plus the grams eaten, converts energy from kJ to kcal
    (`kJ / 4.184`) so stored/displayed values are always kcal, supports
    general meal photos, and supports multiple photos plus a text note in
    one submission; a scanned packaged product can be saved to
    Favorites/Pantry for quick reuse.
12. **AC-12:** Barcode scanning works in Firefox Android, Chrome, and Brave
    without relying on the native `BarcodeDetector` API; lookup order is
    Open Food Facts, then Tavily web search, then a prompt to photograph
    the nutrition label; the result shows per-100g nutrition, asks for
    grams eaten, and enters the standard Preview & Confirm flow.
13. **AC-13:** Voice logging works in Firefox Android via in-app audio
    recording plus server-side transcription through an audio-capable
    OpenRouter model (default `xiaomi/mimo-v2.6-flash`,
    `TRANSCRIPTION_MODEL`); the transcript appears in the text box editable
    before estimation, and the Web Speech `SpeechRecognition` API is never
    required; native phone-keyboard voice-to-text into the text box also
    works.
14. **AC-14:** Every AI-assisted submission shows itemized estimates and
    assumptions in a Preview & Confirm step, and nothing is saved until the
    user confirms.
15. **AC-15:** Every logged entry stores and displays a short AI assumption
    note (e.g. "assumed raw skinless chicken breast, cooked jasmine white
    rice").
16. **AC-16:** Personal food defaults are baked in and editable in Settings
    under "My Food Defaults": region Australia, meat and vegetables measured
    raw unless cooked is specified, jasmine white rice measured cooked
    unless raw is specified.
17. **AC-17:** The day view is a flat chronological list with no
    Breakfast/Lunch/Dinner/Snacks buckets; a multi-item submission is saved
    as individual itemized rows visually grouped in a bordered card showing
    the timestamp and the combined group subtotal (kcal + P/C/F).
18. **AC-18:** Any entry can be edited inline (name, calories, protein,
    carbs, fat) without re-entering it.
19. **AC-19:** Portions scale grams-first, recalculating calories/macros
    proportionally; items logged without grams (e.g. "2 eggs", "1 flat
    white") scale by unit count or multiplier (0.5x, 1.5x, 2x).
20. **AC-20:** An existing entry can be corrected by natural-language
    re-prompt to the AI (e.g. "actually it was 100g brown rice and half the
    oil").
21. **AC-21:** Deleting an entry is quick and reversible via an Undo toast.
22. **AC-22:** Favorites and recent meals re-log in one tap — a single item
    or an entire grouped meal — bypassing AI latency and keeping numbers
    consistent; re-logging an item also stamps it at the time it is
    re-logged, not at its original time.
23. **AC-23:** Only four nutrients are tracked — calories (kcal), protein
    (g), carbs (g), fat (g) — and all units are strictly metric everywhere
    (kg, g, cm, kcal).
24. **AC-24:** The day rolls over at midnight (00:00) local time; previous
    days can be viewed and past meals logged or edited (backdating).
25. **AC-25:** A past day displays the calorie/macro target that was active
    on that date; changing goals later never retroactively changes past
    days.
26. **AC-26:** Seven-day and 30-day calorie charts and averages are
    available, plus a body-weight check-in log in kg with trend line and
    optional automatic TDEE recalculation.
27. **AC-27:** One-tap CSV and JSON export of the logged data is available
    for backup/portability.
28. **AC-28:** The TDEE calculator accepts gender, age (years), weight (kg),
    height (cm), one of five activity levels (Sedentary 1.2, Light 1.375,
    Moderate 1.55, Heavy 1.725, Athlete 1.9), and an optional body fat %;
    with no body fat % it uses Mifflin-St Jeor, with one it uses
    Katch-McArdle.
29. **AC-29:** The calculator outputs BMR and maintenance TDEE (daily and
    weekly), a breakdown table for all five activity levels, macronutrient
    targets on Maintenance / Cutting (−500 kcal) / Bulking (+500 kcal) tabs
    each with Moderate Carb (30% P / 35% F / 35% C), Lower Carb (40% P /
    40% F / 20% C), and Higher Carb (30% P / 20% F / 50% C) splits, BMI with
    classification, ideal weight by the Hamwi, Devine, Robinson, and Miller
    formulas, and maximum muscular potential by Berkhan's formula.
30. **AC-30:** "Set as my daily goal" applies a selected Cutting /
    Maintenance / Bulking tab plus macro split (or a custom calorie offset)
    in one tap, and daily calorie and macro targets can be manually
    overridden at any time.
31. **AC-31:** The UI follows the Android system theme with a manual toggle,
    includes an AMOLED true-black dark mode, and uses a clean minimal
    Samsung One UI-inspired aesthetic.
32. **AC-32:** Lightweight gamification is present without clutter: a daily
    logging streak counter, target-hit dots on a weekly calendar, and
    milestone badges (e.g. 7-day, 14-day, 30-day streaks).
33. **AC-33:** Tavily web search is invoked automatically for branded
    Australian products (Woolworths/Coles/Aldi items, takeaway and
    restaurant chains) and skipped for basic whole foods; Firecrawl is used
    selectively for deeper full-page nutrition extraction; the manual
    "Force web search" toggle overrides the automatic choice.
34. **AC-34:** Failures never save automatically and never lose user input:
    on provider timeout/error the system retries once on the OpenRouter
    fallback, then shows a plain-language error preserving the entered
    text/photos/audio with Retry and manual-entry options; unreadable
    label-photo fields are named and flagged per-field in Preview &
    Confirm (correctable inline or by retake) and a field with no read
    value must be supplied manually, never invented; empty web search
    falls through to an AI-only estimate whose assumption note says no web
    result was found; failed transcription keeps the recording for retry
    with manual typing available.
35. **AC-35:** The implemented stack is Next.js (App Router) + TypeScript +
    Tailwind CSS on Vercel with Supabase PostgreSQL and a GitHub repository,
    verifiable from the project manifest, lockfile, and deployment
    configuration.

### Phase 2 acceptance criteria (refined 2026-12-15 at `/acceptance`)

Global AC-1 to AC-35 above are unchanged. For Phase 2 (`P2-T1` to `P2-T8` in
`TASKS.md`, U3 tolerances and U5 budgets approved 2026-12-15) they are refined
to the following checkable criteria, encoded as red-by-design tests in
`tests/phase2-*.test.mjs` and `e2e/phase2.spec.ts` (criterion-to-test mapping
and contract details in `TASKS.md`, "Phase 2 acceptance tests"):

1. **P2-AC-1 (AC-3, AC-5):** Provider resolution defaults to OpenCode Go
   (`deepseek-v4.1-flash`, `https://opencode.ai/zen/go/v1`) primary and
   OpenRouter (`deepseek/deepseek-v4.1-flash-1214`,
   `https://openrouter.ai/api/v1`) fallback with a 100000 ms timeout (raised
   from 15000 ms by RYA-82 on 2026-12-27); env
   model/base-URL overrides apply and non-empty Settings primary/model
   overrides win over env. No API-key value appears in any config result,
   error, Settings DOM/summary, or client payload.
2. **P2-AC-2 (AC-5, AC-34, U5):** The unified client makes exactly 1 call on
   primary success; timeout, 5xx, malformed JSON, or a missing primary key
   trigger exactly 1 fallback retry (2 calls total, fallback model/URL); both
   failing rejects with `code: "AI_PROVIDER_FAILED"` and a plain-language
   message mentioning no key. The 21st AI request within a minute for one
   session is rejected with `code: "RATE_LIMITED"` before any provider call.
3. **P2-AC-3 (AC-33, AC-34, U5):** `shouldSearchWeb` searches AU branded
   supermarket products and takeaway chains (case-insensitive), skips basic
   whole foods, and `forceWebSearch=true` always searches. Tavily runs at
   `https://api.tavily.com/search` with max 5 results; Firecrawl runs at
   `https://api.firecrawl.dev/v2/scrape` only when snippets lack
   kcal/kJ + macros, for at most 1 URL, truncated to 4000 chars. Empty,
   error, timeout, and missing-key searches return `noWebResult: true`
   with `context: null`, never throw; skipped searches return
   `status: "skipped"`, `noWebResult: false`, zero HTTP calls.
4. **P2-AC-4 (AC-9, AC-16, AC-23):** Estimate and correction prompts state
   Australia, metric kcal/protein/carbs/fat, the `kJ / 4.184` rule, the
   active My Food Defaults (category and value in one clause), extraRules
   verbatim, web context verbatim, and the user's text verbatim.
   `parseExplicitValues` extracts `<n> kcal`, `<n>g P|protein`,
   `<n>g C|carbs`, `<n>g F|fat` exactly (U3: 0% tolerance) and enforcement
   overwrites the estimated item's fields with those exact values.
5. **P2-AC-5 (AC-15, AC-20, AC-23, AC-34, U5):** Estimated payloads validate
   only as 1..20 items with finite non-negative kcal/P/C/F, non-blank name
   and assumptionNote, positive `grams` XOR `quantity`+`unit`; corrections
   validate as exactly 1 item. The no-web-result clause is appended after
   the original assumption note exactly once. `kjToKcal(418.4) = 100`.
6. **P2-AC-6 (AC-2, AC-14, AC-34):** `POST /api/ai/estimate` and
   `POST /api/ai/correct` (both `maxDuration = 220`, raised with the 100s
   text timeout in RYA-82) return 401 for missing,
   bogus, or revoked sessions before any provider call; text/correction over
   1000 chars returns 400 `VALIDATION_ERROR`; a missing correction entry
   returns 404 `ENTRY_NOT_FOUND`; terminal provider failure returns 502
   `AI_PROVIDER_FAILED` with `{ error, code, partialManual }`. Neither route
   saves or mutates any entry; only Confirm does.
7. **P2-AC-7 (AC-8, AC-9, AC-14, AC-15, AC-17, AC-24, AC-33, AC-34):** The
   thumb-zone bar offers the meal-description textbox, Force web search
   toggle (sent to the API), and Estimate; Preview & Confirm shows editable
   items, assumption notes, combined subtotal, search-status badge, and
   fallback notice; Cancel saves nothing; Confirm saves grouped (multi-item)
   or single rows with assumption notes on the viewed/backdated date;
   failure preserves text/toggle and offers Retry (success on retry) and
   Enter manually (prefills Manual Entry, saves nothing).
8. **P2-AC-8 (AC-14, AC-15, AC-20, AC-34):** "Correct with AI" posts
   `{ entryId, correctionText, forceWebSearch }`, previews the corrected
   item with its kcal delta and refreshed assumption note, Cancel preserves
   the original, and Confirm updates the entry in place (same entry, viewed
   via the refreshed day list/group subtotal). Correction failure preserves
   the correction text with a working Retry.
9. **P2-AC-9 (AC-2, AC-3, AC-5, AC-16):** Settings exposes the AI
   provider/model switcher and My Food Defaults; both persist across reload;
   the effective model IDs are displayed as text; `AppSettings.aiSettings`
   holds only `{ primaryProvider, opencodeGoModel, openrouterModel }`;
   `0002_phase2_up.sql` adds `ai_settings jsonb` to `public.settings` and
   the down migration drops it (live SQL execution deferred to U1, see
   `TASKS.md` manual validation).
10. **P2-AC-10 (AC-3, AC-9, AC-15, AC-16, AC-33, U3):** The golden-set
    fixture holds 8-10 cases (explicit/branded/generic/correction, U3
    tolerance profiles, a Woolworths/Coles/Aldi case, a takeaway-chain case,
    an explicit-kcal case, a gram-less case); `scripts/eval-phase2-golden.mjs`
    exists, is wired to `npm run eval:golden`, and contains no secrets.
    Live grading against U3 tolerances is manual validation gated on U1 keys.

Ambiguities in `TASKS.md` P2-T1 to P2-T8 resolved by stated assumption for
`/acceptance` (detail in `TASKS.md`; amend both files together if
`/implement` or `/verify` disagrees): module/function signatures in
`src/lib/ai/*` and `src/lib/search/*`; Settings-over-env precedence with
empty-string models meaning unset; request/response field names, error
codes, and HTTP statuses for the AI routes; enumerated `searchStatus`
values; exact accessible labels/buttons for the new UI; and the e2e mocking
strategy (injected `fetchImpl` in unit tests, `page.route` browser-boundary
mocks plus real confirmed Server Actions in e2e, real route-contract tests
against the dev server with zero provider keys) in place of a server-side
test-mock backdoor.

### Phase 3 acceptance criteria (refined 2026-12-18 at `/acceptance`)

Global AC-1 to AC-35 above are unchanged. For Phase 3 (`P3-T1` to `P3-T9` in
`TASKS.md`, U3/U4/U5 and Favorites/Pantry schema approved 2026-12-18), the
phase's target criteria (`AC-2, AC-3, AC-5, AC-8, AC-11, AC-12, AC-13, AC-14,
AC-15, AC-16, AC-17, AC-22, AC-23, AC-24, AC-33, AC-34`) are refined to the
following checkable criteria, encoded as red-by-design tests in
`tests/phase3-*.test.mjs` and `e2e/phase3.spec.ts` (criterion-to-test mapping
and contract details in `TASKS.md`, "Phase 3 acceptance tests"):

1. **P3-AC-1 (AC-3, AC-5, AC-11, AC-16, AC-23, AC-34, U5):** Multimodal vision
   estimation reuses the unified OpenAI-compatible client (`callAiStructured`)
   with a 20000 ms timeout per attempt (`visionTimeoutMs: 20000`, 20s primary
   + 20s single OpenRouter fallback retry), Settings-over-env precedence,
   shared 20 req/min/session soft rate limit, and zero API-key leakage.
   `buildLabelPrompt` enforces Australia per-100g extraction, `kJ / 4.184`, and
   `null` + flagging for unreadable fields without inventing numbers;
   `buildMealPhotoPrompt` injects Australia, metric four-nutrient schema,
   `4.184`, active My Food Defaults (raw/cooked + `extraRules` verbatim), and
   optional user note.
2. **P3-AC-2 (AC-11, AC-14, AC-15, AC-23, AC-34, U3, U5):** Photo payloads
   validate strictly against U5 budgets (1–4 photos, `image/jpeg|png|webp`,
   `<=1 MB` per photo, `<=3.5 MB` total, note `<=1000` chars, positive
   `gramsEaten` in label mode). Client-side resize helpers cap long edge at
   `<=1600px` without upscaling. Label extraction converts `energyKjPer100g /
   4.184 -> kcalPer100g` (within U3 ±1 kcal / ±0.1g rounding), scales by
   `gramsEaten / 100`, preserves per-100g `pantryCandidate` metadata, keeps
   unreadable/missing fields as `null` (never inventing numbers) with named
   `flaggedFields` and `hasMissingRequiredValues`, and meal photo payloads
   validate as 1..20 metric items with non-blank `assumptionNote`.
3. **P3-AC-3 (AC-2, AC-11, AC-12, AC-22, AC-23):** Reversible migrations
   `0003_phase3_up.sql` and `0003_phase3_down.sql` create/drop
   `public.pantry_items` with the approved 2026-12-18 columns (`id`, `name`,
   `brand`, `barcode`, `kcal_per_100g`, `protein_per_100g`, `carbs_per_100g`,
   `fat_per_100g`, `default_serving_grams`, `assumption_note`, `created_at`,
   `updated_at`), non-negative/positive checks, and a barcode index. Store
   helpers (`savePantryItem`, `listPantryItems`, `findPantryItemByBarcode`)
   persist and upsert scanned packaged products; `savePantryItemAction` is
   guarded by `requireSession()`. (Phase 4 adds one-tap re-logging with fresh
   timestamps.)
4. **P3-AC-4 (AC-3, AC-12, AC-15, AC-23, AC-33, AC-34, U4, U5):**
   `barcode-detector` (WASM ponyfill backed by `zxing-wasm`) is declared in
   `package.json`, and `src/lib/barcode/decoder.ts` never relies on native
   `window.BarcodeDetector` / `globalThis.BarcodeDetector`. `lookupBarcode`
   queries Open Food Facts first (`https://world.openfoodfacts.org/api/v2/product/<barcode>.json`,
   6s AbortSignal, converting `energy-kj_100g / 4.184` when kcal is absent),
   falls back on miss/incomplete/error/timeout to Tavily
   (`https://api.tavily.com/search`, 6s AbortSignal, shared 20/min/session
   rate limit, server-only `TAVILY_API_KEY`), and on double miss returns
   `{ found: false, source: "none", suggestLabelPhoto: true }` with no
   invented numbers and no leaked keys. `scalePer100gToItem` scales per-100g
   nutrition accurately by grams eaten.
5. **P3-AC-5 (AC-3, AC-5, AC-13, AC-34, U5):** `resolveTranscriptionConfig`
   defaults to OpenRouter `xiaomi/mimo-v2.6-flash` (`TRANSCRIPTION_MODEL` env
   override, 20000 ms timeout) with zero API-key exposure. `transcribeAudio`
   validates `audio/webm|audio/mp4|audio/ogg`, `<=3.5 MB`, `<=60s`, shares
   the 20/min/session soft rate limit, makes 1 call on primary success,
   automatically retries once (2 calls max) on transient error/timeout, and
   rejects with `code: "TRANSCRIPTION_FAILED"` (no key leaked) when both fail.
   Zero `SpeechRecognition` / `webkitSpeechRecognition` references exist in
   `src/`.
6. **P3-AC-6 (AC-2, AC-14, AC-34, U5):** `POST /api/ai/photo`,
   `POST /api/barcode/lookup`, and `POST /api/ai/transcribe` (all
   `maxDuration = 60`) validate the session first (401 `UNAUTHORIZED` on
   missing or bogus cookie), return 400 `VALIDATION_ERROR` on invalid/over-cap
   payloads, map rate limits to 429 `RATE_LIMITED`, return 502
   (`AI_PROVIDER_FAILED` / `TRANSCRIPTION_FAILED`) on terminal provider
   failure, and never persist any entry.
7. **P3-AC-7 (AC-8, AC-11, AC-14, AC-15, AC-17, AC-22, AC-23, AC-24, AC-34):**
   The enabled **Photo** button in the bottom bar supports Nutrition label
   (photo + grams eaten -> Preview & Confirm + Save to Favorites/Pantry) and
   Meal photo(s) (multi-photo + note -> Preview & Confirm -> grouped card on
   viewed/backdated date); Cancel saves nothing; unreadable/missing label
   fields are named and flagged per field with **Retake photo** and block
   **Confirm & Save** until manually filled; terminal failure preserves
   attached photos/note/grams with working **Retry** and **Enter manually**.
8. **P3-AC-8 (AC-8, AC-12, AC-14, AC-15, AC-22, AC-23, AC-24, AC-33, AC-34):**
   The enabled **Barcode** button opens the scanner panel with manual barcode
   entry and still-image upload fallbacks; OFF and Tavily hits display
   per-100g nutrition + source, prompt for **Grams eaten**, enter Preview &
   Confirm (saving on viewed/backdated date only on Confirm), and offer
   **Save to Favorites/Pantry**; double miss (`suggestLabelPhoto: true`)
   offers one-tap **Photograph nutrition label** (switching directly into
   Nutrition label photo mode) and **Enter manually**.
9. **P3-AC-9 (AC-8, AC-13, AC-14, AC-34):** The enabled **Voice** button
   records in-app via `MediaRecorder` (`Stop recording`), sends audio to
   `/api/ai/transcribe`, populates the editable **Meal description** textbox
   before **Estimate** -> Preview & Confirm -> **Confirm & Save**;
   transcription failure retains recorded audio in memory with working
   **Retry transcription** while keeping manual typing available.
10. **P3-AC-10 (AC-3, AC-11, AC-23, U3):** `tests/fixtures/phase3-golden-manifest.json`
    defines Australian nutrition-label photo cases (U3: ±1 kcal after
    `kJ / 4.184`, ±0.1g macros) and general meal photo cases (U3: ±20% kcal,
    ±25% macros or ±4g when <15g); `scripts/eval-phase3-golden.mjs` is wired
    to `npm run eval:golden:phase3` and contains no secrets. Live grading
    (`P3-MV-2`) and physical S26 Plus hardware checks (`P3-MV-4`) are manual
    validations.

Ambiguities in `TASKS.md` P3-T1 to P3-T9 resolved by stated assumption for
`/acceptance` (detail in `TASKS.md`; amend both files together if
`/implement` or `/verify` disagrees): module/function signatures in
`src/lib/ai/vision-*.ts`, `src/lib/ai/transcribe.ts`,
`src/lib/media/image-compress.ts`, and `src/lib/barcode/*`; JSON request and
response shapes, error codes, and HTTP statuses for `/api/ai/photo`,
`/api/barcode/lookup`, and `/api/ai/transcribe`; shared session rate-limit
helper export; exact accessible labels/buttons for Photo, Barcode, Voice,
unreadable-field Preview & Confirm, and Save to Favorites/Pantry; and the e2e
mocking strategy (injected `fetchImpl` in unit tests, `page.route`
browser-boundary mocks + stubbed `MediaRecorder` + real Confirm/Pantry Server
Actions in e2e, real route-contract tests against the dev server with zero
provider keys).

### Phase 4 acceptance criteria (refined 2026-12-18 at `/acceptance`)

Global AC-1 to AC-35 above are unchanged. For Phase 4 (`P4-T1` to `P4-T8` in
`TASKS.md`, U2 streak/target-hit definitions and Favorites/Pantry schema
approved), the phase's target criteria (`AC-2, AC-3, AC-11, AC-17, AC-19,
AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-30, AC-31, AC-32`) are refined to
the following checkable criteria, encoded as red-by-design tests in
`tests/phase4-*.test.mjs` and `e2e/phase4.spec.ts` (criterion-to-test mapping
and contract details in `TASKS.md`, "Phase 4 acceptance tests"):

1. **P4-AC-1 (AC-2, AC-11, AC-22, AC-23, AC-25, AC-26, AC-30):** Reversible SQL
   migrations `supabase/migrations/0004_phase4_up.sql` and
   `0004_phase4_down.sql` create and drop `public.favorite_meals`,
   `public.weight_checkins` (unique `local_date`, positive metric `weight_kg`,
   `local_date` index), and `public.settings` columns (`tdee_profile`,
   `tdee_goal_selection`, `auto_recalc_tdee boolean not null default false`).
   `src/lib/store.ts` exports validated metric CRUD helpers (`saveFavoriteMeal`,
   `listFavoriteMeals`, `deleteFavoriteMeal`, `deletePantryItem`,
   `saveWeightCheckIn` with same-date upsert, `listWeightCheckIns`,
   `deleteWeightCheckIn`, `listAllEntries`) and backward-compatible normalized
   `AppSettings` defaults without exposing `passcodeHash`. (Live SQL execution
   is manual `P4-MV-3` gated on U1.)
2. **P4-AC-2 (AC-2, AC-11, AC-17, AC-19, AC-22, AC-23, AC-24, AC-25):**
   `src/lib/favorites.ts` derives deduplicated Recent Meals (single items and
   grouped meals by `groupId` with combined subtotals, newest first, excluding
   deleted rows) and builds re-log payloads from Pantry items (default serving
   grams or custom grams via grams-first scaling), saved Favorites (single or
   group), and Recent Meals (single or group). Re-logging preserves frozen
   kcal/P/C/F/portion/assumption notes, targets today or a backdated date,
   stamps a fresh `createdAt`, assigns a fresh `groupId` for groups, and makes
   zero AI/search/network calls. All Phase 4 Favorites/Pantry/Recent Server
   Actions guard with `requireSession()`.
3. **P4-AC-3 (AC-2, AC-23, AC-24, AC-25, AC-26, AC-30):** `src/lib/trends.ts`
   computes 7-day and 30-day calorie/macro series paired with each date's frozen
   historical `TargetSnapshot` (plus logged-day and full-window averages),
   computes ascending metric `kg` weight trend-line points (moving average and
   `deltaKg`), and provides `recalculateTdeeForWeight` using `calculateTdee` +
   `goalFromSelection`. Opt-in `autoRecalcTdee` defaults to `false`; when
   enabled with a saved TDEE profile/selection, logging a latest weight check-in
   updates today's target only without rewriting completed past snapshots. All
   Phase 4 trends/weight Server Actions guard with `requireSession()`.
4. **P4-AC-4 (AC-24, AC-25, AC-32; U2):** `src/lib/gamification.ts` implements
   approved U2 rules: `currentStreak` counts consecutive local dates with
   `>= 1` non-deleted entry ending today (or yesterday when today has no entry
   yet; `0` otherwise); `longestStreak` spans month/year boundaries;
   `weeklyDots` evaluates 7 consecutive local days against each date's frozen
   `TargetSnapshot` (`hit` for `<= target.kcal` on `limit` goals and
   `>= target.kcal` on `surplus`/Bulking goals; `miss` otherwise; `empty` when
   no entries); and 7/14/30-day milestone `badges` recompute dynamically on
   backdated logs, edits, deletions, and undos. `DayView` carries `gamification`.
5. **P4-AC-5 (AC-2, AC-3, AC-23, AC-27):** `src/lib/export.ts` builds versioned
   metric JSON (`buildJsonExport`, schemaVersion `1`, excluding soft-deleted
   entries, `passcodeHash`, session tokens, and API keys) and RFC-4180 escaped
   metric CSV (`buildCsvExport` with columns
   `local_date,created_at,group_id,name,kcal,protein_g,carbs_g,fat_g,grams,quantity,unit,assumption_note`
   in chronological order). `GET /api/export` validates session first (`401
   UNAUTHORIZED`), rejects invalid/missing `format` (`400 VALIDATION_ERROR`),
   and serves `format=csv` or `format=json` with `Content-Disposition:
   attachment` and `Cache-Control: no-store`.
6. **P4-AC-6 (AC-11, AC-17, AC-19, AC-22, AC-23, AC-24, AC-31):** The
   collapsible **Favorites & Recent** panel (opened via the **Favorites &
   Recent** button so default home stays minimal and Phase 1–3 tests remain
   collision-free) supports one-tap **Re-log** of Pantry items (at default or
   custom grams), saved Favorites (single and grouped meals), and Recent Meals
   onto today or a backdated date with zero `/api/ai/*` or `/api/barcode/*`
   requests; day-list entries and grouped meal cards provide **Save to
   Favorites**.
7. **P4-AC-7 (AC-23, AC-24, AC-25, AC-26, AC-30, AC-31, AC-32):** The home
   gamification strip (`Logging streak and goals`) displays the streak counter,
   7-day weekly target-hit dots, and 7/14/30-day milestone badges, recomputing
   dynamically on log/delete/undo. **History & Trends** renders toggleable
   `7 days` / `30 days` SVG calorie charts (`Calorie trend chart`) and averages,
   a metric **Weight log** form with `Weight trend chart`, and the opt-in
   `Auto-recalculate TDEE on weight check-in` toggle preserving past day
   snapshots.
8. **P4-AC-8 (AC-2, AC-3, AC-27):** **History & Trends** exposes one-tap
   **Export CSV** and **Export JSON** controls downloading from
   `/api/export?format=csv` and `/api/export?format=json`.
9. **P4-AC-9 (AC-2, AC-3, AC-22, AC-26, AC-27, AC-31, AC-32):** `README.md`
   documents Phase 4 features, U2 streak/target-hit definitions, `/api/export`,
   and `0004_phase4_up/down.sql` migration/rollback. Mobile 412x915 light/AMOLED
   dark visual check (`P4-MV-1`), spreadsheet CSV/JSON inspection (`P4-MV-2`),
   and live Supabase SQL execution (`P4-MV-3`) are manual validations in
   `TASKS.md`.

Ambiguities in `TASKS.md` P4-T1 to P4-T8 resolved by stated assumption for
`/acceptance` (detail in `TASKS.md`; amend both files together if `/implement`
or `/verify` disagrees): module/function signatures in `src/lib/favorites.ts`,
`src/lib/trends.ts`, `src/lib/gamification.ts`, `src/lib/export.ts`, and
`src/lib/store.ts`; Server Action names in `src/app/actions.ts`; `/api/export`
error codes and attachment filenames; collapsible default state of the
**Favorites & Recent** panel (preserving minimal home and Phase 1–3 locator
isolation); and exact accessible labels/headings for the gamification strip,
Favorites & Recent panel, History & Trends charts, weight log, and export
controls.

### Phase 5 acceptance criteria (refined 2026-12-22 at `/acceptance`)

Global AC-1 to AC-35 above are unchanged. For Phase 5 (`P5-T1` to `P5-T6` in
`TASKS.md`; Board-approved decisions of 2026-12-22: offline/code-ready scope,
zero-dependency PostgREST `fetch` persistence adapter, minimal online-only
service worker, and approved U5 performance thresholds), the release-readiness
work is refined to the following checkable criteria, encoded as red-by-design
tests in `tests/phase5-*.test.mjs` and `e2e/phase5.spec.ts` (criterion-to-test
mapping, contracts, and deferred manual validation in `TASKS.md`, "Phase 5
acceptance tests"):

1. **P5-AC-1 (AC-2, AC-4, AC-35; P5-T1, U1):** `src/lib/store.ts` exposes an
   async store API: every store CRUD/settings/snapshot/session operation
   returns a Promise and preserves the Phase 1–4 in-memory fallback semantics
   when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are unset or blank.
   Every server call site (`src/app/actions.ts`, `src/lib/auth.ts`,
   `src/app/page.tsx`, `src/app/login/page.tsx`, and `src/app/api/**/route.ts`)
   awaits the async store/auth operations. `src/lib/auth.ts` and new library
   modules use explicit `.ts` relative imports so `node --test` loads them
   directly.
2. **P5-AC-2 (AC-2, AC-4, AC-35; P5-T1, U1):** `src/lib/persistence.ts` exports
   `resolvePersistenceConfig(env)` (selects `"postgrest"` only when both
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are non-empty after trimming,
   otherwise `"memory"`, and never includes key values) and
   `createPersistenceBackend({ env, fetchImpl })` returning async backend
   operations for `sessions`, `settings`, `entries`, `entry_groups`,
   `target_snapshots`, `pantry_items`, `favorite_meals`, and `weight_checkins`.
   PostgREST requests target `${SUPABASE_URL}/rest/v1/<table>` with `apikey`
   and `Authorization: Bearer <service-role key>` headers, map snake_case rows
   ↔ camelCase app shapes for every table (including ISO ↔ ms session times),
   preserve pantry-barcode/weight-date upsert, soft-delete/restore, goal
   snapshot freezing/backfill, and manual-override semantics, and surface
   non-2xx/network errors clearly without leaking the service-role key.
   `createEntriesSubmission` creates one `entry_groups` row for multi-item
   submissions and deletes the group plus already-inserted entries if a later
   insert fails. No `@supabase/supabase-js` dependency is added and Phase 5
   adds no new SQL migrations.
3. **P5-AC-3 (AC-1, AC-4; P5-T2, U6):** `public/sw.js` exists and is publicly
   served at `/sw.js` (scope `/`) with a minimal online-only service worker:
   install calls `skipWaiting()`, activate calls `clients.claim()`, the `fetch`
   handler passes network requests straight through with zero caching (`caches`
   / CacheStorage / cache.put/add/match never used; no precache list), and
   failed navigation requests receive a self-contained HTML offline notice
   (status 503, no external assets). A `"use client"` component registers
   `/sw.js` with scope `/` behind a `"serviceWorker" in navigator` guard and is
   mounted in `src/app/layout.tsx` without breaking dev/e2e. The manifest keeps
   `display: "standalone"`, `start_url: "/"`, 192/512 icons, and theme/background
   colors, with no offline-data claims.
4. **P5-AC-4 (AC-2; P5-T3):** Route-family unauthenticated matrix: `/` redirects
   to `/login` for missing/bogus/revoked cookies; `/login` is public; every
   exported Server Action in `src/app/actions.ts` except `logout` calls
   `await requireSession()` before any store access, and `logout` revokes the
   session; each of `POST /api/ai/estimate`, `/api/ai/correct`, `/api/ai/photo`,
   `/api/ai/transcribe`, `/api/barcode/lookup`, and
   `GET /api/export?format=json` returns `401` with `code: "UNAUTHORIZED"` for
   missing, bogus, or revoked cookies and no data/secret/stack leak;
   `/api/auth/login` rejects missing/wrong passcode with `401` and
   `/api/auth/logout` revokes; `/manifest.webmanifest`, `/icon-192.png`,
   `/icon-512.png`, and `/sw.js` are publicly accessible (also through
   `src/proxy.ts`).
5. **P5-AC-5 (AC-2; P5-T3):** Session drills against `src/lib/auth.ts` and
   `src/lib/store.ts`: `SESSION_TTL_MS` is exactly 180 days
   (`15,552,000,000` ms); `createSession` stores only the SHA-256 `tokenHash`
   (never the raw token) with `createdAt`/`lastUsedAt`/`expiresAt`;
   `validateSession` rejects missing/bogus tokens, rolls `lastUsedAt`/`expiresAt`
   forward by the full TTL on each valid use, rejects expired tokens and
   deletes their rows; `cleanupExpiredSessions(nowMs)` removes expired rows and
   returns the count; `revokeSession` invalidates one session;
   `revokeAllSessions` and `changePasscode` invalidate all sessions (logout
   route and action revoke the current session); cookie options are
   `HttpOnly`, `Secure` only when `NODE_ENV === "production"`, `SameSite=Lax`,
   `Path=/`, and `Max-Age=15552000`; passcode hashes are salted scrypt and
   never contain the plaintext.
6. **P5-AC-6 (AC-3, AC-35; P5-T3):** `npm run audit:secrets` is wired to
   `scripts/audit-secrets.mjs`; it scans tracked repo files, `.env*` ignore
   rules, and `.next/static/` build output for server-only key names/values
   (`OPENCODE_GO_API_KEY`, `OPENROUTER_API_KEY`, `TAVILY_API_KEY`,
   `FIRECRAWL_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_PASSCODE_HASH`) and
   any `NEXT_PUBLIC_` secret exposure, exits `0` on a clean tree, and exits
   non-zero naming the offending file when a key name/value, committed env
   file, `NEXT_PUBLIC_` secret, or `.next/static` leak is planted (supports
   `--root <dir>` for fixture tests). `.env.local`/`.env.*` stay ignored while
   `.env.example` remains tracked; no `NEXT_PUBLIC_` secret usage exists in
   `src/`; secret key names/values and `passcodeHash` are never logged or sent
   in client props/API responses.
7. **P5-AC-7 (AC-8, AC-10, AC-22; P5-T4, U5):** `npm run test:perf` is wired to
   an offline harness (`scripts/perf-phase5.mjs`) that runs against a
   production build with mocked AI/search transports and asserts the approved
   thresholds: repeat logging (Favorites/Pantry/Recent one-tap re-log, zero AI)
   and manual entry local round-trip p95 **<= 300 ms**; client-side
   resize/compression of 4 photos (<=1600px long edge, <=1 MB each, <=3.5 MB
   total) **<= 1,500 ms** total; input-to-preview app-side overhead p95
   **<= 500 ms** excluding upstream AI/search inference. It asserts zero
   `/api/ai/*` or `/api/barcode/*` requests during repeat logging, records
   measured p50/p95 numbers, exits non-zero on any budget breach, and contains
   no live secrets.
8. **P5-AC-8 (AC-1, AC-3, AC-4, AC-35; P5-T5):** `README.md` documents Phase 5
   release readiness: PostgREST persistence env behavior (both Supabase env
   vars non-empty selects PostgREST else in-memory fallback; no new
   migrations), online-only `/sw.js` service-worker behavior (network
   pass-through, zero caching, offline notice), Vercel + Supabase deployment
   steps, env-var names only (never values), passcode-hash reset procedure
   (new `APP_PASSCODE_HASH`, redeploy, clear `sessions`), rollback steps
   (previous Vercel deployment promotion and `0004` → `0003` → `0002` → `0001`
   down migrations after `/api/export`), daily-use failover to manual entry
   when AI/search providers fail, and full validation commands (`gate`,
   `test:e2e`, `audit:secrets`, `test:perf`, `.next/static/` grep).
9. **P5-AC-9 (AC-1–AC-35; P5-T5/T6):** `RELEASE_CHECKLIST.md` maps every
   `AC-1`..`AC-35` row to automated evidence (test/command present in the
   tree) or a named deferred manual/live procedure, with exact user-executed
   steps for U1 provisioning (GitHub remote, Vercel Hobby, Supabase
   production+scratch, env vars, free-tier verification), live SQL migrations
   (`MV-5`, `P3-MV-3`, `P4-MV-3`; lint/reset/down scripts), live golden sets
   (`MV-4`, `MV-6`, `P3-MV-2`; `eval:golden*`), live route/latency checks, and
   physical S26 Plus checks in Firefox Android (primary), Chrome, and Brave
   (`AC-1` completion, `P3-MV-4`, `P4-MV-1`, `P4-MV-2`), plus the
   Vercel/Supabase rollback rehearsal. Deferred items are explicitly marked
   deferred/unchecked and are never recorded as passed.
10. **P5-AC-10 (all AC-1–AC-35; P5-T6):** `TASKS.md` records the Phase 5
    deferred manual validation procedures and, at P5-T6, a Phase 5 validation
    results section with `npm run gate`, `npm run test:e2e`,
    `npm run audit:secrets`, `npm run test:perf`, and production-build smoke
    results plus recorded perf p50/p95 numbers; deferred live/device items are
    listed as deferred, never as passed.

Ambiguities in `TASKS.md` P5-T1 to P5-T6 resolved by stated assumption for
`/acceptance` (detail in `TASKS.md`, "Contracts and assumptions adopted at
`/acceptance` (Phase 5)"; amend both files together if `/implement` or
`/verify` disagrees): `src/lib/persistence.ts` export names and backend method
set; `src/lib/auth.ts` direct Node-loadable `.ts` imports plus
`cleanupExpiredSessions`; store session helper names; `/sw.js` offline status
`503` and production-only registration seam; `src/proxy.ts` public `/sw.js`;
`scripts/audit-secrets.mjs --root <dir>` CLI; `scripts/perf-phase5.mjs`
location and Playwright/mocked-transport production-build approach;
`e2e/phase5.spec.ts` dedicated port `3105` project; `RELEASE_CHECKLIST.md`
AC-row/checkbox format and exact backticked evidence paths; and the TASKS.md
"Phase 5 validation results (P5-T6)" section format.

### Phase 6 acceptance criteria (planned 2026-12-23 at `/plan`)

Global AC-1 to AC-35 and Phase 5 criteria above remain unchanged. Phase 6
(P6-T1 to P6-T4 in `TASKS.md`) covers immediate interface feedback and
double-submit protection:

1. **P6-AC-1 (Global control system; P6-T1):** `src/app/globals.css` defines
   one reusable control system (primary, secondary, ghost, destructive and
   segmented/selected classes) used by every interactive control in the
   dashboard instead of mixed inline green buttons and browser-default
   buttons/links. Controls share consistent sizing, radius and typography;
   `:active`/pressed state visibly moves the control inward (transform
   translateY >= 1px and scale < 1 or equivalent inset pressed shadow) with a
   short transition; `:focus-visible` draws a visible focus ring;
   `:disabled`/`[aria-busy="true"]` clearly dims and blocks interaction; and
   `@media (prefers-reduced-motion: reduce)` removes transform/animation
   transitions while preserving state cues.
2. **P6-AC-2 (Touch targets; P6-T1):** At a 412x915 phone viewport, every
   interactive control in the dashboard (buttons, links, checkboxes/labels,
   inputs, selects, textareas, date navigation, entry actions, remove/close
   controls) has an effective touch target of at least 44x44 CSS px or a
   full-width label target of at least 44px height, with no horizontal page
   overflow.
3. **P6-AC-3 (Busy and no double-submit; P6-T2):** Estimate, Confirm & Save,
   Add entry, Re-log (Favorites, Pantry and Recent), Correct/Retry
   correction, Analyze photo, barcode lookup, voice transcription/save,
   delete/undo and save actions expose explicit idle → busy → success/error
   states. While busy a control is disabled, has `aria-busy="true"`, and
   shows a visible busy label/spinner; rapid or repeated taps while a request
   is in flight produce exactly one request and at most one saved entry
   (tested with delayed routes for Estimate, Confirm, Add and Re-log).
4. **P6-AC-4 (Validation and inline errors; P6-T2):** Estimate is disabled
   when the meal description is empty/whitespace or while a request is
   running. Manual Add, Edit and other forms keep their inputs, show inline
   errors (`role="alert"`) for invalid/missing fields or server failures, and
   never fail silently; no optimistic or saved state is lost on error.
5. **P6-AC-5 (Bring results into view; P6-T3):** After an Estimate succeeds,
   the Preview & Confirm panel is scrolled into view and receives focus (with
   an accessible heading/status announcement) so it is visible at a
   phone-sized viewport; opening Correct with AI likewise scrolls/focuses the
   correction panel; Cancel/Retry behavior remains keyboard and touch usable.
6. **P6-AC-6 (Feedback surfaces; P6-T3):** A polite `aria-live` status region
   announces busy/success/error outcomes (for example adding, estimating,
   saved); the Undo toast is positioned above the fixed bottom composer so it
   never overlaps the composer and remains clickable during its timeout.
7. **P6-AC-7 (Regression; P6-T4):** Existing Phase 1–5 behavior, auth, data
   persistence contracts, unit tests, e2e suites, secrets audit and
   production build remain green; no runtime dependency is added.

### Phase 6 acceptance criteria (refined 2026-12-23 at `/acceptance`)

The planned criteria above remain in force. Acceptance tests
(`tests/phase6-controls.test.mjs`, `e2e/phase6.spec.ts`) pin these precise,
non-contradictory contracts (full detail in `TASKS.md`, "Phase 6 acceptance
contract (2026-12-23)"):

1. **P6-AC-1 (refined):** `src/app/globals.css` defines `.btn` (base
   min-height >= 44px, shared radius/typography, short 1–300ms transition) and
   the variants `.btn-primary`, `.btn-secondary`, `.btn-ghost`,
   `.btn-destructive`, `.btn-segmented`; `.btn:active` moves inward
   (`translateY(>=1px)` + `scale(<1)` or an inset `box-shadow`);
   `.btn:focus-visible` draws an outline >= 2px or a box-shadow ring;
   `.btn:disabled` and `.btn[aria-busy="true"]` dim with opacity < 1 and block
   interaction (`pointer-events: none` or `cursor: not-allowed`);
   `.btn-segmented[aria-pressed="true"]` (or `[aria-selected="true"]`) has a
   distinct selected fill; `@media (prefers-reduced-motion: reduce)` removes
   transition and animation timing; a shared `input, select, textarea` rule
   sets min-height >= 44px. Every `<button>` and `<a>` in `Dashboard.tsx`
   carries a `.btn` class (no `#2da44e` inline control colors), and every
   `aria-pressed` segmented control carries `.btn-segmented`.
2. **P6-AC-2 (refined):** At 412x915 every visible interactive control
   (button, link, input, select, textarea, role=button/checkbox/tab, summary)
   has an effective target >= 44x44 CSS px, or its wrapping/associated label
   is >= 44x44, in the default dashboard, day-entry actions, Edit form,
   Favorites & Recent, Photo, Barcode, Preview & Confirm and Correct with AI
   panels; the page has no horizontal overflow.
3. **P6-AC-3 (refined):** While in flight, each listed control is `disabled`,
   has `aria-busy="true"`, and shows a visible busy label different from its
   idle text or a spinner element (`[data-spinner]`, `.spinner` or
   `[role="progressbar"]`); the Voice recording section sets
   `aria-busy="true"` with a busy label/spinner while transcribing. A
   synchronous double tap produces exactly one request/one saved entry for
   Estimate, Confirm & Save, Add entry, Re-log (server-action POST count 1),
   barcode lookup, Analyze photo, Correct and Retry transcription; Delete,
   Undo and Save to Favorites expose busy/disabled states. Idle accessible
   names used by existing e2e tests stay unchanged; only busy labels change
   while in flight.
4. **P6-AC-4 (refined):** Estimate is disabled when the trimmed meal
   description is empty and while estimating. Manual Add and Edit validate on
   submit (not by silently blocking submission), show an inline `role="alert"`
   error for invalid/missing fields or server failures, preserve inputs and
   never lose saved/optimistic state; other forms keep their inline
   `role="alert"` errors.
5. **P6-AC-5 (refined):** After Estimate succeeds, Preview & Confirm is
   scrolled into view (its top inside the phone viewport) and receives focus
   (focus inside the section/heading); opening Correct with AI likewise
   scrolls and focuses its panel. Cancel and Retry work via keyboard
   (focus + Enter).
6. **P6-AC-6 (refined):** A persistent `aria-live="polite"` status region
   announces busy (e.g. estimating), success (preview/ready/complete/done) and
   error (fail/error/could not/unable/try again) outcomes. The fixed bottom
   composer carries the `.composer` class and publishes its dynamic height as
   `--composer-height`; the Undo toast carries `.toast` and is positioned with
   `bottom: calc(...var(--composer-height)...)` so at 412x915 the toast bottom
   is above the composer top, stays inside the viewport and its Undo button is
   clickable.
7. **P6-AC-7 (refined):** `package.json` runtime `dependencies` stay exactly
   `barcode-detector`, `next`, `react`, `react-dom` (no new runtime
   dependency), `supabase/migrations` stay at `0001`–`0004`, the
   `gate`/`test:e2e`/`audit:secrets`/`test:perf` scripts remain wired, and
   existing Phase 1–5 tests/e2e remain green without weakening.

### Phase 7 acceptance criteria (planned 2026-12-23 at `/plan`)

1. **P7-AC-1 (Server-rendered first day; P7-T1/T2):** `src/app/page.tsx`
   loads the authenticated initial dashboard data (day and trends/payload)
   on the server and passes it to the dashboard, so the first HTML response
   contains the calorie summary, targets and today's entries when present.
   There is no initial `Loading…`/blank screen and no duplicate client
   `getDay`/`getTrendsView` request on first mount for the initial date.
2. **P7-AC-2 (Shared reads and parallel fetches; P7-T2):** A server data
   layer resolves settings, target snapshots, entries and related data once
   per request and reuses them across day, trends and gamification; repeated
   identical store calls in one request are eliminated and independent reads
   run concurrently. A counted fake persistence backend shows each required
   source operation called at most once per dashboard/day request.
3. **P7-AC-3 (Writes return updated data; P7-T2/T3):** Every dashboard
   mutation used after logging, editing, scaling, deleting/undoing, re-logging,
   confirming AI entries/corrections, goals, weight and settings returns the
   updated day and trends snapshot (or combined dashboard payload) for the
   affected date in the same response. The client no longer calls
   `getDay`/`getTrendsView` after a write.
4. **P7-AC-4 (One-request Add/Re-log/Confirm; P7-T3):** Adding a manual entry,
   saving a multi-item submission, confirming AI entries, re-logging a
   favorite/pantry/recent meal, editing and deleting each complete with one
   client mutation request and no follow-up reload requests; the new/updated
   data is visible from that response. Network traces assert one request for
   Add entry end-to-end.
5. **P7-AC-5 (Batch inserts and snapshot reuse; P7-T2):** Multi-item
   submissions insert their entries in one batch (or equivalent bounded
   batch operation) and resolve/materialise the day's target snapshot once
   per submission/date rather than per item; partial failure still leaves no
   orphan entries/group (existing cleanup semantics preserved). Counted store
   operations are independent of item count for snapshot checks.
6. **P7-AC-6 (Optimistic add and re-log; P7-T3):** Adding and re-logging show
   the new row immediately with a pending/busy indicator before the server
   answers; on success the canonical row replaces it, on failure the pending
   row is rolled back and the error/input is preserved. Double-tap protection
   still allows at most one save, and amounts/totals update optimistically then
   reconcile.
7. **P7-AC-7 (Per-date client cache; P7-T3):** Day views are cached in client
   memory by date and reused when navigating back to a visited date, then
   kept consistent by every write response; switching dates does not trigger
   a full dashboard re-fetch for already-cached data.
8. **P7-AC-8 (Regression and validation; P7-T4):** `npm run gate`,
   `npm run test:e2e`, `npm run audit:secrets` and `npm run test:perf` pass;
   existing persistence/PostgREST semantics remain intact, with no live/cloud
   claims recorded as passed.

### Phase 7 acceptance criteria (refined 2026-12-24 at `/acceptance`)

The planned criteria above remain in force. Acceptance tests
(`tests/phase7-server-render.test.mjs`, `tests/phase7-server-data.test.mjs`,
`e2e/phase7.spec.ts`) pin these precise, non-contradictory contracts (full
detail in `TASKS.md`, "Phase 7 acceptance contract (2026-12-24)"):

1. **P7-AC-1 (refined):** After validating the session, `src/app/page.tsx`
   computes the server local date and calls `loadDashboardData` from
   `@/lib/dashboard-data`, passing `initialDate`, `initialDay` and
   `initialTrends` to `<Dashboard>`. `Dashboard` hydrates its `date`/`day`/
   `trends` state from those props. With JavaScript disabled the first HTML
   response contains the dashboard heading, calorie summary/macros, target
   kcal and today's entries, with no `Loading…` empty screen; an initial
   `page.goto("/")` for an authenticated session issues zero server-action
   POSTs (no duplicate `getDay`/`getTrendsView` mount fetch).
2. **P7-AC-2 (refined):** `src/lib/dashboard-data.ts` exports
   `loadDashboardData(input)` (`{ localDate, deviceToday?, backend?, env? }`)
   returning `{ day, trends }` with the existing `DayView`/trends shape
   (`day` has date, entries, target, public settings without `passcodeHash`,
   aiConfigSummary, gamification; `trends` has series7, series30,
   weightCheckIns, weightTrend, autoRecalcTdee). One invocation calls each
   required backend read at most once (`getSettings` exactly once;
   `listEntries(localDate)` exactly once; target resolved via
   `resolveStoredTarget`/`currentTarget`; `listAllEntries`, `listSnapshots`,
   `listWeightCheckIns` at most once), uses at most 8 backend operations,
   overlaps independent reads concurrently (max in-flight >= 2 with a delayed
   counted fake backend), and re-reads per request (no cross-request stale
   cache).
3. **P7-AC-3 (refined):** `src/lib/dashboard-data.ts` exports
   `DashboardSnapshot` (containing `day` and `trends`) and
   `DashboardMutationResult` (extending/including it). Every dashboard
   mutation server action (`addManualEntry`, `addManualEntries`,
   `confirmAiEntries`, `confirmEntryCorrection`, `savePantryItemAction`,
   `saveAiSettings`, `editEntry`, `scaleEntryByGrams`,
   `scaleEntryByMultiplier`, `deleteEntry`, `undoDeleteEntry`,
   `saveFoodDefaults`, `saveTheme`, `applyGoal`, `overrideGoal`,
   `saveEntryToFavorites`, `saveGroupToFavorites`, `saveFavoriteMealAction`,
   `deleteFavoriteMealAction`, `deletePantryItemAction`, `relogPantryItem`,
   `relogFavoriteMeal`, `relogRecentMeal`, `logWeightCheckIn`,
   `deleteWeightCheckInAction`, `saveAutoRecalcTdee`) is declared as
   `Promise<DashboardMutationResult<...>>` and its response body contains the
   updated day + trends payload (`series7`, `weightTrend`, `gamification`).
   The client does not issue follow-up `getDay`/`getTrendsView` reloads after
   any mutation.
4. **P7-AC-4 (refined):** Add manual entry, multi-item add, Confirm AI
   entries, Re-log Pantry/Favorite/Recent, Edit, Scale, Delete and Undo each
   complete with exactly one client server-action POST (plus no immediate
   follow-up reload requests; 250–300ms settle window), and the new/updated
   data is visible from that response. Estimate remains a separate
   `/api/ai/estimate` route call before Confirm.
5. **P7-AC-5 (refined):** For multi-item `createEntriesSubmission`, the
   PostgREST backend creates the group once and inserts all entries in one
   `POST /rest/v1/entries` with a JSON array body of all items (one insert
   request regardless of count). Target snapshot resolution/materialisation
   for a submission/date performs at most one GET + one POST (2 operations)
   and the operation count is identical for 1-item and 4-item submissions.
   Partial failure on the batched insert rejects, deletes entries by
   `group_id` and the `entry_groups` row, and leaves zero orphan rows; the
   in-memory backend preserves shared `groupId` and one snapshot per date.
6. **P7-AC-6 (refined):** While an Add (single/multi) or Re-log mutation is
   in flight, the day entries region immediately renders an optimistic row
   marked `data-pending="true"` containing the item name/kcal and a
   pending/busy indicator (`aria-busy="true"`, spinner, or pending/adding/
   re-log text), and the calorie hero total includes the pending kcal. A
   synchronous double tap on Add or Re-log still sends one mutation request.
   On success the pending row disappears, the canonical row appears once and
   totals reconcile without double counting. On failure the pending row is
   removed, an inline `role="alert"` error is shown, manual Add inputs
   (name/kcal) are preserved, Re-log shows the panel alert, and totals return
   to their previous value.
7. **P7-AC-7 (refined):** Client day/trends state is cached in memory by
   date, seeded from the server-rendered initial day, and updated from every
   write response. The first visit to an uncached date loads data (>0
   server-action requests); navigating back to a cached date (including the
   initial date and a date loaded earlier) shows its entries immediately and
   triggers zero server-action POSTs. After adding an entry on a cached date,
   switching away and back still triggers zero reloads and shows both the
   original and newly added entries from the updated cache.
8. **P7-AC-8 (refined):** `package.json` runtime dependencies stay exactly
   `barcode-detector`, `next`, `react`, `react-dom`; `supabase/migrations`
   stay `0001`–`0004`; `gate`/`test:e2e`/`audit:secrets`/`test:perf` stay
   wired; existing Phase 1–5 persistence, PostgREST contracts and suites
   remain green without weakening. Manual validation: physical S26 Plus /
   real-browser spot-check of optimistic pending-row feel stays deferred in
   `RELEASE_CHECKLIST.md` and is never recorded as passed here.

### Phase 8 acceptance criteria (refined 2026-12-24 at `/acceptance`)

1. **P8-AC-1 (Range-limited history queries; P8-T1):** The persistence
   backend exposes `listEntriesInRange(startDate, endDate)` and
   `listSnapshotsInRange(startDate, endDate)` (both reusable from
   `src/lib/store.ts`) implemented for the in-memory and PostgREST backends.
   Ranges are inclusive `[startDate, endDate]`; entries exclude soft-deleted
   rows and are sorted by `localDate` then `createdAt`; snapshots are sorted
   by `date`. PostgREST sends `local_date=gte.<start>` and
   `local_date=lte.<end>` filters (entries also `deleted_at=is.null`) and
   returns only range rows (a 420-day fake-history payload is <=30 rows, never
   420). `src/lib/dashboard-data.ts` exports `loadTrendsData(input)` (reused
   by `getTrendsView`, which no longer calls `listAllEntries`/`listSnapshots`)
   and `loadDashboardData`/`loadTrendsData` read entries and snapshots only
   for the anchor 30-day range `[anchor-29, anchor]` (series7 is the 7-day
   subset), never `listAllEntries` or full-history `listSnapshots`, and
   produce `series7`/`series30` identical to the Phase 4 golden calculation
   for in-range data with older out-of-range history excluded.
2. **P8-AC-2 (Lightweight daily totals/streak and bounded recents;
   P8-T1):** `listDailyLogTotals()` (memory + PostgREST) returns one
   lightweight `{ localDate, kcal }` aggregate per active logged day, sorted
   ascending; PostgREST uses `select=local_date,kcal` with
   `deleted_at=is.null` (no full `FoodEntry` payload). `computeGamification`
   accepts either existing `entries` or lightweight `dailyTotals` and produces
   the exact same streak, weekly target-hit dots and badges. The documented
   cap `RECENT_ENTRIES_CAP = 100` is exported from `src/lib/persistence.ts`
   (and store) and `listRecentEntries(limit?)` returns at most the cap (and
   the requested smaller limit) of newest active entries ordered by
   `localDate` desc then `createdAt` desc; PostgREST sends
   `deleted_at=is.null`, `order=local_date.desc,created_at.desc` and
   `limit<=100`. `getFavoritesAndRecents` and `relogRecentMeal` derive/resolve
   recent meals from `listRecentEntries`, not `listAllEntries`, preserving
   `deriveRecentMeals` top-recent outputs from full history for recent data.
3. **P8-AC-3 (Safe date navigation; P8-T2):** An uncached date load (existing
   `getDay` + `getTrendsView` server-action pair, serialized by Next's action
   queue) immediately updates the date label and renders a synced loading
   state in the day entries region (`aria-label="Entries for the day"`):
   `aria-busy="true"`, a visible loading/skeleton marker carrying
   `data-day-loading="true"` or `data-day-skeleton="true"`, old date entries
   removed while loading, and an accessible `[aria-live]`/`role="status"`
   announcement containing "Loading". A request sequence or AbortController
   guard ensures only the latest selection generation may render: a delayed
   stale wave (captured before a concurrent write, or an earlier rapid
   Prev/Next/Today selection) is ignored while the newer wave is still
   loading (day region stays in loading state, stale rows do not render) and
   after the fresh wave renders the stale response can never overwrite the
   newer date/data.
4. **P8-AC-4 (Bounded scaling; P8-T2/T3):** With a 420-logged-day PostgREST
   fixture, `loadDashboardData` and a date change stay at <=10 backend
   operations and the operation count equals the 10-logged-day fixture
   (constant, not linear). Full-entry GET payloads carry no unbounded
   history (no `listAllEntries`-style query; day + 30-day range full-entry
   rows <=40, every range entries payload <=30 rows); snapshot reads are 1-2
   range-filtered windows each <=30 days / <=30 rows with total <=37 rows;
   daily totals are the only 420-row payload and contain only
   `local_date,kcal` columns; `listRecentEntries` sends `limit<=100` and
   transfers <=100 rows. `series7`, `series30` and `gamification` (including
   consecutive 420-day streak, badges and weekly dots) deep-equal the Phase 4
   golden calculation from full history, and the day view returns the anchor
   day's exact entries.
5. **P8-AC-5 (Regression and validation; P8-T3):** Phase 8 unit/structural
   tests live in `tests/phase8-history-queries.test.mjs`,
   `tests/phase8-scaling.test.mjs` plus `tests/phase8-helpers.mjs`; e2e lives
   in `e2e/phase8.spec.ts` under the `phase8` Playwright project (dev port
   `3108`, `NEXT_DIST_DIR=.next-e2e/phase8`, tsconfig type paths added).
   Runtime `dependencies` stay exactly `barcode-detector`, `next`, `react`,
   `react-dom`; `supabase/migrations` stay `0001`–`0004`; `gate`,
   `test:e2e`, `audit:secrets`, `test:perf` and `test` stay wired; existing
   Phase 1–7 suites/contracts stay green without weakening. Implementer runs
   `npm run gate`, `npm run test:e2e`, `npm run audit:secrets` and
   `npm run test:perf` and records evidence in `TASKS.md`; live/cloud checks
   and physical S26 Plus checks remain user-executed and are never recorded
   as passed here.

### Phase 9 acceptance criteria (planned 2026-12-23 at `/plan`)

1. **P9-AC-1 (Daily flow first; P9-T1):** In the rendered dashboard DOM at a
   phone viewport, today's entries section appears directly after the calorie
   hero/macros summary (before History & Trends, TDEE calculator, Settings and
   manual/secondary panels), so the primary logging loop is visible first.
   History & Trends, TDEE calculator and Settings are collapsed by default
   (accessible disclosure controls with `aria-expanded`/state), reducing the
   pre-entry page height; expanding them restores full existing functions.
2. **P9-AC-2 (Bottom bar hierarchy; P9-T1):** The fixed bottom composer keeps
   Manual as a secondary link, Estimate as the primary action, and
   Photo/Barcode/Voice as consistent secondary controls in one non-wrapping
   row at 360px and 412px widths with >=44px touch targets and no horizontal
   overflow; Voice no longer wraps to its own line.
3. **P9-AC-3 (Selected segmented controls; P9-T2):** The 7/30-day window
   toggle and Label/Meal-photo mode use filled segmented controls/pills with
   an obvious selected state (not only bold text), exposing
   `aria-pressed`/radio semantics and keyboard operation; selected styling is
   visible in light, dark and AMOLED themes.
4. **P9-AC-4 (Added/deleted feedback; P9-T2):** A newly added/re-logged/
   confirmed entry is briefly highlighted (or marked as new) and announced as
   added; optimistic pending rows are distinguishable; highlight respects
   reduced motion. The Undo toast sits above the fixed composer without
   overlapping it at phone sizes and remains clickable.
5. **P9-AC-5 (Accessibility sweep; P9-T2):** Interactive controls have
   accessible names, visible `:focus-visible` rings, 44px effective touch
   targets, and busy/error/status announcements; keyboard order covers the
   main logging flow; no horizontal overflow at 360px/412px viewports.
6. **P9-AC-6 (Regression and validation; P9-T1/T2):** Existing daily flows
   (Preview & Confirm, correction, favorites, export, history, TDEE,
   settings, undo) remain functional in collapsed/expanded layouts; `npm run
   gate`, `npm run test:e2e`, `npm run audit:secrets` and `npm run test:perf`
   pass.

### Phase 9 acceptance criteria (refined 2026-12-24 at `/acceptance`)

The planned criteria above remain in force. Acceptance tests
(`tests/phase9-layout-controls.test.mjs`, `e2e/phase9.spec.ts`) pin these
precise, non-contradictory contracts (full detail in `TASKS.md`, "Phase 9
acceptance contract (2026-12-24)"):

1. **P9-AC-1 (refined):** In the rendered dashboard DOM at a phone viewport,
   the entries region (`section[aria-label="Entries for the day"]`) is the
   first section after the calorie hero/macros section: no `<section>`,
   heading, `<form>`, button, link, input, select, textarea or nav element
   renders between them, and entries precede Manual entry, Favorites &
   Recent, History & Trends, TDEE calculator and Settings. History & Trends,
   TDEE calculator and Settings each have an accessible disclosure button
   (accessible names `History & Trends`, `TDEE calculator…`, `Settings`) with
   `aria-expanded="false"` and `aria-controls` pointing to an existing hidden
   panel element while collapsed; their charts/controls are not visible by
   default. Keyboard Enter/Space toggles each disclosure, expanded panels
   restore the full existing controls (chart, Calculate, My Food Defaults,
   Theme), and the fully expanded page scroll height is at least 100px taller
   than the collapsed default.
2. **P9-AC-2 (refined):** The fixed `.composer` contains a `.composer-actions`
   flex row (`flex-wrap: nowrap`) with the five controls in left-to-right DOM
   order: Manual (`<a href="#manual-entry" class="btn btn-secondary">`),
   Estimate (`btn btn-primary`), Photo, Barcode and Voice (all consistent
   `btn btn-secondary`). At 360x800 and 412x915 their centres align on one row
   (<=4px spread), each target is >=44x44px, labels use `white-space: nowrap`,
   Voice shares the Photo/Barcode row, all boxes stay inside the viewport,
   the page has no horizontal overflow, and `main` bottom padding is at least
   the composer height + 12px. Photo/Barcode/Voice keep identical class sets;
   the `Force web search` toggle remains inside `.composer`; `globals.css`
   defines `.composer-actions` and `.composer-actions .btn` nowrap labels.
3. **P9-AC-3 (refined):** The 7/30-day buttons and Label/Meal-photo buttons
   keep `aria-pressed` button semantics and are each wrapped in a
   `.segmented-group` container with `role="group"` and a non-empty
   accessible label. Selected/unselected pills are operable by keyboard
   (Space/Enter toggles selection) and show a filled, non-transparent
   background distinct from the unselected pill (contrast >=1.5) with
   selected text contrast >=3 in light, dark and system-dark/AMOLED
   (`prefers-color-scheme: dark`) contexts; selected state is not conveyed by
   bold text alone.
4. **P9-AC-4 (refined):** A newly added (manual), confirmed (Preview &
   Confirm) or re-logged canonical entry card carries
   `data-entry-new="true"` (or `.entry-new`) immediately after it appears,
   has a visible highlight (motion and/or a static background/border/
   box-shadow/outline distinct from a normal entry), clears the marker within
   6 seconds, and writes a polite live-region message containing "added"
   (case-insensitive). Optimistic pending rows keep `data-pending="true"`,
   `aria-busy="true"` and a visible pending indicator (spinner/busy label or
   opacity < 1). Under `prefers-reduced-motion: reduce`, the highlight has no
   animation/transition timing (<=0.01s/none) but retains a static visual
   cue; `globals.css` defines the highlight static cue + transition/animation
   and disables motion for the highlight selector in the reduced-motion
   media block. The `.toast` Undo toast sits above the fixed composer without
   overlapping at 360x800 and 412x915, stays in the viewport and its Undo
   button remains clickable.
5. **P9-AC-5 (refined):** At 360x800 and 412x915, across the default
   dashboard, expanded History/TDEE/Settings, Favorites & Recent, Photo,
   Barcode, day-entry actions, Edit form, Preview & Confirm and Correct with
   AI: every visible interactive control has a non-empty accessible name
   (label/aria-label/aria-labelledby/text; placeholder alone is not accepted),
   an effective >=44x44px touch target (or >=44x44 label), and the page has
   no horizontal overflow. No positive `tabindex` exists; Tab order reaches
   the main logging flow controls (Meal description, Estimate, Manual, Photo,
   Barcode, Voice, Manual entry Name/Add entry) and the three disclosure
   triggers without a focus trap; every keyboard-focused interactive control
   draws a visible `:focus-visible` ring (explicit outline >=2px or non-empty
   box-shadow; `globals.css` covers `input`, `select` and `textarea` in
   addition to `.btn`). Busy states expose disabled + `aria-busy="true"` and
   a polite live busy message (including manual Add), errors show
   `role="alert"` plus a live error message, and successful adds announce
   "added".
6. **P9-AC-6 (refined):** `tests/phase9-layout-controls.test.mjs` and
   `e2e/phase9.spec.ts` encode the contracts above; `e2e/phase9.spec.ts` runs
   under the `phase9` Playwright project (dev port `3109`,
   `NEXT_DIST_DIR=.next-e2e/phase9`, tsconfig type paths added). Collapsed
   layout flows (Preview & Confirm, correction, Favorites save/re-log, Undo)
   and expanded layout flows (History & Trends 7/30 chart + CSV/JSON export,
   TDEE Calculate + Set as my daily goal, Settings save) remain functional
   with the three disclosures present. Runtime `dependencies` stay exactly
   `barcode-detector`, `next`, `react`, `react-dom`; `supabase/migrations`
   stay `0001`–`0004`; `gate`/`test:e2e`/`audit:secrets`/`test:perf`/`test`
   stay wired; manual physical/theme/device checks remain deferred in
   `TASKS.md` and are never recorded as passed here.

### Phase 10 acceptance criteria (planned 2026-12-23 at `/plan`)

1. **P10-AC-1 (Lazy barcode bundle; P10-T1):** The barcode decoder library
   (`barcode-detector`/zxing data) is dynamically imported only when the
   Barcode panel is opened or barcode scanning/lookup is actually used; it is
   absent from initial dashboard/first-load JavaScript chunks. A production
   build measurement shows initial decoded client JS is reduced by at least
   100 KB from the 576 KB baseline (target <= 476 KB decoded), with the actual
   before/after number recorded in `TASKS.md`; barcode lookup/camera still
   works.
2. **P10-AC-2 (Composer isolation; P10-T2):** The meal composer (Meal
   description, Force web search/Estimate and bottom-bar input controls) is
   its own component owning its text/toggle state; typing in the composer
   rerenders only the composer subtree, not the entries list, History &
   Trends, TDEE calculator or Settings. A checked render-isolation test (or
   equivalent structural + browser instrumented test) proves dashboard
   sections do not rerender on each keystroke.
3. **P10-AC-3 (Voice timer isolation; P10-T2):** The recording timer state and
   interval live inside the voice recording panel/component; timer ticks
   update only the timer display and do not rerender the dashboard/entries/
   history/settings. The interval is still cleaned up on stop/unmount.
4. **P10-AC-4 (Section splitting and memoization; P10-T3):** History & Trends,
   TDEE calculator and Settings are split into smaller components and isolated
   from unrelated form/composer/timer state (memoization or state placement)
   so unrelated input changes do not rerender them; their behavior and data
   outputs remain unchanged.
5. **P10-AC-5 (Final evidence; P10-T4):** `npm run gate`, `npm run test:e2e`,
   `npm run audit:secrets`, `npm run test:perf` and a production build pass;
   `TASKS.md` records Phase 6–10 validation/perf measurements (including
   initial JS size, barcode chunk lazy-loading, render isolation, server-render
   and query-operation evidence) and any README/RELEASE_CHECKLIST updates;
   no deferred live/device check is claimed as passed.

### Phase 10 acceptance criteria (refined 2026-12-24)

1. **P10-AC-1 (Lazy barcode decoder bundle; P10-T1):** No static import path
   from `src/app/page.tsx`/`src/app/layout.tsx` (or Dashboard) may reach
   `src/lib/barcode/decoder.ts`, `barcode-detector`, or `zxing`; the decoder
   must be reached through a dynamic `import()` triggered by the Barcode UI
   (panel open or scan/decode). Initial dashboard/first-load script responses
   and route chunks must contain no `barcode-detector`/`zxing`/`BarcodeDetector`
   signatures, and a separate non-initial lazy chunk must contain the decoder.
   Measurement contract: production `next build`, then
   `.next/diagnostics/route-bundle-stats.json` route `/`
   `firstLoadUncompressedJsBytes` (decoded JS bytes, KiB = bytes/1024) must be
   `<= 476 KiB` (`487,424` bytes) and at least `100 KiB` below the `576 KiB`
   (`589,824` bytes) baseline; the actual before/after numbers must be
   recorded in `TASKS.md` as `Initial decoded client JS (before): 576 KB` and
   `Initial decoded client JS (after): <measured> KB`. Existing barcode manual
   lookup, upload decode, and camera preview/reset behavior remain working.
2. **P10-AC-2 (Composer isolation; P10-T2):** `src/app/MealComposer.tsx`
   exports a component named `MealComposer` that owns the `mealText` and
   `forceWebSearch` `useState` hooks and renders the fixed `.composer` bar
   (Meal description textarea, Force web search checkbox, Manual link, and
   Estimate/Photo/Barcode/Voice buttons). `Dashboard.tsx` must not contain the
   composer's text/toggle state or inline composer markup; it imports/renders
   `MealComposer`. Browser CDP function-coverage instrumentation proves that
   typing in Meal description (multiple keystrokes) and toggling Force web
   search executes `MealComposer` while `Dashboard`, entries (`EntryRow`),
   `ManualEntryForm`, `HistoryTrendsSection`, `TdeeCalculator` and
   `SettingsPanel` execute zero times; control state/values still update.
3. **P10-AC-3 (Voice timer isolation; P10-T2):** `src/app/VoiceRecordingPanel.tsx`
   exports a component named `VoiceRecordingPanel` that owns the recording
   elapsed-timer state and its `setInterval`/`clearInterval` (~4Hz) timer,
   renders the existing `Voice recording` section (`Recording… Ns / 60s`,
   `Stop recording`, retry/error states), and clears the interval on stop and
   unmount via a `useEffect` cleanup returning `clearInterval(...)`.
   `Dashboard.tsx` must contain no `setInterval`, elapsed-timer state, or
   voice timer ref. CDP coverage during timer ticks proves
   `VoiceRecordingPanel` executes while `Dashboard`, entries, ManualEntryForm,
   History & Trends, TDEE and Settings execute zero times; the display
   advances; after Stop recording the timer interval is cleared (tracked
   `setInterval`/`clearInterval` IDs return to baseline) and the timer text
   disappears.
4. **P10-AC-4 (Section splitting and memoization; P10-T3):** History & Trends,
   TDEE calculator and Settings are extracted from `Dashboard.tsx` into
   dedicated modules `src/app/HistoryTrendsSection.tsx`,
   `src/app/TdeeCalculator.tsx`, and `src/app/SettingsPanel.tsx` exporting
   memoized components named `HistoryTrendsSection`, `TdeeCalculator`, and
   `SettingsPanel` (React `memo`/`React.memo`, function names preserved), each
   retaining its existing panel id (`history-trends-panel`, `tdee-panel`,
   `settings-panel`) and all current controls/data behavior. Dashboard imports
   and renders them without their inline markup/definitions. While all three
   are expanded, editing Preview & Confirm form fields must execute zero times
   in `HistoryTrendsSection`, `TdeeCalculator`, and `SettingsPanel` (stable
   props/state placement/memoization), and existing Phase 1–9 flows for
   7/30-day charts/export/weight/TDEE goals/override/Settings remain green
   without weakened assertions.
5. **P10-AC-5 (Final evidence, docs and validation; P10-T4):** Phase 10
   checks live in `tests/phase10-bundle.test.mjs`,
   `tests/phase10-render-isolation.test.mjs`,
   `tests/phase10-evidence.test.mjs`, and `e2e/phase10.spec.ts` (Playwright
   project `phase10`, port `3110`, `NEXT_DIST_DIR=.next-e2e/phase10`, tsconfig
   paths). `TASKS.md` adds a line-anchored implementation-validation heading
   (`Phase 10 implementation validation`) recording `P10-AC-1..P10-AC-5`,
   before/after JS measurements, lazy barcode chunk absence/presence, render
   isolation for composer/voice timer/split sections, Phase 6–10 evidence
   (gate, e2e, secrets, perf, production build/smoke, server-render and
   bounded query-operation evidence), all validation command results, and
   README/RELEASE_CHECKLIST updates. `README.md` gains a `## Phase 10` section
   covering lazy barcode decoder and render isolation; `RELEASE_CHECKLIST.md`
   references the Phase 10 test files. Runtime dependencies stay exactly
   `barcode-detector`, `next`, `react`, `react-dom`; migrations stay
   `0001`–`0004`; scripts stay wired. Deferred manual/live/device checks
   `P10-MV-1..P10-MV-4` are listed in `TASKS.md` under `Phase 10 manual
   validation` and are never recorded as passed.

### Phase 11 acceptance criteria (planned 2026-12-28 at `/spec` + `/plan`)

Global AC-1 to AC-35 above are unchanged. Phase 11 (RYA-88, `P11-T1` to
`P11-T5` in `TASKS.md`; decisions recorded in `ANSWERS.md` Q-021 on
2026-12-28) adds daily gym cardio tracking and is refined to the following
checkable criteria, encoded as red-by-design tests in
`tests/phase11-*.test.mjs` and `e2e/phase11.spec.ts` (criterion-to-test
mapping and contracts in `TASKS.md`):

1. **P11-AC-1 (Cardio calorie engine and presets; P11-T1):** A pure module
   `src/lib/cardio.ts` exports `calculateCardioKcal`,
   `resolveCardioPresets`, `DEFAULT_CARDIO_AGE_YEARS = 22`, and
   `DEFAULT_CARDIO_WEIGHT_KG = 85`. `calculateCardioKcal(input)` validates
   the machine-specific inputs and returns gross kcal rounded to the nearest
   whole integer (`Math.round`); invalid or missing required inputs throw an
   `Error` (never return `NaN`, negative, or `Infinity`). Required shared
   inputs: `machine` (`"bike"` | `"treadmill"`), finite positive
   `durationMin`, finite positive `ageYears`, finite positive `weightKg`.
   - **Treadmill (fast-walk ACSM walking equation):** requires finite
     `inclineDeg` in `[0, 15]` (degrees) and finite `speedKmh > 0`; optional
     `distanceKm` must be finite `> 0`. Let
     `grade = Math.tan(inclineDeg * Math.PI / 180)` and
     `v = distanceKm != null ? distanceKm * 1000 / durationMin : speedKmh * 1000 / 60`
     (m/min; entering distance uses distance-derived average speed).
     `VO2 = 3.5 + 0.1 * v + 1.8 * v * grade` mL/kg/min and
     `kcal = Math.round((VO2 * weightKg / 1000) * 5.0 * durationMin)` (gross,
     5 kcal per litre O2). Reference vectors at 85 kg, 30 min:
     5° / 4.8 km/h → 307 kcal; 0° / 4.8 km/h → 147 kcal; 5° / 4.8 km/h with
     `distanceKm = 2.2` → 285 kcal.
   - **Technogym bike (MET/level-based model):** requires integer
     `resistanceLevel` in `[1, 25]`; optional `cadenceRpm` must be finite
     `> 0`. Let `levelMet = 3.0 + 0.375 * (resistanceLevel - 1)` and
     `cadenceFactor = cadenceRpm == null ? 1 : Math.min(1.3, Math.max(0.7, cadenceRpm / 70))`;
     `MET = levelMet * cadenceFactor` and
     `kcal = Math.round(MET * 3.5 * weightKg / 200 * durationMin)` (gross).
     Reference vectors at 85 kg, 30 min: level 12, no cadence → 318 kcal;
     level 12, cadence 80 → 363 kcal; level 1 → 134 kcal; level 25 →
     536 kcal.
   - **Age handling:** `ageYears` is required, validated, edited and stored
     per session, but the selected standard gross equations depend on weight,
     duration and machine settings, not age; changing age alone leaves kcal
     unchanged (no invented age factor). `resolveCardioPresets(profile)`
     returns `{ ageYears, weightKg }` using `profile.ageYears` /
     `profile.weightKg` when each is finite and `> 0`, otherwise the defaults
     `22` years and `85` kg independently.

2. **P11-AC-2 (Cardio persistence and migration 0005; P11-T2):** Reversible
   SQL migrations `supabase/migrations/0005_phase11_up.sql` and
   `0005_phase11_down.sql` create and drop only `public.cardio_sessions`
   (`id uuid primary key`, `local_date date not null`, `created_at timestamptz
   not null default now()`, `machine text not null check (machine in ('bike',
   'treadmill'))`, `duration_min numeric not null check (duration_min > 0)`,
   `age_years numeric not null check (age_years > 0)`, `weight_kg numeric not
   null check (weight_kg > 0)`, `kcal numeric not null check (kcal >= 0)`,
   `resistance_level numeric check (resistance_level between 1 and 25)`,
   `cadence_rpm numeric check (cadence_rpm > 0)`, `incline_deg numeric check
   (incline_deg >= 0 and incline_deg <= 15)`, `speed_kmh numeric check
   (speed_kmh > 0)`, `distance_km numeric check (distance_km > 0)`, and an
   index on `local_date`). `PersistenceBackend`, the in-memory fallback and
   the PostgREST adapter implement `listCardioSessions(localDate)` (ordered
   by `createdAt` then `id`), `listAllCardioSessions()` (chronological),
   `createCardioSession(input)`, `updateCardioSession(id, input)` (preserves
   `id`, `localDate`, `createdAt`; returns `null` when missing) and
   `deleteCardioSession(id)` (returns `false` when missing); `src/lib/store.ts`
   exports the types and wrappers. Cardio inputs are validated and `kcal` is
   computed server-side via `calculateCardioKcal` (caller-supplied kcal is
   ignored); invalid or machine-mismatched inputs reject without saving;
   bike sessions require `resistanceLevel` and null treadmill fields, and
   treadmill sessions require `inclineDeg` + `speedKmh` and null bike fields.
   PostgREST maps `cardio_sessions` snake_case columns to camelCase
   `CardioSession` (`id`, `localDate`, `createdAt`, `machine`, `durationMin`,
   `ageYears`, `weightKg`, `kcal`, `resistanceLevel`, `cadenceRpm`,
   `inclineDeg`, `speedKmh`, `distanceKm`). This phase explicitly supersedes
   only the migration-file allowlist portions of the earlier "migrations stay
   0001–0004" guards: the six prior-phase guards
   (`tests/phase5-store-postgrest`, `phase6-controls`,
   `phase7-server-render`, `phase8-scaling`, `phase9-layout-controls`,
   `phase10-evidence`) are extended mechanically to expect the new
   `0005_phase11_up/down.sql` pair without weakening any other assertion;
   runtime dependencies remain exactly `barcode-detector`, `next`, `react`,
   `react-dom`.

3. **P11-AC-3 (Day view data and server actions; P11-T3):** `DayView` gains
   `cardioSessions: CardioSession[]` (the viewed date's sessions, ordered) and
   `cardioKcalTotal: number` (integer sum of that date's session `kcal`, `0`
   when none). `loadDashboardData` reads the viewed date's sessions alongside
   its existing reads (at most one cardio read per request; a backend missing
   `listCardioSessions` is treated as empty without issuing a call so existing
   Phase 7/8 test doubles and operation-count bounds stay green);
   `loadTrendsData`, 7/30-day series, daily log totals, streak, weekly dots,
   badges, XP and quests remain food-only. `src/app/actions.ts` adds
   session-guarded server actions `logCardioSession(input, deviceToday?)`,
   `editCardioSession(id, input, deviceToday?)` and
   `deleteCardioSessionAction(id, localDate?, deviceToday?)`: each validates,
   recomputes kcal server-side, persists, and returns a refreshed
   `DashboardMutationResult` (`day` + `trends` snapshot) with the affected
   date's updated `cardioSessions`/`cardioKcalTotal`; invalid input rejects or
   returns an error without mutating; multiple sessions per date, backdated
   `localDate`, editing/deleting past sessions and HTTP/action behavior follow
   existing patterns (`requireSession()`); cardio mutations never alter food
   entries, targets, settings, TDEE profile, streaks or gamification.

4. **P11-AC-4 (Gym cardio card UI; P11-T4):** The home dashboard renders a
   dedicated collapsible **Gym cardio** card directly below the day's food
   entries (`EntriesSection`) and before Favorites & Recent, History & Trends,
   Manual entry, TDEE and Settings. Its heading is an accessible disclosure
   button (`aria-expanded`, `aria-controls="gym-cardio-panel"`), collapsed by
   default, with an always-visible summary of the viewed date's total kcal
   and session count. Opening the panel shows a machine chooser
   (`Technogym bike` / `Treadmill`) and uniquely labelled numeric fields:
   `Cardio age (years)`, `Cardio weight (kg)`, `Duration (minutes)`, plus
   bike `Resistance level (1–25)` / `Cadence (RPM, optional)` or treadmill
   `Incline (degrees)` / `Speed (km/h)` / `Distance (km, optional)`. Age and
   weight initial values come from the viewed day's saved
   `settings.tdeeProfile` when present (`resolveCardioPresets`), otherwise
   22 years / 85 kg; the fields are editable, apply only to the current form
   or session, and never change the TDEE profile or settings; the form
   re-seeds from the presets after a successful add or date change, while
   editing an existing session loads that session's stored age/weight and
   settings. Valid input immediately displays the live computed estimate
   (`Estimated burn: N kcal`, matching `calculateCardioKcal`) with no network
   call; incomplete/invalid input shows an accessible inline `role="alert"`
   error and disables submit; `Log session` is disabled while busy (no
   double-submit), announces success via the existing `aria-live` status
   region, saves on the viewed `localDate`, updates the list/total/hero
   immediately and resets the form. Saved sessions render chronologically
   with machine, duration, machine settings, age/weight, kcal and time, plus
   `Edit` (loads the form; `Save changes` updates the same session id and
   recomputes kcal; `Cancel` exits edit mode) and `Delete` (removes the
   session and updates totals); multiple sessions per date are supported and
   date navigation shows that date's sessions and total. The card follows the
   existing control/token system, is keyboard operable, has effective touch
   targets `>= 44px`, and has no horizontal overflow at 360x800 or 412x915.

5. **P11-AC-5 (Hero Burned/Net and isolation from food/gamification;
   P11-T4):** When the viewed date has cardio kcal `> 0`, the calorie hero
   shows `Burned: N kcal` and `Net: M kcal` where `M` is the food kcal total
   minus cardio kcal (rounded with `r0`, and allowed to be negative); when
   cardio kcal is `0`, existing hero markup and behavior are unchanged.
   The calorie ring/percentage/colour/status chip and macro bars continue to
   use food totals versus the unchanged target only; cardio kcal is never
   added to food entries, daily log totals, target snapshots, TDEE profile or
   calculator, streak, weekly target-hit dots, badges, XP/quests or 7/30-day
   calorie series. Adding, editing or deleting a session updates the hero
   Burned/Net figures immediately from the refreshed snapshot, including the
   server-rendered initial dashboard data.

6. **P11-AC-6 (Backdating, CSV/JSON export and docs; P11-T5):**
   `buildJsonExport` accepts optional `cardioSessions` (default `[]`) and
   `/api/export?format=json` loads all sessions and includes a chronological
   `cardioSessions` array with the stored session fields while preserving
   `schemaVersion: 1`, all existing export fields, unit metadata, and secret
   exclusions. `buildCsvExport(entries, cardioSessions = [])` and
   `/api/export?format=csv` remain compatible with the existing 12-column
   contract when no cardio sessions exist (identical header and rows); when at
   least one cardio session exists, the header appends
   `record_type,machine,duration_min,age_years,weight_kg,resistance_level,cadence_rpm,incline_deg,speed_kmh,distance_km`,
   food rows append `food` plus empty cardio cells, and cardio rows use
   `record_type=cardio`, blank food-only fields, `name` `"Cardio: treadmill"`
   or `"Cardio: Technogym bike"`, the session `kcal`, and the cardio values in
   the appended columns; rows are ordered chronologically by `local_date` then
   `created_at` with RFC-4180 escaping; attachment/no-store/auth behavior is
   unchanged. Cardio follows the viewed date and backdating (cardio actions
   and export) while 7/30-day history charts stay food-only. `README.md` gains
   a Phase 11 section (cardio models/formulas, presets, migration 0005
   apply/rollback, net display, export behavior) and `RELEASE_CHECKLIST.md`
   references the Phase 11 tests/migration manual check; existing docs guards
   stay green.

7. **P11-AC-7 (Validation evidence and rollback; P11-T5):** Phase 11 checks
   live in `tests/phase11-*.test.mjs` and `e2e/phase11.spec.ts` (Playwright
   project `phase11` on port `3111`, `NEXT_DIST_DIR=.next-e2e/phase11`);
   `npm run gate` (lint, typecheck, full unit/acceptance suite, production
   build), `npm run test:e2e`, `npm run audit:secrets` and `npm run test:perf`
   pass; production build smoke passes; runtime dependencies stay unchanged.
   `TASKS.md` adds `Phase 11 implementation validation` recording the
   `P11-AC-1..P11-AC-7` evidence, commands and results, and
   `Phase 11 manual validation` listing deferred user-executed checks
   `P11-MV-1..P11-MV-3` (live Supabase apply/rollback of 0005, physical phone
   check, optional Technogym readout comparison) which are never recorded as
   passed. Rollback is documented: `0005_phase11_down.sql` drops only
   `cardio_sessions` and app rollback promotes the previous deployment/reverts
   the Phase 11 commits. No push, PR, merge or deploy occurs without explicit
   Board approval.

## In scope

- Installable mobile-first PWA on the S26 Plus home screen; Firefox Android
  primary, Chrome and Brave compatible.
- Calorie-first home screen (hero + macros), chronological day list,
  grouped meal cards, date navigation and backdating.
- Five input methods: natural-language text, manual numeric entry, photo
  (label + meal, multi-photo + note), barcode, voice (in-app recording +
  server transcription).
- AI estimation behind an OpenAI-compatible client (OpenCode Go primary,
  OpenRouter fallback), automatic/selective Tavily + Firecrawl web search,
  Preview & Confirm, assumption notes, natural-language correction.
- Editing: inline manual edit, grams-first scaling with unit/multiplier
  fallback, delete + Undo, Favorites/Recent one-tap re-logging.
- History: 7-day and 30-day charts/averages, weight log with trend,
  historical target preservation, CSV/JSON export.
- Daily gym cardio area ("Gym cardio" card below the day's food entries):
  multiple Technogym bike (resistance level 1–25, optional cadence RPM) and
  treadmill (incline 0–15 degrees, speed km/h, optional distance km) sessions
  per day with age/weight presets seeded from the TDEE profile (defaults 22
  years / 85 kg), editable/session-only, live automatic gross calorie
  estimates, edit/delete, backdating, hero Burned/Net figures, and inclusion
  in CSV/JSON export.
- Metric-only TDEE calculator at full `tdeecalculator.net` parity, one-tap
  goal setting, manual target override.
- Single-user passcode/password login with long-lived secure cookie;
  server-side-only secrets; $0/month free-tier hosting/database.
- System-theme-following UI with manual toggle, AMOLED true-black mode,
  bottom thumb-zone input bar, streaks/calendar dots/milestone badges.

## Out of scope

- Native Android app / APK or any Android SDK build and sideloading flow.
- Telegram/Discord bot or any second companion surface (dashboard included).
- Local-only browser-storage persistence (no cloud database).
- Samsung Health / Health Connect sync and home-screen widgets.
- Imperial units anywhere in input, storage, or display.
- Meal buckets (Breakfast/Lunch/Dinner/Snacks); the day list stays flat and
  chronological.
- Offline logging or offline sync; an internet connection is required.
- Multi-user accounts, sharing, or social features.
- Tracking nutrients beyond kcal, protein, carbs, and fat.
- Cardio calories changing daily food totals, goals/targets, TDEE, streaks,
  weekly target dots, badges or XP; cardio is informational (daily total plus
  hero Burned/Net) and stays out of the 7/30-day food charts.
- Technogym console calibration tables, heart-rate/HR-strap integration,
  manual cardio-kcal overrides or an age-based burn factor (standard gross
  formulas only for Phase 11; Technogym reference readings may be supplied
  later for a follow-up).
- Reliance on Firefox-missing native APIs (`BarcodeDetector`,
  `SpeechRecognition`) for barcode scanning or in-app voice input.

## Requirements

- Region Australia; strictly metric (`kg`, `g`, `cm`, `kcal`) with
  Australian label energy converted `kJ / 4.184 -> kcal`.
- Personal defaults: meat/vegetables raw, jasmine white rice cooked, unless
  the user specifies otherwise; editable in Settings.
- Day boundary midnight local time; backdating allowed; past days keep the
  target active on their date.
- TDEE inputs/outputs exactly as listed in AC-28 to AC-30, using Mifflin-St
  Jeor without body fat % and Katch-McArdle with it.
- Barcode lookup order Open Food Facts -> Tavily -> label-photo prompt.
- Every AI-logged entry carries a visible assumption note and passes
  through Preview & Confirm before saving.
- Gym cardio is metric-only (kg, km/h, degrees, minutes, kcal): treadmill
  incline is entered in degrees (0–15°) and converted with `tan(angle)`;
  Technogym bike resistance levels use the 1–25 scale; standard gross ACSM
  walking and MET/level-based cycling equations from P11-AC-1; no cardio kcal
  is added to food totals or gamification.

## Constraints

- Single user; target device Samsung Galaxy S26 Plus, 6.7" screen,
  one-handed thumb-zone operation.
- $0/month free tiers for hosting and database (AI/search usage excluded
  from that target but must be unreachable by unauthorized visitors).
- Online-only operation is acceptable by design decision.
- Must function on Firefox Android, which lacks `BarcodeDetector` and
  `SpeechRecognition`; cross-browser JS barcode decoding and server-side
  transcription are therefore required.
- Secrets live only in host environment variables, never in client code,
  the repository, or build output.

## Architecture and data flow

- Confirmed stack (2026-12-15): Next.js (App Router) + TypeScript +
  Tailwind CSS on Vercel, Supabase (PostgreSQL) for data, GitHub for the
  repository.
- A unified OpenAI-compatible server-side client fronts OpenCode Go
  (primary, vision-capable; default model `deepseek-v4.1-flash`) and
  OpenRouter (fallback; default `deepseek/deepseek-v4.1-flash-1214`).
  Tavily is the automatic search path for branded Australian products;
  Firecrawl is invoked selectively for full-page extraction. Model IDs are
  configurable via environment variables / Settings. Voice recordings are
  transcribed server-side via an audio-capable OpenRouter model (default
  `xiaomi/mimo-v2.6-flash`) and the editable transcript joins the text
  path; estimation errors follow the retry-once-on-fallback then
  preserve-input/manual-entry rules in AC-34.
- Submission flow: any input method (text, photo(s) + note, barcode result,
  voice transcript, manual values) -> AI/search estimation where applicable
  -> Preview & Confirm with assumption note -> saved itemized rows (grouped
  in a card when one submission has multiple items) -> home hero and macro
  bars update immediately.
- Persistent state: food entries (kcal, P/C/F, grams or units, assumption
  note, timestamp, group), per-day target snapshots (so history preserves
  the target active on that date), current goals/settings including "My
  Food Defaults", weight check-ins, favorites/recents, streak/badge state.
  The exact schema is a `/plan` deliverable.

## Security and privacy

- Single-user passcode/password login; unauthorized visitors must not be
  able to view personal logs or consume AI/search API credits.
- Custom single-user passcode session (not Supabase Auth): passcode stored
  only as a salted hash; 180-day server-side sessions with hashed tokens,
  carried in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, renewable on
  use and revocable server-side (see AC-2 and `ANSWERS.md` Q-020).
- All third-party API keys (OpenCode Go, OpenRouter, Tavily, Firecrawl,
  Supabase) are server-side only.
- Personal health/food logs are private to the one user; export (CSV/JSON)
  is a deliberate, user-initiated action.

## Performance and compatibility

- Primary environment: Firefox Android on the S26 Plus; also Chrome and
  Brave on Android.
- Logging must feel near-instant for repeat items: Favorites/Recent re-log
  bypasses AI entirely.
- Photo, barcode, and voice paths must work without Firefox-missing native
  APIs (see Constraints).
- Exact performance budgets (e.g. AI response latency, photo upload limits)
  are not yet settled and are tracked as fog in `MAP.md`.
