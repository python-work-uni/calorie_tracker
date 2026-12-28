# Wayfinder Answers

## Q-001: Form factor and deployment surface

- **Resolved:** 2026-12-14
- **Answer:** A mobile-first installable web app (PWA) pinned to the Samsung Galaxy S26 Plus home screen, opening full-screen without browser chrome. Telegram/Discord bot + dashboard, local-only browser-storage app, and native Android wrapper/APK were considered and rejected.
- **Rationale:** Lowest deployment friction ($0 hosting, no SDK/sideloading), single coherent surface for logging, editing, and TDEE calculation; Samsung Health/Health Connect sync and native widgets are not required.
- **Evidence:** `PROJECT_SPEC.md` sections 1-2 ("Form Factor Evaluation & Selection", "Alternatives Considered & Rejected").
- **Consequences:** All capture features (barcode, voice) must work through cross-browser web APIs; see Q-007 and Q-008. No native-widget or Health Connect requirements enter scope.
- **Revisit when:** Firefox/Android PWA installability on the S26 Plus proves unworkable, or native sync/widgets become a hard requirement.

## Q-002: Hosting database connectivity and browsers

- **Resolved:** 2026-12-14
- **Answer:** Repository on GitHub; hosting and serverless backend on Vercel (free tier; Cloudflare available if needed); cloud database Supabase PostgreSQL (free tier) chosen over device-only storage. Online-only operation (internet required for AI logging and sync) is acceptable. Cost target $0/month for hosting/database. Must work on Firefox Android (primary), Chrome, and Brave.
- **Rationale:** Cloud storage survives browser cache clears, phone swaps, and allows desktop access; free tiers meet the $0/month target.
- **Evidence:** `PROJECT_SPEC.md` section 2 ("Hosting, Accounts & Data Persistence", "Browser Compatibility Notes").
- **Consequences:** No offline queue or local-only persistence mode in scope; session/auth and AI calls are server-side (Q-003, Q-014).
- **Revisit when:** Free-tier limits are exceeded by actual usage, or Vercel/Supabase terms change materially.

## Q-003: AI provider abstraction and fallback

- **Resolved:** 2026-12-14
- **Answer:** All AI calls go through a unified OpenAI-compatible client. Primary provider is the OpenCode Go subscription API (`https://opencode.ai/zen/go/v1/chat/completions`, vision-capable models on the Go plan); secondary/fallback is OpenRouter (free/low-cost models, vision/audio routing). Provider/model are configurable via environment variables plus an optional Settings switcher.
- **Rationale:** One client shape with interchangeable providers gives fallback resilience without per-provider code paths; both providers speak the OpenAI API format.
- **Evidence:** `PROJECT_SPEC.md` section 3 ("AI Providers (OpenAI-Compatible Abstraction)").
- **Consequences:** Specific default model IDs (vision primary and fallback) are settled in Q-016; keys stay server-side per Q-014.
- **Revisit when:** OpenCode Go model availability/pricing changes, or a needed capability (vision/audio) is unavailable on both providers.

## Q-004: Web search and scraping strategy

- **Resolved:** 2026-12-14
- **Answer:** Tavily is invoked automatically when needed (branded Australian products, Woolworths/Coles/Aldi items, takeaway/restaurant chains) and skipped for basic whole foods to keep logging fast. Firecrawl is used selectively when a result needs deeper full-page nutrition extraction. A manual "Force web search" toggle sits on the input bar.
- **Rationale:** Search quality where AI knowledge is weakest (branded/local products), speed where it is strongest (generic whole foods); user override for edge cases.
- **Evidence:** `PROJECT_SPEC.md` section 3 ("Web Search & Scraping").
- **Consequences:** The input bar must expose the Force web search toggle (AC-8, AC-33); search cost/latency is on the critical path only for branded items.
- **Revisit when:** Tavily/Firecrawl pricing or coverage changes, or auto-search proves too slow/inaccurate for common items.

