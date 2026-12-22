# Vercel deployment progress

Branch `feat/vercel-hosting` (from main 832a831). Pushed; not merged into main.
All three projects are on the Vercel Hobby plan (no payment method, nothing bought).
Your files `ai-service/models/metadata.json` and `ai-service/reports/evaluation.md` stay modified and unstaged.

## Projects (team "242790-sys' projects")

| Project | Root | Framework | Address | State |
|---------|------|-----------|---------|-------|
| `sonder-ai` | `ai-service` | FastAPI | https://sonder-ai-242790.vercel.app | Live |
| `sonder-api` | `backend` | NestJS | https://sonder-api-242790.vercel.app | Live (secrets entered by you) |
| `sonder` | `frontend` | Vite | https://sonder-242790.vercel.app | Live, with the sample content |

- Each project uses Node 24.x (the AI uses Python 3.15). Each is connected to `242790-sys/FS_FinalProject`, and its Production branch is `feat/vercel-hosting`. A push to that branch redeploys all three.
- `sonder-ai.vercel.app` and similar names belong to other Vercel users, so each project has a free `-242790.vercel.app` name. Vercel also made its own names: project-2s2bm, project-0cj3g and project-0wq05 `.vercel.app`.
- The Vercel GitHub app can see all three of your repositories. You may limit it to FS_FinalProject in GitHub → Settings → Applications.

## Environment variables already set (Config type, not secret)

- **sonder-ai:** `MODEL_DIR=models-sample`, `AI_ENV=production`.
- **sonder-api:**
  - `NODE_ENV=production`
  - `NODE_OPTIONS=--experimental-require-module` (see "Fixed during deployment")
  - `DATABASE_POOL_MAX=3`
  - `CORS_ORIGIN=https://sonder-242790.vercel.app`
  - `TRUST_PROXY=1`
  - `UPLOAD_STORAGE=supabase`
  - `SUPABASE_BUCKET=uploads`
  - `UPLOAD_MAX_BYTES=4194304`
  - `AI_SERVICE_URL=https://sonder-ai-242790.vercel.app`
  - `AI_LOW_CONFIDENCE=0.7`
  - `AI_TIMEOUT_MS=10000`
  - `AI_REINDEX_ON_START=false`
- **sonder:** none.

## Secrets (done by you)

You entered the secrets and redeployed; the API and database work. The steps below are kept for reference.

Claude may not type passwords, keys or connection strings into a website. In each project, go to Settings → Environment Variables → Add, choose type **Secret** and environment **Production**.

1. In PowerShell, from the repository folder, run `scripts/new-vercel-secrets.ps1`. It puts each new value on the clipboard one at a time, waits for Enter, and prints nothing. Paste the values as it asks:
   - `AI_SERVICE_TOKEN`: in **sonder-ai** and in **sonder-api** (the same value in both)
   - `JWT_ACCESS_SECRET`: in **sonder-api**
   - `JWT_REFRESH_SECRET`: in **sonder-api**
2. In **sonder-api**, add the Supabase values:
   - `DATABASE_URL`: Supabase → Connect → **Transaction pooler** URI (port **6543**), with the database password. Leave out `sslmode`.
   - `DATABASE_CA_CERT`: the whole PEM text of the Supabase CA certificate (the same one you use locally).
   - `SUPABASE_URL`: `https://<project-ref>.supabase.co`
   - `SUPABASE_SECRET_KEY`: Supabase → Project Settings → API keys → secret key.
   - Optional, in **sonder-ai**: `GROQ_API_KEY` (left blank, summaries are off).
3. Redeploy **sonder-ai**, then **sonder-api**: Deployments → the latest → ⋯ → Redeploy. Environment changes apply only to new deployments.
4. Check:
   - `https://sonder-api-242790.vercel.app/api/v1/health` answers `"status":"ok"` with the database and AI up.
   - `https://sonder-242790.vercel.app` loads stories.

Nothing touches the database schema: the API runs with `migrationsRun: false` and `synchronize: false`, and no migration was run.

## Sample content copied to production (2026-12-22)

Approved by you after the dry run. Full method in `docs/10-deployment.md` §7.6.

