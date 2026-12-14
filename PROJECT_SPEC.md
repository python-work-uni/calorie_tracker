# Personal Calorie & Macro Tracker — Project Specification

> **Status:** Discovery Complete (Ready for Architecture & Implementation Planning)  
> **Created:** 2026-12-14  
> **Target Device:** Samsung Galaxy S26 Plus (Android / One UI)  
> **Primary Browser:** Firefox Android (also compatible with Google Chrome & Brave)  
> **Region & Units:** Australia — Strictly **Metric Only** (`kg`, `g`, `cm`, `kcal`)

---

## 1. Project Vision & Priorities

- **Calorie-First Tracking:** Daily calorie intake is the primary visual focus, with macros (**Protein, Carbs, Fat**) calculated, stored, and visible directly on the main screen.
- **Minimal-Friction Habit Design:** Ultra-clean, fast, thumb-friendly mobile UI designed so logging a meal takes seconds and encourages daily consistency.
- **Lowest-Friction Deployment:** Zero Android SDK/APK sideloading overhead — deployed as an installable web app pinned to the S26 Plus home screen.

---

## 2. Form Factor, Hosting & Infrastructure Decisions

### Form Factor Evaluation & Selection
- **Selected:** **Mobile-First Installable Web App (PWA)** pinned to the Samsung Galaxy S26 Plus home screen (opens full-screen without browser chrome).
- **Alternatives Considered & Rejected:**
  - *Telegram / Discord Bot + Web Dashboard:* Split experience across two surfaces; clunky for editing entries and TDEE calculations.
  - *Local-Only Static Web App (Browser Storage):* Risk of browser storage eviction, no cross-device persistence, and awkward API key handling.
  - *Native Android Wrapper / APK:* High build/update friction; unnecessary since Samsung Health / Health Connect sync and native widgets are not required.

### Hosting, Accounts & Data Persistence
- **Code Repository:** GitHub
- **App Hosting & Serverless Backend:** Vercel (free tier; Cloudflare also available if needed)
- **Database:** Supabase (cloud PostgreSQL on free tier) — chosen over device-only storage so logs and TDEE settings survive browser cache clears, phone swaps, and desktop access.
- **Cost Target:** `$0/month` free tiers across hosting and database (excluding AI/search API usage).
- **Connectivity:** Online-only (requiring an internet connection for AI logging and data sync is acceptable).
- **Browser Compatibility Notes:**
  - Must work cleanly on **Firefox Android** (primary), **Chrome**, and **Brave**.
  - Because Firefox Android lacks native `BarcodeDetector` and Web Speech `SpeechRecognition` APIs, barcode scanning will use a cross-browser JS decoder and in-app voice recording will use audio capture + server-side/AI transcription.

---

## 3. AI Stack, Web Search & Multimodal Inputs

### AI Providers (OpenAI-Compatible Abstraction)
- **Primary:** **OpenCode Go** subscription API key (`https://opencode.ai/zen/go/v1/chat/completions`), supporting vision-capable models on the Go plan.
- **Secondary / Fallback:** **OpenRouter** API key (supports free/low-cost models and vision/audio routing).
- **Design Decision:** Build behind a unified OpenAI-compatible client with configurable provider/model settings (environment variables + optional Settings switcher).

### Web Search & Scraping
- **Available Keys:** **Tavily** and **Firecrawl**.
- **Usage Strategy (Recommended Default):**
  - AI automatically invokes **Tavily** when needed (e.g., branded Australian products, Woolworths/Coles/Aldi items, takeaway/restaurant chains) while skipping web search for basic whole foods to keep logging fast.
  - **Firecrawl** is used selectively when a search result requires deeper full-page nutrition extraction.
  - Include a manual **"Force web search"** toggle on the input bar.