## Q-005: Text and manual entry

- **Resolved:** 2026-12-14
- **Answer:** Natural-language text in a single prompt box is a required input (e.g. "200g chicken breast and a bowl of white rice"), and explicit user-supplied values in the text (kcal/macros) are respected as given. A quick manual numeric entry toggle logs exact calories/macros directly with no AI estimation.
- **Rationale:** Text is the fastest general path; manual entry serves labels already read by the user and any case where AI estimation is unwanted.
- **Evidence:** `PROJECT_SPEC.md` section 3 ("Supported Input Methods", items 1-2).
- **Consequences:** The estimator must parse explicit numbers before estimating; manual entries still enter the same storage schema without an AI assumption note.
- **Revisit when:** Never, unless the single-box input model is replaced.

## Q-006: Photo logging and Australian label handling

- **Resolved:** 2026-12-14
- **Answer:** Photo logging is required. Primary workflow: photograph the Nutrition Information Panel on packaged food(s) and specify grams eaten. General meal photos are also supported, as are multiple photos plus a text note in one submission. Energy listed in kilojoules is converted to kcal (`kJ / 4.184`) so stored/displayed values stay in kcal. Scanned packaged products can be saved to Favorites/Pantry for reuse.
- **Rationale:** Label photos are the highest-accuracy source for packaged Australian foods; kJ-to-kcal conversion is mandatory because Australian panels list kJ.
- **Evidence:** `PROJECT_SPEC.md` section 3 ("Supported Input Methods", item 3).
- **Consequences:** Vision-capable models are required on the primary provider (Q-003); every photo submission still passes Preview & Confirm with a grams prompt (AC-11, AC-14).
- **Revisit when:** Never for kJ conversion; photo workflows may extend if multi-item label reading proves unreliable.

## Q-007: Barcode scanning and lookup order

- **Resolved:** 2026-12-14
- **Answer:** Camera barcode scanning must work in Firefox Android, Chrome, and Brave using a cross-browser JS decoder (Firefox Android lacks native `BarcodeDetector`). Lookup order: Open Food Facts (free, strong Australian supermarket coverage), then Tavily web search, then prompt to snap the nutrition label. Results show per-100g nutrition, prompt for grams eaten, and enter Preview & Confirm.
- **Rationale:** Open Food Facts gives free structured data with good AU coverage; Tavily and label photos are progressively reliable fallbacks.
- **Evidence:** `PROJECT_SPEC.md` sections 2-3 ("Browser Compatibility Notes", "Supported Input Methods" item 4).
- **Consequences:** A JS decoder library must be selected and validated on Firefox Android (fog in `MAP.md`); barcode items reuse the standard entry schema and confirm flow.
- **Revisit when:** Open Food Facts AU coverage proves insufficient, or Firefox ships `BarcodeDetector`.

## Q-008: Voice input approach

- **Resolved:** 2026-12-14
- **Answer:** Voice input is in-app audio recording plus server-side/AI transcription, required for full Firefox Android compatibility (which lacks the Web Speech `SpeechRecognition` API). Native phone-keyboard voice-to-text into the text box is supported alongside.
- **Rationale:** In-app recording works identically across Firefox, Chrome, and Brave; keyboard dictation is free and already familiar.
- **Evidence:** `PROJECT_SPEC.md` sections 2-3 ("Browser Compatibility Notes", "Supported Input Methods" item 5).
- **Consequences:** An audio transcription endpoint is settled in Q-017; transcripts feed the same natural-language path as typed text.
- **Revisit when:** Firefox Android ships usable `SpeechRecognition`, or transcription cost/latency is unacceptable.

## Q-009: Logging flow confirmation and personal defaults

