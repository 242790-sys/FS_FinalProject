# 10 · Free hosting (Vercel + Render + Supabase)

How Sonder runs online at no cost. Local development is unchanged: every setting below is off or local by default.

| Part | Host (free plan) | Config in the repo |
|------|------------------|--------------------|
| Web app (React) | Vercel Hobby | `frontend/vercel.json` |
| API (NestJS) | Render free web service `sonder-api` | `render.yaml` |
| AI service (FastAPI) | Render free web service `sonder-ai` | `render.yaml` |
| Database | Supabase Postgres (free) | migrations, run from your computer |
| Images | Supabase Storage, private bucket `uploads` | `UPLOAD_STORAGE=supabase` |

```
browser ──► Vercel  /            → index.html and assets
               └──  /api/*       → https://sonder-api.onrender.com/api/*  (same origin: the refresh cookie works)
                                     ├─► Supabase Postgres (session pooler, verified TLS)
                                     ├─► Supabase Storage (images)
                                     └─► https://sonder-ai.onrender.com  (token-protected)
```

## 1. Limits of the free plans

- **Render** sleeps a service after 15 minutes without traffic; the next request waits about a minute while it starts. 512 MB memory, 0.1 CPU, and the disk is wiped on every restart (so images live in Supabase). The free workspace includes 750 instance hours, 5 GB outbound bandwidth and 500 build minutes a month. Running out suspends or stops the services until the next month; it is only billed if a payment method is on file, so **do not add one**. Do not add "keep awake" pingers: two services awake all month need about 1,490 hours.
- **Vercel** forwards `/api/*` and waits up to 120 seconds for an answer. While a sleeping API starts, the web app waits for `GET /api/v1/health` before it sends a request and shows "Starting Sonder…" (`frontend/src/api/wake.ts`, on only when built with `VITE_WAKE_CHECK=true`). Requests are never retried, so a form is never sent twice. A Hobby team that goes over a limit is paused, not billed.
- **Supabase** free projects pause after a week without activity and have no automatic backups: take a `pg_dump` yourself (§6). 500 MB database, 1 GB storage, 5 GB egress a month (every image a visitor's browser has not cached yet is read from Supabase by the API).
- Hobby plans are for non-commercial use.

## 2. AI model choice

The classifier on Render is trained during the build on the small sample corpus in `ai-service/data/sample` (80 original short texts, 5 topics). The BBC dataset used for the report's model has a research-only licence and is not in Git, so it is not used online.

Measured on the 445-article BBC test split (the same split as the report):

| Model | Accuracy | Macro F1 | Suggestions shown as low-confidence |
|-------|---------:|---------:|------------------------------------:|
| Trained on BBC (local, report) | 98.9 % | 0.988 | 2 % |
| Trained on sample corpus (online) | 92.4 % | 0.922 | 20 % |

The online model is weaker but still useful: suggestions above its recommended threshold (0.70, set as `AI_LOW_CONFIDENCE` in `render.yaml`) are right 98.3 % of the time, and editors always decide (AI never publishes). Tag suggestions come from the same code; about 62 % of suggested tags match the BBC-trained service. The local BBC-trained model is not changed.

## 3. One-time setup

You need free accounts at Supabase, Render and Vercel, and the repository on GitHub. Keep every secret in the host's settings only, never in Git.

### 3.1 Supabase

1. Create a project in the region closest to the Render region (`render.yaml` uses Singapore, so pick Southeast Asia (Singapore)). Save the database password in your password manager.
2. **Turn off the Data API** (Integrations → Data API → *Enable Data API* off). Sonder never uses it, and with it on, every table the migrations create in `public` (including password hashes) can be readable and writable by anyone with the project's public key. §3.2 also removes those grants, and §4 checks both.
3. **Connection string:** Connect → *Session pooler* (IPv4; the direct host is IPv6-only and Render cannot reach it). Copy it exactly from the dialog (the host cannot be guessed from the region); it looks like `postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`. Do not add `sslmode`.
4. **Certificate:** Database settings → SSL configuration → download the CA certificate. Its PEM text is `DATABASE_CA_CERT`; with it the API checks the server certificate fully. Without it, the API and the scripts refuse to connect to a hosted database at all. If the same page offers *Enforce SSL on incoming connections*, turn it on.
5. **Storage:** create a bucket named `uploads`, **not public** (the API reads images and serves them under its own address, as locally).
6. **Secret key:** Project settings → API keys → a secret key (`sb_secret_…`). It is `SUPABASE_SECRET_KEY` and goes only to Render. Never put it in the web app.

### 3.2 Database tables and the administrator (from your computer)

Run in PowerShell. The values are read hidden and only live in this window; `backend/.env` is not used for them.

```powershell
cd backend
$u = Read-Host 'Supabase session pooler URL' -AsSecureString
$env:DATABASE_URL = [Net.NetworkCredential]::new('', $u).Password
$env:DATABASE_CA_CERT = Get-Content -Raw 'C:\path\to\prod-ca-2021.crt'
npm run migration:run
```

Then, in Supabase's SQL editor, remove the Data API roles' access to Sonder's tables, now and for tables later migrations add:

```sql
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
```

The API connects as `postgres`, the tables' owner, so it is not affected.

Then create the only administrator (a new password, at least 14 characters with letters, digits and a symbol, not used anywhere else):

```powershell
$env:ADMIN_NAME = 'Your Name'
$env:ADMIN_EMAIL = 'you@your-domain'
$p = Read-Host 'New administrator password' -AsSecureString
$env:ADMIN_PASSWORD = [Net.NetworkCredential]::new('', $p).Password
npm run admin:create
```

`admin:create` refuses demo addresses, weak passwords, an email that already has an account, and a second administrator. The demo seed (`npm run seed`) refuses any database that is not on this computer, so the demo accounts can never reach production. Close the PowerShell window afterwards so the values are gone. Categories are added by the administrator in the app (Admin → Taxonomy).

### 3.3 Render

1. New → Blueprint → pick the repository. Render reads `render.yaml` and creates `sonder-api` and `sonder-ai`; it generates the JWT secrets and the shared AI token.
2. Fill in the values it asks for. Do not add a payment method to the Render workspace (§1).

| Key | Value |
|-----|-------|
| `DATABASE_URL` | session pooler URL (§3.1) |
| `DATABASE_CA_CERT` | the certificate's PEM text (required: without it the API refuses to start) |
| `CORS_ORIGIN` | the Vercel address, e.g. `https://sonder.vercel.app` |
| `TRUST_PROXY` | `2` to start (Vercel, then Render's proxy); check it in §4 |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | the secret key |
| `AI_SERVICE_URL` | `https://sonder-ai.onrender.com` (the AI service's address) |
| `GROQ_API_KEY` | optional; blank turns article summaries off |

3. Deploys are manual (`autoDeployTrigger: off`). Deploy `sonder-ai` first, then `sonder-api`.
4. Check: `https://sonder-api.onrender.com/api/v1/health` returns `{"status":"ok","db":"up","ai":"up"}`.

The AI service keeps its related-articles index in memory. When it restarts on its own, the API notices the empty index on the next health check and rebuilds it in the background.

### 3.4 Vercel

1. If Render gave the API another address, put it in `frontend/vercel.json` (`/api/:path*` destination) and commit.
2. New project → the repository → Root Directory `frontend`. Project settings → Build → Node.js version **24.x** (the version Sonder is tested with; new projects default to a newer one). `vercel.json` sets the build (`VITE_WAKE_CHECK=true npm run build`), the `/api` forwarding and the fallback to `index.html` for app pages. Do not set `VITE_API_URL`: the app must call `/api/v1` on its own origin.
3. Put the final Vercel address in Render's `CORS_ORIGIN`.
4. Vercel deploys on every push to the main branch, while Render deploys only when you start it. When a change touches both, deploy Render first.
5. Leave *Deployment Protection* at its default (Vercel Authentication for previews): preview builds also forward `/api` to the production API.

## 4. Checks after the first deploy

- [ ] Sign in as the administrator, sign out, sign in again after closing the tab (refresh cookie works through Vercel).
- [ ] Upload a cover image, then restart `sonder-api` in Render: the image still shows (Supabase Storage).
- [ ] Open the site after 20 quiet minutes: "Starting Sonder…" appears, then the page loads.
- [ ] Article editor: AI suggestions appear (may take a minute after the AI service wakes).
- [ ] **Data API is closed:** with the project's public (anon/publishable) key, `curl.exe -H "apikey: <public key>" https://<ref>.supabase.co/rest/v1/users?select=email` must not return any rows.
- [ ] Upload a cover image just under 4 MB (the web app's limit): it must save (Vercel forwards the upload; its size limit for forwarded requests is not documented).
- [ ] **TRUST_PROXY:** the rate limits must see each visitor's own address. Vercel replaces `X-Forwarded-For` with the visitor's address and Render's proxy adds Vercel's, so start with `2`. Check it by failing sign-in on purpose from two networks (e.g. phone data and Wi-Fi): a lock-out on one must not affect the other. If it does, the value is too low; never use `true`, which lets visitors fake their address. The API's own address (`sonder-api.onrender.com`) stays reachable without Vercel, and requests sent there can choose the address the rate limit sees; sign-in stays protected by bcrypt and the 14-character administrator password.
- [ ] After 20 quiet minutes, Render shows both services as spun down (Render's own health checks must not keep them awake, or the free hours run out mid-month).
- [ ] `https://sonder-ai.onrender.com/docs` returns 404 (docs are off in production).

## 5. Keeping local development unchanged

| Setting | Local (default) | Hosted |
|---------|-----------------|--------|
| `UPLOAD_STORAGE` | `local` (`UPLOAD_DIR`) | `supabase` |
| `DATABASE_CA_CERT` | unset (no TLS for a database on this computer) | Supabase CA (required) |
| `VITE_WAKE_CHECK` | unset (off) | `true` (set by `vercel.json`) |
| AI model | `ai-service/models` as trained by you | sample corpus, trained at build |

## 6. Backups and rollback

- Before and after each deploy that adds migrations: `pg_dump --format=custom` with the session pooler URL, kept outside Git. After a migration that adds tables, run the `REVOKE` statements of §3.2 again (they are safe to repeat).
- A bad API or AI deploy: Render → the service → Deploys → *Rollback* to the last good one. A migration is undone with `npm run migration:revert` (same PowerShell setup as §3.2), only after a backup.

## 7. All on Vercel (no payment card)

Render asks new workspaces for a card before it creates any service, even a free one. This route keeps everything on Vercel Hobby (no card; a team over a limit is paused, not billed) with the same Supabase project. `render.yaml` stays for the Render route.

| Vercel project | Root Directory | Runs |
|----------------|----------------|------|
| `sonder-ai` | `ai-service` | FastAPI as a Python function (`app/main.py`) |
| `sonder-api` | `backend` | NestJS as a Node function (`src/main.ts`) |
| `sonder` | `frontend` | the static React build; forwards `/api/*` to `sonder-api` |

Order: `sonder-ai`, then `sonder-api` (it needs the AI address), then `sonder` (it needs the API address). Create each with *Add New → Project*, pick the repository and set the Root Directory; leave the framework as detected. Every value marked *Sensitive* is typed straight into Vercel and never into Git, chat or a terminal; `scripts/new-vercel-secrets.ps1` creates `AI_SERVICE_TOKEN`, `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` and puts each on the clipboard without printing it.

### 7.1 `sonder-ai`

- **Dependencies:** Vercel installs `requirements.txt`, which holds only what the service needs (about 280 MB installed, under the 500 MB limit for Python functions). Training, evaluation and test packages are in `requirements-dev.txt`.
- **Python:** `.python-version` (3.15).
- **Model:** `models-sample/` holds the classifier trained on the bundled sample corpus (licence-clean, the same model the Render build trains: `python training/train.py --data data/sample --out models-sample`). Retrain it with the scikit-learn version pinned in `requirements.txt`; `tests/test_deploy.py` checks both. The BBC-trained files in `models/` are git-ignored and listed in `.vercelignore` and `vercel.json` `excludeFiles`, so they are never uploaded.
- **Environment (Vercel → Settings → Environment Variables, Production):**

| Key | Value |
|-----|-------|
| `MODEL_DIR` | `models-sample` (a relative path is read from the `ai-service` folder) |
| `AI_ENV` | `production` (turns off `/docs`) |
| `AI_SERVICE_TOKEN` | a long random value, marked *Sensitive*; the API gets the same value |
| `GROQ_API_KEY` | optional, *Sensitive*; blank turns summaries off |

- **Check:** `/health` answers `{"status":"ok", …, "recommended_threshold":0.7}`, `/docs` returns 404, and `POST /classify` without the token returns 401.
- **Related articles:** the index lives in the function's memory. A new instance starts empty and the API refills it (§7.2), so right after a cold start related articles may use the tag fallback.

### 7.2 `sonder-api`

- **Node:** Settings → Build → Node.js version **24.x**, and `NODE_OPTIONS=--experimental-require-module` (below). Vercel loads the API with its own module loader, which refuses to `require()` an ES module unless that flag is set, even on Node 24. `sanitize-html` needs it: since 2.17.6 it loads the ES-module-only `htmlparser2` 12. Without the flag every request fails with `ERR_REQUIRE_ESM`. Do not downgrade `sanitize-html` to avoid this: 2.17.6 to 2.18.2 fix several XSS bypasses.
- **Database:** use Supabase's **transaction pooler** (Connect → Transaction pooler, port 6543), not the session pooler: every function instance opens its own pool, and the transaction pooler shares a few server connections among many clients. `DATABASE_POOL_MAX=3` keeps each instance small. TLS is verified against `DATABASE_CA_CERT` exactly as on Render (no `sslmode` in the URL). Migrations are not run by Vercel; run them from your computer (§3.2) before a deploy that needs them.
- **Background indexing:** functions are frozen once a response is sent, so the API hands background reindexing to `waitUntil` (`@vercel/functions`); outside Vercel it does nothing. `AI_REINDEX_ON_START=false` because there is no lasting start-up; the first `GET /api/v1/health` (the site calls it on load) sees the AI's empty index and rebuilds it, and each publish upserts its article.
- **Environment (Production):**

| Key | Value |
|-----|-------|
| `NODE_ENV` | `production` |
| `NODE_OPTIONS` | `--experimental-require-module` |
| `DATABASE_URL` | *Sensitive*: transaction pooler URI (port 6543) with the database password |
| `DATABASE_CA_CERT` | *Sensitive*: the Supabase CA certificate (whole PEM text) |
| `DATABASE_POOL_MAX` | `3` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | *Sensitive*: two different random values |
| `CORS_ORIGIN` | the `sonder` address, e.g. `https://sonder-242790.vercel.app` |
| `TRUST_PROXY` | `1` to start; check it (§7.4) |
| `UPLOAD_STORAGE` | `supabase` |
| `UPLOAD_MAX_BYTES` | `4194304` (4 MB: Vercel refuses request bodies over 4.5 MB) |
| `SUPABASE_URL` | *Sensitive*: `https://<ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | *Sensitive*: the project's secret key |
| `SUPABASE_BUCKET` | `uploads` |
| `AI_SERVICE_URL` | the `sonder-ai` address |
| `AI_SERVICE_TOKEN` | *Sensitive*: the same value as in `sonder-ai` |
| `AI_LOW_CONFIDENCE` | `0.7` |
| `AI_TIMEOUT_MS` | `10000` (a cold AI function needs a few seconds to load the model) |
| `AI_REINDEX_ON_START` | `false` |

- **Check:** `/api/v1/health/live` answers ok; `/api/v1/health` reports the database and the AI as up.
- **Limits of this route:** rate limits and the dashboard cache are kept per function instance, so with several warm instances a limit is somewhat looser. Uploads are 4 MB at most (the web app checks this before sending).

### 7.3 `sonder`

- **Node:** 24.x. No environment variables: `vercel.json` builds with `VITE_WAKE_CHECK=true`.
- **API forwarding:** `vercel.json` sends `/api/:path*` to the `sonder-api` address. Set it to the address Vercel actually gave the API project, commit, then deploy. The browser only talks to `sonder`'s own origin, so the refresh cookie (`SameSite=Strict`, path `/api/v1/auth`) works as before.
- Put the final `sonder` address in `sonder-api`'s `CORS_ORIGIN` and redeploy the API.

### 7.4 Checks

- Everything in §4 that is not about Render, with these changes: covers up to 4 MB save and a bigger one is refused with a message; `https://<sonder-ai>/docs` returns 404.
- **TRUST_PROXY:** fail sign-in on purpose from two networks; a lock-out on one must not affect the other. If both share it, the API sees one address for everyone: report it and adjust the value (never `true`).
- A cover image still shows after a new API deploy (Supabase Storage).
- Related articles appear for a published story (they may show tag matches for a minute after a cold start).

### 7.5 Deploys and rollback

- Each project deploys on a push to the main branch; preview deployments are built for other branches. When a change touches several parts, the API reads the AI and the web app reads the API, so a breaking change goes AI → API → web.
- **Rollback:** Vercel → the project → Deployments → a previous good deployment → *Instant Rollback* (no rebuild). A migration is undone with `npm run migration:revert` (§3.2), only after a backup (§6).
- Back to Render: `render.yaml` is unchanged, and `frontend/vercel.json` would point `/api` back to the Render address.

### 7.6 Sample content on the production database

The demo seed (`npm run seed`) refuses hosted databases, because every demo account shares one known password. On 2026-12-22 the sample content of the local database was copied to Supabase instead, insert-only, with a one-off tool kept outside the repository.

**Copied:**

| Table | Rows |
|---|---:|
| `users` | 8 |
| `categories` | 5 |
| `tags` | 64 |
| `articles` | 40 |
| `article_tags` | 109 |
| `article_versions` | 108 |
| `article_reviews` | 4 |
| `comments` | 15 |
| `article_likes` | 54 |
| `ai_suggestions` | 8 |
| `notifications` | 16 |
| `article_views` | 1,637 |
| `activity_logs` | 42 |

- **Accounts:** the 8 demo accounts are the 2 editors, 3 writers and 3 readers. They keep their `@sonder.test` addresses, names and bios.
- **Passwords:** each account has a bcrypt hash of a random value that was never stored, so nobody can sign in as them.
- **Tokens and log-ins:** no refresh token or last-login time was copied.
- **Demo admin:** `admin@sonder.test` was not copied. Its 3 editorial actions (1 publish, 1 review, 1 moderation) are credited to the demo editor `editor1@sonder.test`.
- **Articles:** the 40 seed articles are 30 published, 4 drafts and 6 in the review states. Their ids, timestamps and current versions are kept.

**Not copied:**
- the 7 local test articles (`[API test]`, `[M9 test]`, "TestStory", and 5 already deleted)
- the only tag unique to them (`healthcare`)
- the test community and its post, comment and members
- bookmarks, AI summaries (none), login and other non-article activity logs, and IP hashes
- the one local account with a real address

The `[M9 test]` cover image exists only in the local `uploads` folder.

**How it ran:**
1. **Check the schema.** Production already had all 14 migrations, and every table's columns matched local. No migration or schema change was run.
2. **Back up.** Production was backed up before the read-only dry run, and again just before the insert. The `pg_dump --format=custom` copy (session pooler, CA-verified TLS) was read back with `pg_restore --list` (20 tables). The JSON export of every table was re-read, and its row counts matched live production. Both are kept outside Git in the owner's `Documents\sonder-backups` folder. They contain password hashes, so keep them private.
3. **Dry run.** A read-only transaction worked out every insert and skip, and checked for conflicts:
   - a demo email already in production
   - a taken id
   - an article slug already used
   - a category or tag that already exists (it would be reused by slug or name, not duplicated)
4. **Insert.** One transaction, using `INSERT … SELECT FROM json_populate_recordset(…) ON CONFLICT DO NOTHING`. Views and logs have serial ids, so they use `WHERE NOT EXISTS` on their natural key. Nothing is updated or deleted, except recounting `like_count`, `comment_count` and `view_count` on the 40 new articles. The transaction rolls back if:
   - any insert count differs from the plan
   - any table has fewer rows afterwards
   - any production `users` row that existed before (fingerprinted with `md5` of the row) changed
5. **Rehearse first.** The tool ran end to end on the e2e test database, which every e2e run truncates. A second run inserted 0 rows.

**Production counts after the copy:**
- users 11 (3 existing + 8)
- articles 40, categories 5, tags 64, comments 15
- article_tags 109, article_versions 108, article_reviews 4, article_likes 54
- ai_suggestions 8, notifications 16, article_views 1,637
- activity_logs 59 (17 existing + 42)
- communities, bookmarks and AI summaries 0

All 3 accounts that existed before, including the administrator, are byte-for-byte unchanged.

**To undo:** restore the latest dump in that folder with `pg_restore --data-only` into a fresh database, or delete the copied rows by their ids. Do either only after taking a new backup.