### Supported Input Methods (All Required)
1. **Natural-Language Text:** Single prompt box describing meals (e.g., *"200g chicken breast and a bowl of white rice"*). Also respects explicit user-supplied macros in text (e.g., *"protein bar 210 kcal 20g P"*).
2. **Manual Numeric Entry:** Quick manual entry form toggle to log exact calories/macros directly without AI estimation.
3. **Photo Logging (Nutrition Labels & Meals):**
   - Primary real-world workflow: photograph the **Nutrition Information Panel** on packaged food(s) and specify the **amount eaten in grams**.
   - Also supports general meal photos.
   - Supports attaching **multiple photos + a text note** in one submission.
   - **Australian Label Handling:** Automatically converts energy listed in **kilojoules (kJ)** to **kcal** (`kJ ÷ 4.184`) so all stored and displayed values remain strictly in `kcal`.
   - Option to save scanned packaged products to Favorites/Pantry for quick future re-use.
4. **Barcode Scanning:**
   - Camera barcode scanner working in Firefox Android, Chrome, and Brave.
   - Lookup order: **Open Food Facts** (free, strong Australian supermarket coverage) → fallback to **Tavily web search** → fallback prompt to snap the nutrition label.
   - Displays per-100g nutrition, prompts for **grams eaten**, and routes into the standard **Preview & Confirm** step.
5. **Voice Input:**
   - In-app audio recording + AI transcription (for full Firefox Android compatibility), alongside native phone keyboard voice-to-text.

---

## 4. Food Logging Flow, Personal Defaults & Editing

### Logging Flow & AI Behavior
- **Confirmation Flow:** **Preview & Confirm** — AI returns itemized estimates and assumptions for quick review before saving.
- **Transparency:** Every logged entry stores and displays a short **AI assumption note** (e.g., *"assumed raw skinless chicken breast, cooked jasmine white rice"*).
- **Personal Food Defaults (Baked In + Editable in Settings):**
  - **Region:** Australia.
  - **Meat & Vegetables:** Measured **raw** by default (unless cooked is specified).
  - **Rice (specifically jasmine white rice):** Measured **cooked** by default (unless raw is specified).
  - Editable **"My Food Defaults"** section in Settings to add/tweak personal rules anytime.

### Entry Layout & Grouping
- **Chronological List:** Flat chronological list for the day (no Breakfast / Lunch / Dinner / Snacks buckets).
- **Grouped Meal Cards:** Multi-item submissions are logged as **individual itemized rows** visually wrapped together inside a **bordered card/box**, showing the timestamp and combined group subtotal (total kcal + P/C/F).

### Editing, Corrections & Re-Logging
- **Inline Manual Edit:** Edit item name, calories, protein, carbs, and fat directly.
- **Quick Portion Scaling (Grams-First):** Adjust **grams** directly (recalculating calories/macros proportionally); for items logged without grams (e.g., *"2 eggs"* or *"1 flat white"*), fall back to unit count or multiplier scaling (`0.5x`, `1.5x`, `2x`).
- **Natural-Language AI Correction:** Re-prompt AI on an existing entry (e.g., *"actually it was 100g brown rice and half the oil"*).
- **Delete + Undo:** Quick delete with an **Undo** toast.
- **Favorites & Recent Meals:** 1-tap re-log shortcut for repeat items and entire grouped meals (bypassing AI latency and keeping numbers consistent).

---

## 5. Tracking Scope, History & Data Portability

- **Tracked Nutrients:** Strictly **Calories (`kcal`)**, **Protein (`g`)**, **Carbs (`g`)**, and **Fat (`g`)**.
- **Day Rollover:** Resets daily at **midnight (`00:00`) local time**.
- **Date Navigation & Backdating:** View previous days and log/edit forgotten meals on past dates.
- **Historical Target Preservation:** Past days preserve the calorie/macro target that was active *on that date* rather than retroactively changing when goals are updated.
- **Trends & Analytics:** **7-day** and **30-day** calorie charts and averages.
- **Weight Tracking:** Simple body-weight check-in log (in `kg`) with a trend line and optional automatic TDEE recalculation.
- **Data Export:** One-tap **CSV** and **JSON** export for backup/portability.

---

## 6. Metric-Only TDEE Calculator (Full `tdeecalculator.net` Parity)