- **Resolved:** 2026-12-14
- **Answer:** AI-assisted logging uses Preview & Confirm: itemized estimates and assumptions are shown for quick review and nothing saves before confirmation. Every entry stores/displays a short AI assumption note. Baked-in defaults: region Australia; meat and vegetables measured raw unless cooked is specified; jasmine white rice measured cooked unless raw is specified. Defaults are editable anytime in a "My Food Defaults" Settings section.
- **Rationale:** Confirmation catches portion/cooking-state errors cheaply; assumption notes make later corrections and trust possible; the raw/cooked defaults match how the user actually weighs food.
- **Evidence:** `PROJECT_SPEC.md` section 4 ("Logging Flow & AI Behavior", "Personal Food Defaults").
- **Consequences:** The estimation prompt must encode these defaults; edits to defaults affect future estimates only (past entries keep their notes).
- **Revisit when:** The user's weighing habits change; defaults themselves are user-editable by design.

## Q-010: Entry layout editing and re-logging

- **Resolved:** 2026-12-14
- **Answer:** The day view is a flat chronological list with no meal buckets. Multi-item submissions save as individual itemized rows grouped inside a bordered card showing timestamp and combined subtotal (kcal + P/C/F). Editing: inline manual edit of name/kcal/P/C/F; grams-first portion scaling (proportional recalculation) with unit-count/multiplier fallback (0.5x, 1.5x, 2x) for gram-less items; natural-language AI correction re-prompt on an existing entry; delete with Undo toast; Favorites & Recent Meals one-tap re-log for single items and whole grouped meals, bypassing AI.
- **Rationale:** Flat chronological order matches "what did I eat today" recall better than meal buckets; grouped cards preserve "one sitting" context; grams-first scaling matches how portions are actually weighed.
- **Evidence:** `PROJECT_SPEC.md` section 4 ("Entry Layout & Grouping", "Editing, Corrections & Re-Logging").
- **Consequences:** Storage needs an entry group concept, grams-or-units quantity, and a favorite/recent mechanism that freezes numbers without AI (AC-17 to AC-22).
- **Revisit when:** Never for layout decisions; scaling fallbacks may grow if gram-less items prove common.

## Q-011: Nutrients history weight and export

- **Resolved:** 2026-12-14
- **Answer:** Tracked nutrients are strictly calories (kcal), protein (g), carbs (g), and fat (g). Days roll over at midnight local time. Previous days are viewable and backdatable (log/edit past meals). Past days preserve the target active on that date, never retroactively updated. Trends: 7-day and 30-day calorie charts and averages; body-weight check-in log in kg with trend line and optional automatic TDEE recalculation. Export: one-tap CSV and JSON.
- **Rationale:** Four nutrients keep the UI minute-fast; historical target preservation keeps past-day percentages honest after goal changes.
- **Evidence:** `PROJECT_SPEC.md` section 5 ("Tracking Scope, History & Data Portability").
- **Consequences:** Data model needs per-day target snapshots and dated entries/backdating support (AC-23 to AC-27); export format must cover entries and settings enough for backup/restore.
- **Revisit when:** Additional nutrients (e.g. fiber, sodium) become a hard requirement.

## Q-012: Metric TDEE calculator parity and goal integration

- **Resolved:** 2026-12-14
- **Answer:** Metric-only TDEE calculator at full tdeecalculator.net parity. Inputs: gender, age, weight kg, height cm, five activity levels (1.2 / 1.375 / 1.55 / 1.725 / 1.9), optional body fat % (Mifflin-St Jeor when omitted, Katch-McArdle when provided). Outputs: BMR and maintenance TDEE (daily and weekly), all-five-activity-level table, macro targets on Maintenance / Cutting (−500 kcal) / Bulking (+500 kcal) tabs each with Moderate Carb (30/35/35), Lower Carb (40/40/20), and Higher Carb (30/20/50) P/F/C splits, BMI with classification, ideal weight (Hamwi, Devine, Robinson, Miller), maximum muscular potential (Berkhan). One-tap "Set as my daily goal" from any tab + split (or custom offset); manual override of daily calorie/macro targets anytime.
- **Rationale:** The user already trusts this calculator's outputs; parity avoids relearning a new tool and makes goal-setting one tap from any scenario.
- **Evidence:** `PROJECT_SPEC.md` section 6 ("Metric-Only TDEE Calculator (Full tdeecalculator.net Parity)", "Goal Integration").
- **Consequences:** Calculator formulas/percentages are acceptance-tested as in AC-28 to AC-30; setting a goal writes the current target snapshot used by Q-011 history rules.
- **Revisit when:** tdeecalculator.net changes its formulas, or a medical-grade calculator is required (out of scope here).

