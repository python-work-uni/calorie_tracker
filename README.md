# Personal Calorie & Macro Tracker (PWA)

Single-user, mobile-first installable web app for the Samsung Galaxy S26
Plus. Calorie-first home screen, metric-only TDEE calculator, manual food
logging (Phase 1), with AI text/photo/barcode/voice logging in later phases.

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
```

## Environment variables (names only here)

| Variable | Purpose |
|---|---|
| `OPENCODE_GO_API_KEY`, `OPENCODE_GO_MODEL` | Primary AI provider (Phase 2) |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | AI fallback (Phase 2) |
| `TRANSCRIPTION_MODEL` | Voice transcription model (Phase 3) |
| `TAVILY_API_KEY`, `FIRECRAWL_API_KEY` | Web search/scraping (Phase 2) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Database (server-only) |
| `APP_PASSCODE_HASH` | Salted hash of the single-user passcode |

All keys are server-side only and must never use a `NEXT_PUBLIC_` prefix.

## Database

Schema and down-migration: `supabase/migrations/0001_phase1_up.sql` and
`0001_phase1_down.sql`.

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
  rollback run `0001_phase1_down.sql` (data loss — export first via the
  Phase 4 CSV/JSON export once available).
- Free-tier checklist: Vercel Hobby, Supabase free project; verify usage in
  both dashboards after first deploy.

## Phase status

Phase 1 (foundation + manual loop) is implemented in this repository;
AI/search, photo/barcode/voice, history/gamification, and release-hardening
work follow `ROADMAP.md` phases 2–5.
