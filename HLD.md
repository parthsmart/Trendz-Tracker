# High-Level Design (HLD) — Trendz Tracker

## 1. System Context & Architecture
Trendz Tracker uses a three-tier architecture separating the untrusted browser client, privileged serverless API handlers, and Supabase-managed PostgreSQL + Auth:

```
┌──────────────────────────────────────────────────────────────────────┐
│                     CLIENT BROWSER (Vite + HTML/CSS/JS)              │
│  index.html / pages/*.html  ──►  js/auth.js, js/guard.js, js/api.js  │
└───────────────────────────────┬──────────────────────┬───────────────┘
                                │ Anon Key + JWT       │ Bearer JWT
                                ▼                      ▼
┌──────────────────────────────────────┐   ┌───────────────────────────┐
│        SUPABASE MANAGED CLOUD        │   │  VERCEL SERVERLESS /api   │
│  - auth.users                        │   │  - verifyAdminCaller()    │
│  - public.profiles, categories,      │◄──┤  - /api/create-student    │
│    round_series, student_rounds,     │   │  - /api/reset-password    │
│    results, daily_tasks, duels,      │   │  - /api/weekly-test       │
│    weekly_tests, fees, attendance    │   │  - /api/jmcwc, /memoriad  │
│  - Postgres RLS & SECURITY DEFINER   │   │  - /api/backup            │
└──────────────────────────────────────┘   └─────────────┬─────────────┘
                                                         │ Service Role Key
                                                         ▼
                                           [Supabase Admin Auth Engine]
```

## 2. Trust Boundaries
1. **Browser → Supabase Postgres**: Untrusted client queries gated by PostgreSQL Row Level Security (RLS) scoped to `auth.uid()` and `is_admin()`.
2. **Browser → Vercel `/api/*`**: Untrusted HTTP calls gated by `verifyAdminCaller()` / JWT validation and centre-scope checks (`api/_centreScope.js`).
3. **Vercel `/api/*` → Supabase Admin Auth**: Trusted server-only channel using `SUPABASE_SERVICE_ROLE_KEY`.

## 3. Key Architectural Decisions
- **Multi-Centre Isolation**: Data and admin operations are scoped by centre (`docs/MULTI_CENTRE_DESIGN.md`, `api/_centreScope.js`).
- **Dual Runtime Support**: `server.ts` (Express) mirrors Vercel serverless routing locally for development and staging previews (`npm run dev`, `npm run preview:staging`).
- **PGlite Test Parity**: Critical SQL migrations, RLS contracts, and weekly-test/teacher-role flows are tested deterministically in-process using `@electric-sql/pglite`.
- **Related Docs**: See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATA.md](docs/DATA.md), and [docs/THREAT.md](docs/THREAT.md).