## Q-013: UI theme and gamification

- **Resolved:** 2026-12-14
- **Answer:** Calorie hero (eaten vs goal) is the top focus; P/C/F bars/pills sit directly beneath. Overage colours: neutral/green below ~90% of goal, amber 90%-100%, red above 100% (bulking-goal exception settled in Q-018). Bottom-anchored thumb-zone AI input bar for one-handed use on the 6.7" S26 Plus. Theme follows Android system with manual toggle; AMOLED true-black dark mode; clean minimal Samsung One UI-inspired aesthetic. Gamification stays lightweight: daily logging streak counter, weekly calendar target-hit dots, milestone badges (7/14/30-day streaks).
- **Rationale:** Calorie-first hierarchy plus thumb-zone input minimizes logging friction, which is the habit-formation bottleneck; true-black suits AMOLED and battery.
- **Evidence:** `PROJECT_SPEC.md` section 7 ("UI/UX, Visual Design & Gamification (S26 Plus / One UI)").
- **Consequences:** Exact streak/target-hit definitions (backdating, goal changes, timezone) are not yet precise and sit in fog in `MAP.md`.
- **Revisit when:** Gamification starts to clutter the minimal UI, per the "lightweight, uncluttered" constraint.

## Q-014: Security and single-user access

- **Resolved:** 2026-12-14
- **Answer:** Single-user personal app locked down so unauthorized visitors cannot view logs or consume AI/search credits. Authentication is a single-user passcode/password login backed by a long-lived `HttpOnly`, `Secure` session cookie (stays signed in on the S26 Plus for months). All API keys (OpenCode Go, OpenRouter, Tavily, Firecrawl, Supabase) reside strictly server-side in host environment variables, never exposed to the client.
- **Rationale:** One user, one device: a durable cookie removes login friction while server-side keys protect paid credits from anyone who finds the URL.
- **Evidence:** `PROJECT_SPEC.md` section 8 ("Security & Access Control").
- **Consequences:** Every data and AI route must require the session server-side; the concrete auth/session mechanism is settled in Q-020 (custom passcode session, following the Q-015 stack decision).
- **Revisit when:** A second user is ever needed (multi-user is out of scope), or cookie/session security guidance changes.

## Q-015: Confirm destination and framework stack

- **Resolved:** 2026-12-15
- **Answer:** The destination in `SPEC.md` is confirmed. The stack is the recommended default from the source spec: Next.js (App Router) + TypeScript + Tailwind CSS, hosted on Vercel, with Supabase PostgreSQL as the database and GitHub as the repository.
- **Rationale:** This was the pre-agreed recommended default in the source spec's implementation-time notes; confirming it unblocks architecture, schema, and session planning without reopening settled scope.
- **Evidence:** User instruction on 2026-12-15 authorizing the recommended decisions for Q-015-Q-019; `PROJECT_SPEC.md` section 9 ("Web Framework: Next.js (App Router) + TypeScript + Tailwind CSS on Vercel + Supabase (recommended default)").
- **Consequences:** Q-020 (authentication mechanism) is unblocked and resolved in this pass; `/plan` may assume this stack, including server-side API routes for AI/search calls and Supabase as the single persistence layer.
- **Revisit when:** Vercel or Supabase free-tier limits are exceeded, or a hard requirement appears that this stack cannot meet.

## Q-016: Default AI model IDs