- **Backups first**, both verified and kept outside Git in `C:\Users\Haris Mobeen\Documents\sonder-backups\`. Each was read back with `pg_restore --list` (20 tables), and the JSON row counts matched live production:
  - `supabase-prod-2026-12-22T10-54-03.dump` / `.json`: before the dry run
  - `supabase-prod-2026-12-22T10-59-10.dump` / `.json`: just before the insert
- **The insert:** one transaction, insert-only. Every count matched the dry run, and the 3 existing accounts, including the administrator, are unchanged (row fingerprints compared before commit).
- **Production after the copy:**
  - users 3 → 11
  - articles 0 → 40, categories 0 → 5, tags 0 → 64, article_tags 0 → 109
  - article_versions 0 → 108, article_reviews 0 → 4, comments 0 → 15, article_likes 0 → 54
  - ai_suggestions 0 → 8, notifications 0 → 16, article_views 0 → 1,637
  - activity_logs 17 → 59
- **Left out:**
  - the 7 test articles and their only unique tag (`healthcare`)
  - the test community
  - bookmarks
  - login logs and IP hashes
  - the demo admin, whose 3 editorial actions are credited to editor Elena Park
  - your local account on a real address
- **Demo accounts:** they have unusable random passwords, so nobody can sign in as them.
- **Live checks:**
  - the API returns 30 published articles, 5 categories and popular tags
  - the article page works by slug, with comments (one shows "Removed by a moderator", as locally)
  - the Technology tab lists its 6 stories
  - search for "software" returns 10 results
  - related articles come from the tag/category fallback
- **Not checked by Claude:** signing in as the administrator, which needs your password. Its row was proven unchanged.
- **Note:** the AI service's related-articles index is empty (`indexed: 0`). That was already so before the copy: on Vercel the index is held in memory per instance and `AI_REINDEX_ON_START=false`. The app's tag/category fallback covers it.

## Fixed during deployment

- **`ERR_REQUIRE_ESM` on sonder-api.** Vercel loads functions with its own module loader. That loader refuses `require()` of an ES module, though plain Node 24 allows it. `sanitize-html` 2.18.2 loads the ES-module-only `htmlparser2` 12, so every request failed. The fix is the setting `NODE_OPTIONS=--experimental-require-module`; after it, the app loads and reaches config validation. Downgrading `sanitize-html` was rejected: versions 2.17.6 to 2.18.2 fix several XSS bypasses. Documented in `docs/10-deployment.md` §7.2.
- **FastAPI lifespan.** Vercel's Python runtime does run the lifespan: `/health` reports the sample model as loaded. No lazy loading was needed.

## Test results (2026-12-22)

- **sonder-ai:**
  - `/health` 200 `{"status":"ok","model_version":"tfidf-lr-cal-2026.12","recommended_threshold":0.7,"indexed":0}`
  - `/docs` and `/openapi.json` 404
  - `/classify` without a token or with a wrong token → 401
- **sonder-api:**
  - the build is Ready
  - the runtime log shows exactly one start-up error: `Config validation error: "DATABASE_URL" is required. "JWT_ACCESS_SECRET" … "JWT_REFRESH_SECRET" … "SUPABASE_URL" … "SUPABASE_SECRET_KEY" is required`
  - requests answer 500 until those are set
- **sonder:**
  - `/` and `/articles` answer 200 with `data-theme="dark"`
  - the headers `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` are present
  - the animated intro plays on the black default theme
  - `/api/v1/health` is forwarded to sonder-api (its 500 is the API's start-up stop)
- **Local, before pushing:**
  - backend: unit 343/343, e2e 376/376, tsc, lint and build pass
  - frontend: vitest 369/369, tsc, lint and build pass
  - AI: pytest 93 passed
  - `frontend/src/deploy.test.ts` 2/2 after the proxy change

## Still to verify once the secrets are in

- Sign in, the refresh cookie through the `/api` proxy, writing and publishing, AI suggestions, a cover upload of up to 4 MB, related articles, themes and small screens.
- **TRUST_PROXY:** fail sign-in on purpose from two networks; a lock-out on one must not affect the other. If both share it, adjust the value, but never to `true`.
- The transaction pooler (6543) with the CA certificate.

## Commits on the branch

18e3592, 1ec3852, feeeea2 (AI packaging); 0b8b0fb, 90f5ad0 (waitUntil, pool size); 3699dca, 1f0e79a, 7f50f3f (this report); 50345c1 (4 MB covers); a7efe06 (secrets script); efbd73f (docs); 88ec506 (web `/api` → sonder-api); then the docs and report update for this stage.

## Decisions

- Approved 2026-12-22: `UPLOAD_MAX_BYTES=4194304` on Vercel. The local default is unchanged (5242880).
- Approved 2026-12-22: create and deploy all three projects from `feat/vercel-hosting`, with no paid services. `main` is unchanged, and `render.yaml` is unchanged as a fallback.
- Lock-file backup (byte-for-byte, sha256 2e358d3e…): `C:\Users\Haris Mobeen\Documents\sonder-backups\backend-package-lock.original.json`. It is kept until you approve its removal.
