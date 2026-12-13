# Security checklist (M9)

Review of `docs/08-security-and-quality.md` §9 plus the hardening items for M9, for `backend/` and
`ai-service/`. Status: **Done**, **Partial** (works, with a stated limit) or **Open**. Checked 2026-12-13.

## docs/08 §9

| Item | Status | Evidence |
|------|--------|----------|
| No secrets in git history | Done (not a git repo yet) | Root `.gitignore` ignores `.env`, `.env.*` (keeps `.env.example`), `uploads/`, `backups/`, `*.dump`; `backend/` and `ai-service/` have their own `.gitignore` with `.env`. No hard-coded secrets in `src/` (grep for literal password/secret/token assignments: none). Config refuses to start without `JWT_*` secrets ≥ 32 chars (`src/config/env.validation.ts`). Re-check `git log -p` once the repo is created. |
| All endpoints have explicit roles or `@Public()` | Done | Global `JwtAuthGuard` + `RolesGuard` (`src/app.module.ts`): routes are authenticated unless `@Public()`. Route scan of the running module graph: 16 public (reads, login/register/refresh, health, view beacon), 36 with `@Roles`, 14 "any signed-in user" by design (own profile/password, logout, `me`, notifications, like/unlike, comment/feedback create, comment delete with ownership check in the service). |
| Each role tested against each workflow endpoint | Done | `test/workflow.e2e-spec.ts` (writer → `/review` 403, reader → `/publish` 403, `it.each` role × endpoint matrices, own-article review 403, other writer's article 404, editors/admins allowed). |
| Article HTML sanitised; XSS e2e | Done | `src/common/utils/html.ts` sanitiser; `test/articles.e2e-spec.ts` posts `<img src=x onerror=alert(1)><script>…` and asserts no `onerror|script|alert` remains. |
| Upload rejects a renamed `.exe` / `.svg` | Done | Magic-byte check (`src/modules/uploads/image-type.ts`, JPEG/PNG/WebP only); `test/uploads.e2e-spec.ts` "rejects a renamed .exe with 415" and the SVG-with-`onload` case. Size limit `UPLOAD_MAX_BYTES` (413). Served with `X-Content-Type-Options: nosniff`, file names restricted by `UPLOAD_FILE_PATTERN` (no path traversal). |
| Rate limit returns 429 on login brute force | Done | `@Throttle` on login (10/min/IP) and register (5/min/IP), global 100/min/route/IP, per-user comment limit; `test/throttle.e2e-spec.ts` "returns 429 after 10 login attempts in a minute". Failed logins are now in the activity log (`USER_LOGIN_FAILED`, reason only). |
| `npm audit` / `pip-audit` no high/critical | Partial | `npm audit --omit=dev`: **0 high, 0 critical**, 3 moderate (`minimatch` via `glob` via `typeorm`; the only fix is `typeorm@1.x`, a breaking upgrade, so not applied; it affects glob patterns in TypeORM's CLI/entity loading, not request handling). `pip-audit` is not installed in `ai-service/.venv`; it was not installed (would need a download). Run `pip install pip-audit; pip-audit -r requirements.txt` before submission. |
| `security-audit` skill over auth, uploads, workflow | Partial | Manual review of the same areas recorded in this file (tokens, cookies, uploads, guards, errors). The skill itself was not run in this session. |

## Hardening items

| Item | Status | Evidence |
|------|--------|----------|
| Security headers (helmet) | Done | `app.use(helmet())` in `src/app.setup.ts`. Verified in production mode: CSP present, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, no `X-Powered-By`. |
| CORS allow-list | Done | `CORS_ORIGIN` comma list → `enableCors({ origin: [...], credentials: true })`. A request with `Origin: https://evil.example` got no `Access-Control-Allow-Origin`. |
| Refresh cookie flags | Done | `HttpOnly; Secure (NODE_ENV=production); SameSite=Strict; Path=/api/v1/auth`, verified on `node dist/main` with `NODE_ENV=production`. Visitor cookie `sid_v`: `HttpOnly; SameSite=Lax; Secure` in production. |
| Token handling | Done | Short access JWT (15 m) in memory on the client; refresh token rotated on every use with a guarded update (reuse loses), stored hashed; logout revokes. Passwords bcrypt cost 12; unknown-email logins compare against a dummy hash (timing). |
| Error leakage | Done | `AllExceptionsFilter`: one error shape; unknown errors → generic 500 (stack only in the server log); Nest's "Cannot GET /x" replaced. **Fixed in M9:** malformed JSON bodies returned the raw `JSON.parse` text; they now return `400 MALFORMED_JSON` "The request body is not valid JSON." (unit test in `all-exceptions.filter.spec.ts`). |
| Input validation | Done | Global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`); no DTO accepts `status`; body size limited by the Express JSON default (100 kB). |
| Client IP behind a proxy | Done (new) | `TRUST_PROXY` env (default off) sets Express `trust proxy`, so throttling and hashed IPs use the client IP behind a reverse proxy rather than the proxy's. |
| Audit log content | Done | Activity-log `meta` never holds passwords, tokens, emails typed at login, or article bodies (asserted in `test/activity-logs.e2e-spec.ts`); IPs are stored as a keyed HMAC, shown truncated. Logs are append-only. |
| SQL injection | Done | TypeORM parameters / QueryBuilder everywhere; search uses `websearch_to_tsquery` with bound parameters; `test/search.e2e-spec.ts` injection-like input. |
| AI service exposure | Done | Every endpoint except `/health` requires `X-Internal-Token` (constant-time compare; unset token → all 401); request sizes bounded by Pydantic `max_length`; no DB access. **New:** `AI_ENV=production` disables `/docs`, `/redoc`, `/openapi.json` (`tests/test_api.py`). Bind to `127.0.0.1` / private network (README Deployment). |
| Backups | Done | `scripts/backup-db.ps1` / `restore-db.ps1`; password passed to `pg_dump` via `PGPASSWORD` for the child only, never printed; dumps git-ignored. |

## Open / follow-ups

- Run `pip-audit` and the `security-audit` skill before submission.
- TypeORM 1.x upgrade would clear the 3 moderate `npm audit` findings (breaking; not done).
- The in-memory throttler and analytics cache are per process; with several API instances use a shared store.
