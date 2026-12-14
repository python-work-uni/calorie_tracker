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