All inputs and outputs strictly **metric** (`kg`, `cm`, `kcal`).

### Inputs
- **Gender:** Male / Female
- **Age:** Years
- **Weight:** `kg`
- **Height:** `cm`
- **Activity Level:**
  - Sedentary (office job) — `1.2`
  - Light Exercise (1–2 days/week) — `1.375`
  - Moderate Exercise (3–5 days/week) — `1.55`
  - Heavy Exercise (6–7 days/week) — `1.725`
  - Athlete (2× per day) — `1.9`
- **Body Fat % (Optional):** When omitted, uses **Mifflin-St Jeor**; when provided, switches to **Katch-McArdle**.

### Outputs (Full Parity)
- **BMR** and **Maintenance TDEE** (daily & weekly calories)
- **All 5 Activity Levels** TDEE breakdown table
- **Macronutrient Targets** across 3 goal tabs:
  - **Maintenance** (TDEE)
  - **Cutting** (`-500 kcal`)
  - **Bulking** (`+500 kcal`)
  - Each tab includes all 3 macro splits:
    - *Moderate Carb* (30% P / 35% F / 35% C)
    - *Lower Carb* (40% P / 40% F / 20% C)
    - *Higher Carb* (30% P / 20% F / 50% C)
- **BMI** score & classification
- **Ideal Weight** estimates (Hamwi, Devine, Robinson, Miller formulas)
- **Maximum Muscular Potential** (Berkhan's formula)

### Goal Integration
- One-tap **"Set as my daily goal"** button directly from Cutting / Maintenance / Bulking + macro split (or custom calorie offset).
- Full manual override of daily calorie and macro targets available anytime.

---

## 7. UI/UX, Visual Design & Gamification (S26 Plus / One UI)

- **Hero Display:** **Calories Eaten / Goal** as the primary focus at the top of the home screen.
- **Macros on Main Screen:** Protein, Carbs, and Fat progress bars/pills displayed directly beneath the calorie hero.
- **Overage Indicators:**
  - Neutral / Green below ~90% of calorie goal
  - **Amber** when approaching goal (`90%–100%`)
  - **Red** when over goal (`> 100%`)
- **Thumb-Zone Ergonomics:** Bottom-anchored AI input bar (chat-style, with quick photo, barcode, voice, manual-entry, and web-search buttons) for effortless one-handed use on the 6.7" S26 Plus screen.
- **Theme & Aesthetic:** Follow Android system theme with manual toggle; **AMOLED True Black dark mode**; clean, minimal Samsung One UI–inspired aesthetic.
- **Gamification:** Lightweight, uncluttered visual polish — daily logging streak counter, weekly calendar target-hit dots, and subtle milestone badges (e.g., 7-day, 14-day, 30-day streaks).

---

## 8. Security & Access Control

- **Single-User Personal App:** Locked down so unauthorized visitors cannot view personal logs or consume AI/search API credits.
- **Authentication:** Single-user **passcode / password login** backed by a long-lived, `HttpOnly`, `Secure` session cookie (stays signed in on the S26 Plus for months).
- **Secret Handling:** All API keys (**OpenCode Go**, **OpenRouter**, **Tavily**, **Firecrawl**, **Supabase**) reside strictly server-side in Vercel environment variables and are never exposed to the client.

---

## 9. Implementation-Time Configuration Notes

Items ready to be finalized cleanly when moving to architecture/planning (all have sensible defaults already agreed upon):
- **Web Framework:** Next.js (App Router) + TypeScript + Tailwind CSS on Vercel + Supabase (recommended default).
- **Default AI Model IDs:** Specific OpenCode Go vision model ID and OpenRouter fallback model ID (configurable via env vars / Settings).
- **Voice Transcription Endpoint:** Audio-capable model via OpenRouter or free-tier Whisper endpoint (to support in-app recording on Firefox Android).
- **Bulking Overage Behavior:** Confirm whether the red `> 100%` overage indicator stays the same or softens when the active goal is set to Bulking.
