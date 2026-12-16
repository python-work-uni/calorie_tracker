# Personal Calorie & Macro Tracker (PWA)

Single-user, mobile-first installable web app for the Samsung Galaxy S26
Plus. Calorie-first home screen, metric-only TDEE calculator, manual food
logging (Phase 1), and AI natural-language text logging with web search
and correction (Phase 2), with photo/barcode/voice logging in Phase 3.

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
npm run eval:golden # opt-in LIVE golden-set run; needs keys in .env.local (see below)
! grep -rnE "OPENCODE_GO_API_KEY|OPENROUTER_API_KEY|TAVILY_API_KEY|FIRECRAWL_API_KEY|SUPABASE_SERVICE_ROLE_KEY" .next/static/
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
  (15s each). Settings → **AI provider** can swap the primary and override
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

## Database

Schema and down-migrations: `supabase/migrations/0001_phase1_up.sql` /
`0001_phase1_down.sql`, plus `0002_phase2_up.sql` / `0002_phase2_down.sql`
(adds/drops the non-secret `settings.ai_settings` jsonb column only).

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
  rollback run `0002_phase2_down.sql` (Phase 2 settings only, other tables
  unaffected) and, for Phase 1, `0001_phase1_down.sql` (data loss — export
  first via the Phase 4 CSV/JSON export once available).
- Free-tier checklist: Vercel Hobby, Supabase free project; verify usage in
  both dashboards after first deploy.

## Phase status

Phases 1–2 (foundation + manual loop; AI text logging, search, correction,
Settings switcher, golden-set harness) are implemented in this repository
with automated evidence (`npm run gate`, `npm run test:e2e`). Deferred
residuals tracked in `TASKS.md`: live-key golden run and on-device latency
(MV-4/MV-6), live Postgres migration execution (MV-5), and physical-device
checks (Phase 5). Photo/barcode/voice, history/gamification, and
release-hardening work follow `ROADMAP.md` phases 3–5.
