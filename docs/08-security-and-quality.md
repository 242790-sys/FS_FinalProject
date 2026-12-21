# 08 · Security, Testing & Quality

Covers NFR-02 (security), NFR-03 (reliability), NFR-01 (performance) and the testing approach.

## 1. Authentication

| Item | Implementation |
|------|----------------|
| Password hashing | `bcrypt`, cost 12. Compare with `bcrypt.compare`; never log passwords or hashes |
| Password policy | ≥ 8 chars, at least one letter and one digit; max 72 bytes (bcrypt limit) |
| Access token | JWT HS256, 15 min, payload `{ sub, role }` only. Kept in memory on the client (not `localStorage`) |
| Refresh token | Random 256-bit value in an `httpOnly`, `Secure`, `SameSite=Strict` cookie scoped to `/api/v1/auth`; stored as a bcrypt/SHA-256 hash in `users.refresh_token_hash`; rotated on every refresh |
| Logout | Clears cookie and stored hash |
| Role changes / deactivation | Clear `refresh_token_hash` so the user must log in again; `JwtStrategy.validate` re-reads `is_active` and `role` from DB (cached ≤ 30 s, cleared at once when an admin changes them) so a stale token can't keep old rights |
| Login errors | Same message for unknown email and wrong password |
| Rate limiting | `@nestjs/throttler`: login 10/min/IP, register 5/min/IP, global 100/min/IP |

## 2. Authorization

- Global `JwtAuthGuard`; opt-out with `@Public()` — safer default than opt-in.
- `RolesGuard` + `@Roles(...)` on every controller method that needs a role.
- Ownership and state checks in services (author-only, not-own-article for review). Return 404 rather than 403 when revealing existence would leak drafts.
- `status`, `author_id`, `published_at`, counters are never accepted from request bodies (DTO whitelist).
- Community roles (FR-13) are read from the database on every request, after locking the community row, and never come from the token or the request. `test/communities.e2e-spec.ts` runs every endpoint as every kind of user; a new community endpoint belongs in that table.
- Private communities: one function (`canRead` in `community-rules.ts`) decides access. Members and site admins pass; site editors do not. Outsiders see only the name, description, topic and size.
- Community posts and comments (C2): `canTakePart` (active members) for writing, `canModerate` for hiding and deleting others' content. Lists and search use `readableCommunities`, the same rule as `canRead` written as SQL; `test/community-posts.e2e-spec.ts` checks the two agree for every kind of user, so private posts cannot reach search when C3 opens private communities. Posts and comments are plain text rendered by React, never as HTML. Hidden posts lose their title and text for everyone but moderators; deleted ones are 404. Writing is rate-limited per user (`THROTTLE_COMMUNITY_POST_LIMIT`, `THROTTLE_COMMUNITY_COMMENT_LIMIT`).

## 3. Input & output

- DTOs with `class-validator` on every endpoint; `whitelist` + `forbidNonWhitelisted` + `transform`.
- Article HTML sanitised server-side with `sanitize-html` (allow-list: headings, p, lists, blockquote, code/pre, a[href, rel], img[src from our uploads only], strong/em). Links get `rel="noopener noreferrer nofollow"`.
- Comments are plain text; rendered as text (React escapes by default). No `dangerouslySetInnerHTML` except the sanitised article body.
- TypeORM query builder with parameters only; no string-built SQL. Sort fields are mapped from an allow-list.
- `ClassSerializerInterceptor` + `@Exclude()` on `password_hash`, `refresh_token_hash`.

## 4. File uploads (Multer)

- Allowed: `image/jpeg`, `image/png`, `image/webp`; check magic bytes (`file-type`), not only the extension or `Content-Type`.
- Max `UPLOAD_MAX_BYTES` (5 MB locally, 4 MB on Vercel); the web app checks 4 MB before sending. One file per request.
- Stored under `UPLOAD_DIR` with a random UUID filename; original name discarded.
- Served with `X-Content-Type-Options: nosniff`; no SVG uploads (script risk).
- Optional: re-encode with `sharp` to strip metadata and cap width at 1600 px.

## 5. Transport & headers

- HTTPS in every deployed environment; HSTS via `helmet`.
- `helmet()` defaults + a CSP on the frontend host (`default-src 'self'; img-src 'self' data: <api-host>`).
- CORS: only `CORS_ORIGIN`, `credentials: true`.
- Secrets only from env; `.env` git-ignored; `.env.example` with placeholders.

## 6. Reliability

- Multi-table operations in transactions (list in [03 §5](03-database.md#5-transactions-nfr-03)).
- Optimistic status guard (`WHERE status = :expected`) prevents double decisions.
- `AllExceptionsFilter` turns unknown errors into a 500 with a generic message and logs the stack with a request id.
- Process does not crash on a bad request; unhandled promise rejections are logged.
- AI calls: 3 s timeout, no retries in the request path, graceful fallback. The optional summary is the exception: 40 s in total and one retry inside the AI service ([06 §10](06-ai-component.md#10-optional-article-summary-for-editors)).
- Backups: nightly `pg_dump`; restore steps in `README.md`.

### 6.1 Outside AI provider (optional summaries)

- `GROQ_API_KEY` lives only in `ai-service/.env`. It is never sent to the API or browser, logged, or forwarded on a redirect.
- Only the title and text of a submitted story are sent, only when an editor or admin asks; never drafts or personal details.
- Per-user and site-wide daily limits plus a per-minute limit protect the free quota.
- Story text is treated as untrusted: it goes in a separate message from the instructions, the answer must match a fixed JSON shape, and it is rendered as plain text.

## 7. Logging & audit

- Application logs (NestJS Logger / pino) with request id, method, path, status, duration. No tokens, passwords or article bodies in logs.
- Business audit trail in `activity_logs` (FR-12), append-only, admin read-only.

## 8. Testing strategy

| Layer | Tool | What |
|-------|------|------|
| Backend unit | Jest | `WorkflowService` transition rules, version numbering, tag normalisation, slug generation, analytics date bucketing |
| Backend e2e | Jest + Supertest + a test Postgres (docker) | Auth flows; every rule in [05 §3](05-editorial-workflow.md#3-rules-that-must-have-tests); 401/403 per role on each controller; transaction rollback; upload validation |
| Frontend | Vitest + React Testing Library | `ProtectedRoute`, AuthContext refresh logic, editor submit validation, StatusBadge labels, AI panel states |
| AI | pytest | `/classify` shape, low-confidence behaviour, tag filtering, `/related` excludes self; `/summarise` against a local fake provider: retries, quota, bad answers, no key or story text in logs |
| End-to-end (stretch) | Playwright | The demo script in [09](09-roadmap.md#4-demo-script) |
| Performance | autocannon or k6 | 50 VUs on `GET /articles` and search: p95 < 2 s (NFR-01) |

Coverage target: ≥ 80 % lines on `workflow`, `auth`, `versions` modules; no target elsewhere.

## 9. Security checklist (before submission)

- [ ] No secrets in git history.
- [ ] All endpoints have explicit roles or `@Public()`.
- [ ] Each role tested against each workflow endpoint.
- [ ] Article HTML sanitised; XSS payload test in e2e (`<img src=x onerror=alert(1)>` is stripped).
- [ ] Upload rejects a renamed `.exe` / `.svg`.
- [ ] Rate limit returns 429 on login brute force.
- [ ] `npm audit` and `pip-audit` show no high/critical issues.
- [x] Security review of auth, uploads and workflow modules (see `backend/SECURITY-CHECKLIST.md`).