- **Resolved:** 2026-12-15
- **Answer:** Default primary model on OpenCode Go is `deepseek-v4.1-flash` (environment variable `OPENCODE_GO_MODEL`): vision input (JPEG/PNG/GIF/WebP), structured output supported, featured on the Go plan with the highest monthly allowance among featured structured vision models. Default fallback on OpenRouter is `deepseek/deepseek-v4.1-flash-1214` (environment variable `OPENROUTER_MODEL`): same model family, text+image input, structured outputs supported, priced $0.15/$0.60 per million prompt/completion tokens at fetch time. Both IDs are configuration defaults only — overridable via environment variables or Settings without code changes — and neither is hardcoded in client code.
- **Rationale:** One model family behind both providers keeps prompt tuning and structured-output behaviour consistent across primary and fallback; the chosen models satisfy the hard requirements (vision for label photos, structured output for itemized estimates) at the lowest quota/cost risk. Accuracy on Australian label photos is not yet benchmarked, so the defaults carry an explicit validation trigger rather than being treated as proven.
- **Evidence:** User authorization on 2026-12-15; `PROJECT_SPEC.md` sections 3 and 9; primary model catalogs fetched 2026-12-15: `GET https://opencode.ai/zen/go/v1/models` (model `deepseek-v4.1-flash`, structured output, featured) and `GET https://openrouter.ai/api/v1/models` (model `deepseek/deepseek-v4.1-flash-1214`, text+image, structured outputs).
- **Consequences:** Estimation prompts are tuned for this family first; `/plan` must include a golden-set check (Australian nutrition-label photos plus representative text meals) before go-live, with an environment-only model switch as the remedy if label accuracy fails. Text-only and photo estimation share the same primary model.
- **Revisit when:** A default model is deprecated, repriced materially, or fails the golden-set label/text accuracy check; then change the environment default, not the code.

## Q-017: Voice transcription endpoint

- **Resolved:** 2026-12-15
- **Answer:** In-app recordings are transcribed server-side via an audio-capable OpenRouter chat model, default `xiaomi/mimo-v2.6-flash` (environment variable `TRANSCRIPTION_MODEL`; text+image+audio+video input, audio accepted via the OpenAI-compatible chat API). The returned transcript is shown in the text box for editing before it enters the normal estimation flow. A dedicated free-tier Whisper endpoint is the documented alternative if cost or accuracy demands it, but it is not the default because it would add a second provider/key outside the already-agreed key set.
- **Rationale:** Routing audio through the already-planned OpenRouter fallback provider reuses one server-side client, one key, and one error-handling path; the transcript-then-edit step matches the Preview & Confirm philosophy of Q-009.
- **Evidence:** User authorization on 2026-12-15; `PROJECT_SPEC.md` sections 3, 8, and 9; `GET https://openrouter.ai/api/v1/models` fetched 2026-12-15 (model `xiaomi/mimo-v2.6-flash`, audio input modality).
- **Consequences:** Transcription needs its own model configuration and failure handling (Q-019); audio never reaches an estimation model directly, and a transcription failure must not lose the recording or block manual typing.
- **Revisit when:** Transcription accuracy on Australian-accent/short food phrases is poor, per-minute cost becomes material, or a free Whisper endpoint proves clearly better.

## Q-018: Bulking overage indicator behaviour

- **Resolved:** 2026-12-15
- **Answer:** On a Bulking goal (including a custom positive calorie offset), exceeding 100% of the calorie goal does not display red. It displays the neutral/green state with the amount over the bulking target shown explicitly (e.g. "+250 over bulking target"). The amber 90%-100% band applies as usual while approaching the target. Red above 100% applies to Maintenance, Cutting, and manual-override goals treated as limits.
- **Rationale:** Red signals "over the limit"; a bulking target is an aim to reach or exceed, so alarm colour for overshoot would contradict the goal the user deliberately set. Showing the overage amount keeps the information without the alarm.
- **Evidence:** User authorization on 2026-12-15; `PROJECT_SPEC.md` section 9 ("Bulking Overage Behavior") and section 7 overage thresholds.
- **Consequences:** The hero colour logic needs the active goal kind (limit vs surplus) as an input, alongside the per-day target snapshot from Q-011; AC-7 records the resulting testable rule.
- **Revisit when:** The user finds silent overshoot on bulking unhelpful in real use (e.g. wants red back above some larger surplus threshold).

## Q-019: AI and search failure behaviour

- **Resolved:** 2026-12-15
- **Answer:** Failure never produces a silent or automatic save, and never loses user input. Rules: (1) On provider timeout/error, retry once on the OpenRouter fallback, then show a plain-language error preserving the entered text/photos/audio, with Retry and "enter manually" options prefilled with any partial values. (2) Unreadable label-photo fields are named, flagged per-field as low-confidence/unread in Preview & Confirm, and correctable inline or by retake; a field that returns no value at all must be supplied manually — it is never invented. (3) If web search returns nothing, fall through to an AI-only estimate whose assumption note says no web result was found. (4) Transcription failure keeps the recording for retry and leaves manual typing available. In all cases the existing Preview & Confirm gate (AC-14) is the only path to saving.
- **Rationale:** The single user is the final accuracy check; the design goal is that failures degrade to manual entry with work preserved, instead of blocking logging or fabricating plausible-looking numbers for a health log.
- **Evidence:** User authorization on 2026-12-15; `PROJECT_SPEC.md` section 4 (Preview & Confirm is the standing confirmation flow); no contrary requirement exists in the source spec.
- **Consequences:** Estimation/search/transcription calls need a shared error taxonomy (timeout, provider error, empty result, unreadable field) with the retry-once-then-fallback rule; exact timeout budgets remain fog for `/plan`. AC-34 records the testable behaviour.
- **Revisit when:** Real usage shows a failure mode not covered here (e.g. repeated unreadable labels from a specific supermarket format).

## Q-020: Authentication and session mechanism

- **Resolved:** 2026-12-15
- **Answer:** Custom single-user passcode session, not Supabase Auth. The passcode is stored only as a salted hash (argon2id or bcrypt) in server-side configuration/storage, never in plaintext. On login the server issues a random session token; only its hash is stored server-side (Supabase) with an expiry of 180 days, renewable on use; the browser cookie carries the raw token with `HttpOnly`, `Secure`, and `SameSite=Lax`. Sessions are revocable server-side, and every data/AI route requires a valid session.
- **Rationale:** The requirement is one person's passcode on one phone, not an identity system: Supabase Auth would force email/user-management machinery (invitations, resets, a user record) onto a deliberately minimal single-user app. A hashed-token server session gives the same long-lived stay-signed-in behaviour with revocation and no extra identity surface.
- **Evidence:** User authorization on 2026-12-15 ("Q-020 follows Q-015"); Q-015 stack decision (Next.js server routes + Supabase); `PROJECT_SPEC.md` section 8 (passcode/password login, long-lived `HttpOnly` `Secure` cookie).
- **Consequences:** Login/logout/session-validation endpoints are first-class `/plan` work; a password-change flow must exist in Settings; losing the passcode means resetting the stored hash via host environment access (acceptable for a single-user personal app, and recorded here so it is a choice, not a surprise lockout).
- **Revisit when:** A second user is ever needed (out of scope), or the custom session is found wanting in a security review.

## Q-021: Daily gym cardio tracking (Technogym bike & treadmill)

- **Resolved:** 2026-12-28
- **Answer:** A dedicated **Gym cardio** card sits on the home dashboard directly below the day's food entries and follows the viewed date (backdating supported). It logs multiple sessions per day for two machines:
  - **Technogym bike:** resistance level `1–25`, duration (minutes), optional cadence (RPM), plus editable age (years) and weight (kg).
  - **Treadmill:** incline in degrees (`0–15°`, always fast walking), speed (km/h), duration (minutes), optional distance (km), plus editable age and weight.
  - **Age/weight presets:** pre-filled from the saved TDEE calculator profile (`settings.tdeeProfile`) if available, otherwise 22 years / 85 kg; edits apply to the current session only and never modify the TDEE profile or settings; each saved session stores the age/weight used.
  - **Calorie calculation (standard gross kcal, no AI/network):**
    - Treadmill uses the ACSM walking equation with grade `tan(inclineDeg)` and `v` in m/min (from `distanceKm` when provided, else `speedKmh`), `VO2 = 3.5 + 0.1*v + 1.8*v*grade`, `kcal = round(VO2 * weightKg / 1000 * 5.0 * durationMin)`. Example (85 kg, 30 min, 5°, 4.8 km/h): 307 kcal.
    - Bike uses a MET/level model: `levelMet = 3.0 + 0.375*(level - 1)`, cadence factor `clamp(cadenceRpm / 70, 0.7, 1.3)` (1 when omitted), `MET = levelMet * factor`, `kcal = round(MET * 3.5 * weightKg / 200 * durationMin)`. Example (85 kg, 30 min, level 12, no cadence): 318 kcal.
    - Age is captured, editable, validated and stored per session, but the standard gross equations do not use age; no age factor is invented. Technogym console readouts can be supplied later for a calibration follow-up (not required for Phase 11).
  - **Daily interaction:** cardio is shown separately; the hero adds `Burned: N kcal` and `Net: M kcal` (food eaten minus burned, may be negative) only when the viewed day has cardio > 0. The calorie ring/colours/status chip, macro bars, goal and target snapshots still use food totals only. Food totals, TDEE, streak, weekly target-hit dots, badges, XP/quests and 7/30-day food charts are unaffected.
  - **Session handling:** sessions are listed chronologically per date, support live estimate, add, edit in place (recomputes kcal) and delete; no separate streak/gamification for cardio.
  - **Storage and export:** new reversible migration `supabase/migrations/0005_phase11_up.sql` / `0005_phase11_down.sql` creates/drops only `public.cardio_sessions`; memory + PostgREST backends and session-guarded server actions support CRUD. JSON export adds `cardioSessions` (schemaVersion stays 1); CSV export keeps its exact existing 12-column format when no cardio sessions exist and appends `record_type` + cardio columns when at least one session exists (details in SPEC P11-AC-2/P11-AC-6).
- **Rationale:** The Board chose standard gross formulas over machine-matching, net display over goal adjustment (avoids double-counting with the TDEE activity multiplier), session-only presets (keeps the TDEE calculator source of truth untouched), a dedicated card below entries (keeps the calorie-first daily flow), and CSV/JSON export parity. Keeping food gamification unchanged avoids retroactively altering streaks/dots after this feature ships.
- **Evidence:** RYA-88 clarification card `0e69cba2-1afb-4de3-9198-d1c55ad22564` answered by the Board on 2026-12-28 (`vtlXuw71eK9FQRELxIk8tXHbBnAUjPus`); repo inspection at `main` `5bbd493` (`settings.tdeeProfile` in `src/lib/persistence.ts`, `DayView`/`loadDashboardData` in `src/lib/dashboard-data.ts`, hero in `src/app/DashboardTop.tsx`, export in `src/lib/export.ts`, gamification in `src/lib/gamification.ts`, migrations `0001`–`0004`). Formula reference vectors computed 2026-12-28.
- **Consequences:** Phase 11 adds `P11-AC-1..P11-AC-7` and `P11-T1..P11-T5`; the six prior-phase migration allowlist guards are extended for the new `0005` pair without weakening other assertions; `DayView` gains `cardioSessions`/`cardioKcalTotal`; existing test doubles without cardio reads are treated as empty. Deferred manual checks: live Supabase migration apply/rollback, physical phone check, optional Technogym readout comparison.
- **Revisit when:** The Board supplies Technogym settings → kcal readings and wants calibration, wants age to influence burn, or wants a separate cardio streak/trend series.
