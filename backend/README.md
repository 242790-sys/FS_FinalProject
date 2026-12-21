# Sonder API (backend)

NestJS 11 + TypeORM 0.3 + PostgreSQL. Milestones M0 (foundations), M1 (auth and roles), M2 (articles and drafts), M3 (editorial workflow), M4 (versioning and integrity), M5 (comments, notifications, likes), M6 (AI classification and recommendations, API side) M7 (search and discovery) and M8 (views and analytics).
Specs: `../docs/02-architecture.md`, `../docs/03-database.md`, `../docs/04-api.md`, `../docs/08-security-and-quality.md`.

## Setup

Requires Node 20+ (developed on Node 24) and PostgreSQL 16+ with the `citext` extension available.

```powershell
cd backend
copy .env.example .env      # then fill in real values (never commit .env)
npm install
# one-time: create role + databases (prompts for the postgres superuser password)
powershell -ExecutionPolicy Bypass -File ..\scripts\setup-local-db.ps1
npm run migration:run
npm run seed
npm run start:dev           # http://localhost:3000/api/v1
```

Health check: `GET http://localhost:3000/api/v1/health` → `{ "status": "ok", "db": "up", "ai": "up" | "down" }`.

## Environment

All keys are validated at start-up with Joi (`src/config/env.validation.ts`); the app refuses to start
if a required key is missing. See `.env.example` for the full list. Extra optional keys:

| Key | Default | Purpose |
|-----|---------|---------|
| `THROTTLE_GLOBAL_LIMIT` | 100 | Requests per minute per IP per route |
| `THROTTLE_LOGIN_LIMIT` | 10 | `POST /auth/login` per minute per IP |
| `THROTTLE_REGISTER_LIMIT` | 5 | `POST /auth/register` per minute per IP |
| `THROTTLE_COMMENT_LIMIT` | 10 | `POST /articles/:id/comments` and `/feedback` per minute **per user** |
| `THROTTLE_SUMMARY_LIMIT` | 5 | `POST /articles/:id/ai/summary` per minute **per user**, failed attempts included |
| `THROTTLE_COMMUNITY_JOIN_LIMIT` | 10 | `POST /communities/:id/join` per minute **per user** |
| `THROTTLE_COMMUNITY_POST_LIMIT` | 5 | `POST /communities/:id/posts` per minute **per user** |
| `THROTTLE_COMMUNITY_COMMENT_LIMIT` | 10 | `POST /community-posts/:id/comments` per minute **per user** |
| `AI_SUMMARY_DAILY_LIMIT` | 40 | AI summaries in any 24 hours for all of Sonder (0 = off) |
| `AI_SUMMARY_USER_DAILY_LIMIT` | 10 | AI summaries in any 24 hours per user |
| `THROTTLE_VIEW_LIMIT` | 30 | `POST /articles/:id/view` per minute per IP (the IP is never stored) |
| `ANALYTICS_CACHE_TTL_MS` | 60000 | In-memory cache for `/analytics/editor` and `/analytics/admin` aggregates, per range (0 = off) |
| `DB_TARGET` | – | Set to `test` to run migrations/seed against `DATABASE_URL_TEST` |
| `AI_LOW_CONFIDENCE` | 0.65 | Top confidence below this → `lowConfidence: true` in suggestions (chosen on validation data, see `ai-service/reports/evaluation.md` §5) |
| `TRUST_PROXY` | `false` | Express `trust proxy`: hop count (e.g. `1`) or subnet list when behind a reverse proxy, so rate limits and hashed IPs see the client |
| `AI_REINDEX_ON_START` | `true` (`false` when `NODE_ENV=test`) | Full `/reindex` of published articles after the API starts listening |

## Scripts

| Script | What it does |
|--------|--------------|
| `npm run start:dev` | Watch mode on port `PORT` (3000) |
| `npm run build` / `npm run start:prod` | Compile to `dist/` and run it |
| `npm run lint` | ESLint (type-aware) + Prettier check |
| `npm run format` | Prettier write |
| `npm test` | Jest unit tests (`src/**/*.spec.ts`), no database needed |
| `npm run test:e2e` | Supertest e2e tests (`test/*.e2e-spec.ts`) against `DATABASE_URL_TEST`; migrates and truncates it automatically |
| `npm run load-test` | NFR-01 load check with autocannon against a running API (see M7 below) |
| `npm run migration:run` | Apply pending migrations (`DB_TARGET=test` for the test DB) |
| `npm run migration:revert` | Revert the last migration |
| `npm run migration:generate -- src/database/migrations/<Name>` | Generate a migration from entity changes |
| `npm run migration:create -- src/database/migrations/<Name>` | Empty migration file |
| `npm run seed` | Idempotent demo data: users (by email), categories (by slug), 30 published articles + 4 drafts + 6 workflow articles (3 in review, 1 changes requested, 1 approved, 1 rejected, with review rows) with tags (by deterministic id), and version history (published: v1 SAVE, v2 SUBMIT, v3 PUBLISH; workflow: v1, v2 SUBMIT, which their review rows reference; drafts: v1, the first two also v2), plus (M5) 12 comments incl. replies, one hidden comment and an editorial feedback thread, likes on published articles, and 10 sample notifications for writers/editors; `like_count` / `comment_count` are recomputed from the rows; plus (M6) 8 `ai_suggestions` on submitted seed articles (some accepted, some rejected, one never acted on; `final_category_label` = the category's ai_label) so `/admin/ai/metrics` has data |

Migrations are hand-written in `src/database/migrations/`; `synchronize` is always off.

## Seeded accounts

All seeded accounts use the password in `SEED_PASSWORD` from your `.env` (it must meet the password policy).
Re-running the seed resets their name, role, bio and password and reactivates them.

| Role | Email |
|------|-------|
| ADMIN | `admin@sonder.test` |
| EDITOR | `editor1@sonder.test`, `editor2@sonder.test` |
| WRITER | `writer1@sonder.test`, `writer2@sonder.test`, `writer3@sonder.test` |
| READER | `reader1@sonder.test`, `reader2@sonder.test`, `reader3@sonder.test` |

## Layout

```
src/
├── main.ts, app.module.ts, app.setup.ts   # bootstrap, global guards/pipe/filter, helmet/CORS/cookies
├── config/                                # typed config + Joi schema
├── database/                              # data-source.ts (CLI), migrations/, seeds/
├── common/                                # decorators, guards, filters, pipes, dto, security helpers
└── modules/
    ├── auth/            # register, login, refresh, logout, me, JwtStrategy
    ├── users/           # /users/me, /users/:id/profile, /admin/users
    ├── activity-logs/   # ActivityLogService.record(), GET /admin/activity-logs
    ├── categories/      # public list with counts, admin CRUD
    ├── tags/            # prefix search, popular, admin rename/delete, normalisation
    ├── articles/        # drafts CRUD, public feed/search (article-search.ts), cover upload, editing rules
    ├── search/          # GET /search/facets, GET /authors (autocomplete)
    ├── workflow/        # TRANSITIONS table, WorkflowService (only writer of articles.status), ports
    ├── reviews/         # submit / review / publish endpoints, queues, review history
    ├── versions/        # article_versions snapshots, history endpoints, restore
    ├── notifications/   # NotificationsService (the real NotificationsPort), bell endpoints
    ├── comments/        # public comments, editorial feedback, moderation
    ├── likes/           # like / unlike, likedByMe
    ├── uploads/         # Multer interceptor, magic-byte check, sharp re-encode, GET /uploads/:file
    ├── ai/              # AiClient, suggestions, related articles + fallback, index sync, metrics, AiSuggestPort adapter
    └── health/
```

## Auth and session behaviour

- Passwords: bcrypt cost 12; policy ≥ 8 characters, at least one letter and one digit, ≤ 72 bytes.
- Access token: JWT HS256, `JWT_ACCESS_TTL` (15m), payload `{ sub, role }`. Send as `Authorization: Bearer …`.
- Refresh token: `<userId>.<expiresAtMs>.<256 random bits>` in the `refresh_token` cookie
  (`HttpOnly`, `SameSite=Strict`, `Path=/api/v1/auth`, `Secure` in production), lifetime `JWT_REFRESH_TTL`.
  Only an HMAC-SHA256 of it (keyed with `JWT_REFRESH_SECRET`) is stored in `users.refresh_token_hash`.
  It is rotated on every `POST /auth/refresh`; the previous token stops working.
- One refresh session per user: logging in on a second device replaces the first device's refresh token
  (the first device keeps working until its access token expires, then must log in again).
- `POST /auth/login` and `POST /auth/refresh` both return `{ accessToken, user }`.
- Every authenticated request re-reads the user's `role` and `is_active` (cached ≤ 30 s, and invalidated
  immediately when an admin changes them), so role changes and deactivation apply to existing tokens.
- Role change and deactivation clear the user's refresh token. A deactivated user gets
  `403 ACCOUNT_DEACTIVATED` on login and `401` on any request with an old access token.
- Changing your password (`PATCH /users/me/password`) keeps the current session.
- Admins cannot change their own role or status (`403 CANNOT_CHANGE_OWN_ROLE` / `CANNOT_CHANGE_OWN_STATUS`).

## Errors

Every error has this shape (`AllExceptionsFilter`):

```json
{ "statusCode": 400, "error": "VALIDATION_ERROR", "message": "…", "details": [{ "field": "email", "message": "…" }],
  "path": "/api/v1/auth/register", "timestamp": "2026-12-13T10:00:00.000Z" }
```

Error codes used so far: `VALIDATION_ERROR`, `MALFORMED_JSON`, `UNAUTHORIZED`, `TOKEN_EXPIRED`,
`INVALID_CREDENTIALS`, `INVALID_REFRESH_TOKEN`, `ACCOUNT_DEACTIVATED`, `FORBIDDEN`, `NOT_FOUND`,
`EMAIL_TAKEN`, `INVALID_CURRENT_PASSWORD`, `CANNOT_CHANGE_OWN_ROLE`, `CANNOT_CHANGE_OWN_STATUS`,
`CONFLICT`, `TOO_MANY_REQUESTS`, `INTERNAL_ERROR`, and from M2: `ARTICLE_LOCKED`, `NOT_ARTICLE_AUTHOR`,
`TOO_MANY_TAGS`, `CATEGORY_EXISTS`, `CATEGORY_IN_USE`, `TAG_EXISTS`, `FILE_REQUIRED`, `INVALID_UPLOAD`,
`FILE_TOO_LARGE` (413), `UNSUPPORTED_FILE_TYPE` (415), and from M3: `INVALID_TRANSITION` (409),
`CANNOT_REVIEW_OWN_ARTICLE` (403), `FEEDBACK_REQUIRED` (400), `ARTICLE_INCOMPLETE` (422, with `details`). M4 adds
no new codes (restore uses `NOT_FOUND`, `NOT_ARTICLE_AUTHOR`, `ARTICLE_LOCKED`, `CONFLICT`). M5 adds
`COMMENTS_CLOSED` (409) and `INVALID_PARENT` (400, with a `parentId` detail). M6 adds `AI_UNAVAILABLE` (503) and
`AI_NEEDS_CONTENT` (422).

## Articles, categories, tags and uploads (M2)

Endpoints (prefix `/api/v1`; roles as in `../docs/04-api.md`):

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/articles` | Public | PUBLISHED only. `?q=&category=<slug>&tags=a,b&tagMode=any\|all&author=<uuid>&from=&to=&sort=newest\|oldest\|popular\|relevance&page=&limit=` (details in M7 below) |
| GET | `/articles/slug/:slug` | Public | Published article with body |
| GET | `/articles/:id` | W E A | Author: any status. Editor: any status except DRAFT. Admin: any. Others 404 |
| GET | `/me/articles` | W A | Own articles, `?status=DRAFT,CHANGES_REQUESTED&page=&limit=`, newest edit first |
| POST | `/articles` | W A | `{ title, excerpt?, bodyHtml?, categoryId?, tags? }` → 201 DRAFT |
| PATCH | `/articles/:id` | W A (author) | Same fields. DRAFT / CHANGES_REQUESTED only (else 409 `ARTICLE_LOCKED`); CHANGES_REQUESTED → DRAFT |
| DELETE | `/articles/:id` | W (author, DRAFT) A (any) | Soft delete, 204 |
| POST | `/articles/:id/cover` | W A (author, editable status) | multipart field `file`; returns the article (200) |
| DELETE | `/articles/:id/cover` | W A (author, editable status) | Clears the cover |
| GET | `/categories` | Public | Alphabetical, each with `publishedCount` |
| POST / PATCH / DELETE | `/categories[/:id]` | A | `{ name, description?, aiLabel? }`; slug from name; delete → 409 `CATEGORY_IN_USE` if any article (any status) uses it |
| GET | `/tags?q=` | Public | Prefix search on slug or name, top 20 by published use |
| GET | `/tags/popular?limit=20` | Public | Tags with published articles, with `articleCount` |
| PATCH / DELETE | `/tags/:id` | A | Rename (`{ name }`, 409 `TAG_EXISTS` on slug clash) / delete (removed from articles) |
| GET | `/uploads/:file` | Public | Image bytes, `nosniff`, `Content-Disposition: inline`, `Cross-Origin-Resource-Policy: cross-origin` |

Article responses: `id, title, slug, excerpt, bodyHtml (detail only), coverImageUrl, status, readingMinutes,
viewCount, likeCount, commentCount, category {id,name,slug}|null, tags [{id,name,slug}], author {id,name,avatarUrl},
createdAt, updatedAt, submittedAt, publishedAt`. `excerpt` falls back to the first ~200 characters of the body
when the writer left it empty (the stored column stays empty).

Rules worth knowing:

- No DTO accepts `status`, `authorId`, `slug`, counters or dates; sending one is a 400 (`forbidNonWhitelisted`).
- Body HTML is sanitised with `sanitize-html` (`src/common/utils/html.ts`): h2–h4, p, br, hr, lists, blockquote,
  pre/code, strong/em/b/i, `a[href,title]` (http/https/mailto, `rel="noopener noreferrer nofollow"` forced) and
  `img[src,alt,title]` only when `src` is `/api/v1/uploads/<uuid>.(jpg|png|webp)`. Everything else is dropped.
  `body_text` and `reading_minutes` (≈225 wpm, rounded up) are derived on every save.
- Tags: trimmed, inner whitespace collapsed, leading `#` removed, display name kept, identity is the lowercase
  ASCII slug; created on the fly; duplicates collapse; more than 5 distinct → 400 `TOO_MANY_TAGS`.
- Article create/update run in one transaction (article row, `article_tags`, activity log). The status write
  uses `WHERE status = :expected`. `ArticleSaveHook.afterSave()` (`modules/articles/article-save.hook.ts`) is the
  version hook (see M4 below).
- Activity log actions added: `ARTICLE_CREATED`, `ARTICLE_UPDATED` (`metadata.fields`, plus `from`/`to` when
  CHANGES_REQUESTED → DRAFT), `ARTICLE_DELETED`, `ARTICLE_COVER_UPDATED`, `CATEGORY_CREATED/UPDATED/DELETED`,
  `TAG_RENAMED`, `TAG_DELETED`.
- Uploads: Multer memory storage, one file, ≤ `UPLOAD_MAX_BYTES` (413). Type comes from magic bytes only
  (JPEG/PNG/WebP; SVG, GIF, renamed executables → 415). Images are re-encoded with `sharp` (EXIF/GPS stripped,
  width capped at 1600 px) and written to `UPLOAD_DIR` as `<uuid>.<ext>`. `coverImageUrl` is stored as the
  relative path `/api/v1/uploads/<file>`; prefix it with the API origin on the frontend. A replaced cover's old
  file is deleted.

### Jest and ESM

`sanitize-html` depends on ESM-only packages (`htmlparser2` and friends). Node 24 loads them natively at
runtime, but Jest does not, so both Jest configs transform just those packages with ts-jest
(`transformIgnorePatterns` in `package.json` and `test/jest-e2e.json`).

E2E suites for M2: `test/articles.e2e-spec.ts`, `test/categories-tags.e2e-spec.ts`, `test/uploads.e2e-spec.ts`.
They write uploads to `<os tmp>/sonder-e2e-uploads`, never to your `UPLOAD_DIR`.

## Editorial workflow (M3)

Spec: `../docs/05-editorial-workflow.md`. Migration `1797292800000-ArticleReviews` adds the `review_decision` enum and
the append-only `article_reviews` table (CHECK: feedback required unless APPROVED; index `idx_reviews_article`), plus
`idx_activity_entity_action` on `activity_logs (entity_id, action, created_at DESC)` for the queue's "being reviewed by".

Endpoints (prefix `/api/v1`):

| Method | Path | Roles | Body / notes | Response |
|--------|------|-------|--------------|----------|
| POST | `/articles/:id/submit` | W A (author) | — DRAFT → UNDER_REVIEW. 422 `ARTICLE_INCOMPLETE` with `details` (`title`, `bodyHtml` ≥ 200 words of body text, `categoryId`, `tags` ≤ 5) | 200 article |
| GET | `/reviews/queue` | E A | `?page=&limit=`. UNDER_REVIEW, oldest `submittedAt` first, never the caller's own | page of article summaries + `reviewingBy {id,name}\|null` |
| POST | `/articles/:id/review/start` | E A (not author) | No status change. Logs `REVIEW_STARTED` (`metadata.reviewer_id`); notifies the author once per round (a round starts at `submitted_at`). Same editor again = no-op | 200 `{ articleId, reviewingBy {id,name}, startedAt, authorNotified }` |
| POST | `/articles/:id/review` | E A (not author) | `{ decision: APPROVED\|CHANGES_REQUESTED\|REJECTED, feedback?, publish? }`. Feedback required unless APPROVED (400 `FEEDBACK_REQUIRED`). `publish: true` only with APPROVED (else 400) → APPROVED then PUBLISHED in one transaction | 200 article |
| GET | `/articles/:id/reviews` | W (author) E A | Review timeline, **newest first** | `[{ id, decision, feedback, reviewer {id,name}, versionNumber, createdAt }]` |
| GET | `/reviews/publish-queue` | E A | `?page=&limit=`. APPROVED, oldest `approvedAt` first | page of article summaries + `approvedBy {id,name}\|null` |
| POST | `/articles/:id/publish` | E A | APPROVED → PUBLISHED. Sets a unique slug from the title (`title-slug`, `-2`, `-3`, …), `published_at`, `published_by` | 200 article |

Article responses now also carry `approvedAt`. `GET /articles/:id` already lets editors open any non-draft article
(review workspace); drafts stay author/admin only.

How it works:

- `modules/workflow/transitions.ts` holds the `TRANSITIONS` table (exactly docs/05 §4) and the pure checks
  (`assertTransitionAllowed`: role → author / not-author → from-status → payload; `submitProblems`).
- `WorkflowService.transition(articleId, action, actor, payload)` loads the article (404), checks the rule, runs the
  guarded `UPDATE articles SET status = :to … WHERE id = :id AND status = :from` and every side effect in **one**
  transaction. 0 rows → 409 `INVALID_TRANSITION` naming the status it is in now, so two editors deciding at once get one
  200 and one 409. Any side-effect failure rolls everything back.
- T6 (an author's save in CHANGES_REQUESTED → DRAFT) goes through the same table as `REOPEN_ON_EDIT`:
  `ArticlesService.update` calls `WorkflowService.reopenOnEditWithin(manager, article, actor)` inside its transaction.
  No other code writes `articles.status` (seeds and test fixtures excepted).
- Side effects: SUBMIT sets `submitted_at`, version snapshot, AI record, notifies all editors `NEW_SUBMISSION`, logs
  `ARTICLE_SUBMITTED`. Decisions insert an `article_reviews` row (`version_number` = `articles.current_version`, i.e. the
  SUBMIT version that was reviewed), set `approved_at` on approve, notify the author (`APPROVED` / `CHANGES_REQUESTED` / `REJECTED`) and log
  `ARTICLE_APPROVED` / `ARTICLE_CHANGES_REQUESTED` / `ARTICLE_REJECTED` (`metadata: { from, to, reviewId, decision }`).
  PUBLISH: slug (serialised with a transaction advisory lock), snapshot, notifies `PUBLISHED`, logs `ARTICLE_PUBLISHED`.
  REOPEN_ON_EDIT logs `ARTICLE_REOPENED` (the save itself still logs `ARTICLE_UPDATED` with `from`/`to`).

### Extension points

Bound in `WorkflowModule` as Nest providers (abstract classes used as DI tokens). Later milestones replace the binding;
tests can use `overrideProvider`. All in-transaction methods receive the transaction's `EntityManager`.

| Port (file) | Signature | Called | Milestone |
|-------------|-----------|--------|-----------|
| `NotificationsPort` (`workflow/ports/notifications.port.ts`) | `notify(manager, { recipientIds?, role?, excludeIds?, actorId?, type, title, link, articleId }): Promise<void>` | In the transaction: `NEW_SUBMISSION` (role EDITOR, actor excluded), `REVIEW_STARTED`, `CHANGES_REQUESTED`, `APPROVED`, `REJECTED`, `PUBLISHED` (author) | **Bound since M5** to `NotificationsService` (see M5 below) |
| `VersionsPort` (`workflow/ports/versions.port.ts`) | `snapshot(manager, article, reason: 'SUBMIT' \| 'PUBLISH', actorId): Promise<void>` | In the transaction, after the status update | **Bound since M4** to `VersionsPortAdapter` → `VersionsService.snapshot` (SAVE/CREATE go through `ArticleSaveHook`) |
| `AiSuggestPort` (`workflow/ports/ai-suggest.port.ts`) | `classifyOnSubmit(article): Promise<SubmitClassification \| null>` and `recordOnSubmit(manager, article, actorId, classification \| null): Promise<void>` | `classifyOnSubmit` before the submit transaction (a throw is logged and ignored); `recordOnSubmit` inside it; optional `onPublished(articleId)` after a publish transaction committed (fire-and-forget) | **Bound since M6** to `AiSuggestPortAdapter` (see M6 below) |

Notification links: writer → `/write/:id`, editors → `/editor/review/:id`, published → `/article/:slug`.

Tests: `src/modules/workflow/{transitions,slug,workflow.service}.spec.ts` (unit) and `test/workflow.e2e-spec.ts`, which
covers every row of docs/05 §3 (with `NotificationsPort` overridden by a jest fake to force a mid-transaction failure),
the full DRAFT → … → PUBLISHED path, approve & publish, queues, review start and history.
`createTestApp(env, customize?)` accepts a `TestingModuleBuilder` customiser for provider overrides.

## Versioning and integrity (M4)

Spec: `../docs/01-product-requirements.md` FR-05, `../docs/03-database.md` (article_versions, §5), `../docs/04-api.md` §6.
Migration `1797379200000-ArticleVersions` adds `article_versions` (UNIQUE `(article_id, version_number)`, `tag_slugs text[]`,
`reason` CHECK in `SAVE|SUBMIT|RESTORE|PUBLISH`, `restored_from` set iff reason is RESTORE, `category_id` FK
`ON DELETE SET NULL`, `created_by` FK `RESTRICT`) and the append-only trigger described below. `down()` drops both.

Endpoints (prefix `/api/v1`):

| Method | Path | Roles | Response |
|--------|------|-------|----------|
| GET | `/articles/:id/versions` | W (author) E A | `[{ versionNumber, reason, restoredFrom, statusAtSave, createdBy {id,name}, createdAt, title }]`, newest first |
| GET | `/articles/:id/versions/:n` | W (author) E A | `{ versionNumber, reason, restoredFrom, statusAtSave, createdBy, createdAt, title, excerpt, bodyHtml, category {id,name,slug}\|null, tagSlugs }` |
| POST | `/articles/:id/versions/:n/restore` | W (author) A | **201** article detail. DRAFT / CHANGES_REQUESTED only (else 409 `ARTICLE_LOCKED`, admins included) |

Visibility is the same as `GET /articles/:id`: author and admin always, editors for anything past DRAFT; anyone else
404 (readers 403 from the role guard). A missing or non-numeric `:n` is 404. On restore another writer gets 404 and an
editor 403. Article responses (summary and detail) now include `currentVersion` (0 = no snapshot yet).

Snapshot policy (FR-05.1), all inside the caller's transaction:

| When | Reason | Note |
|------|--------|------|
| `POST /articles` | `SAVE` (v1) | Creation is recorded as SAVE v1; there is no CREATE reason |
| `PATCH /articles/:id` | `SAVE` | Only if title, excerpt, body, category or tag set differs from the latest version (null = empty excerpt, tag order ignored). A no-op save adds nothing, even when it moves CHANGES_REQUESTED → DRAFT |
| Submit | `SUBMIT` | Always; review rows reference this number |
| Publish (incl. approve & publish) | `PUBLISH` | Always |
| Restore | `RESTORE` | Always, `restored_from = n` |

`VersionsService.snapshot()` is one statement: `WITH bumped AS (UPDATE articles SET current_version = current_version + 1
… RETURNING …) INSERT INTO article_versions … SELECT … FROM bumped`, so the number and the copied content come from the
same row lock, and tag slugs are stored sorted. Restore (`VersionRestoreService`) locks the article, checks the rules,
copies title/excerpt/body (re-sanitised, body text and reading time re-derived) and the category (null if it was deleted),
re-creates `article_tags` from the slugs (tags that were deleted are created again, display name = slug), moves
CHANGES_REQUESTED → DRAFT through `WorkflowService.reopenOnEditWithin` **when the author restores** (an admin restoring
someone else's article leaves the status alone, since REOPEN_ON_EDIT is author-only), snapshots `RESTORE` and logs
`ARTICLE_VERSION_RESTORED` `{ from: n, to: <new version>, statusFrom?, statusTo? }`. Everything is one transaction.

Modules: `VersionsModule` (entity, `VersionsService`, `VersionsPortAdapter`; no other dependencies, imported by
`WorkflowModule` and `ArticlesModule`) and `ArticleVersionsModule` (controller + restore, which needs `WorkflowService`;
split to avoid a module cycle).

### Data integrity decisions (NFR-08)

- **Append-only enforced in the database.** A `BEFORE UPDATE OR DELETE … FOR EACH ROW` trigger
  (`forbid_append_only_change()`) on `article_versions` and `article_reviews` raises
  `<table> is append-only: <op> is not allowed` (SQLSTATE 23001). Two narrow exceptions keep the declared FK actions
  working: a DELETE whose parent article no longer exists (cascade from a hard article delete; the app only
  soft-deletes) and, on `article_versions`, an UPDATE that only nulls `category_id` because that category was deleted
  (`ON DELETE SET NULL`). Row triggers do not fire on `TRUNCATE`, so the e2e reset still works. `activity_logs` has no
  update/delete path in the API and is not trigger-protected (admins may need retention clean-up later).
- **Transactions (docs/03 §5)**: save draft (articles, article_tags, article_versions, activity_logs), submit, review
  decision, publish and restore each run in one transaction; a throw anywhere (e.g. the snapshot) rolls back all of it.
- The seed inserts versions and reviews with `ON CONFLICT DO NOTHING` (they cannot be updated any more). A database
  seeded before M4 keeps `version_number = 0` on its three seeded review rows; recreate the database to refresh them.

Tests: `src/modules/versions/version-rules.spec.ts` (change detection, view/restore rules),
`src/modules/versions/versions.service.spec.ts` (numbering, no-op saves, save hook) and `test/versions.e2e-spec.ts`
(no-op saves, +1 per change, SUBMIT/PUBLISH reasons, review `versionNumber`, restore incl. tags/category/T6, 409/404/403,
snapshot failure rolls back save and restore, trigger rejects UPDATE/DELETE, FK cascade still works).

## Comments, notifications and likes (M5)

Spec: `../docs/01-product-requirements.md` FR-06, FR-09; `../docs/03-database.md` (comments, notifications,
article_likes, §5); `../docs/04-api.md` §4, §8, §9. Migration `1797465600000-CommentsNotificationsLikes` adds the
`comment_type` / `comment_state` enums, `comments` (CHECK body non-empty after trim and ≤ 2000 chars; FK parent
`ON DELETE CASCADE`; trigger `trg_comments_parent` refuses a reply whose parent is itself a reply or belongs to another
article or type), `notifications`, `article_likes` (PK `(article_id, user_id)`) and the indexes `idx_comments_article`,
`idx_comments_parent`, `idx_comments_public_recent`, `idx_notifications_unread` (partial, unread),
`idx_notifications_recipient`, `idx_article_likes_user`. `down()` drops all of it.

Endpoints (prefix `/api/v1`):

| Method | Path | Roles | Body / query | Response |
|--------|------|-------|--------------|----------|
| GET | `/articles/:id/comments` | Pub | `?page=&limit=` | Page of top-level PUBLIC comments, **newest first**, each with `replies` **oldest first**. PUBLISHED articles only (else 404) |
| POST | `/articles/:id/comments` | R W E A | `{ body, parentId? }` | **201** comment. Not PUBLISHED → 409 `COMMENTS_CLOSED`; bad parent → 400 `INVALID_PARENT`; 429 over the per-user limit |
| GET | `/articles/:id/feedback` | author, E, A (others **404**) | — | EDITORIAL thread: array of top-level comments **oldest first** with replies (not paginated) |
| POST | `/articles/:id/feedback` | author, E, A (others **404**) | `{ body, parentId? }` | **201** comment. Any status except deleted articles |
| DELETE | `/comments/:id` | own comment, E, A | — | **204** soft delete (`DELETED`); someone else's → 403; feedback you can't see / already deleted → 404 |
| PATCH | `/comments/:id/moderate` | E A | `{ state: "HIDDEN" \| "VISIBLE" }` | 200 moderation item. Feedback comments → 409 `CONFLICT`; same state = no-op |
| GET | `/moderation/comments` | E A | `?state=VISIBLE\|HIDDEN\|DELETED&page=&limit=` | Page of PUBLIC comments, newest first (default: VISIBLE + HIDDEN) |
| GET | `/notifications` | R W E A | `?unread=true&page=&limit=` | Page of the caller's notifications, newest first |
| GET | `/notifications/unread-count` | R W E A | — | `{ count }` |
| PATCH | `/notifications/:id/read` | R W E A | — | 200 notification (own only; anyone else's → 404). Re-marking keeps the first `readAt` |
| PATCH | `/notifications/read-all` | R W E A | — | 200 `{ updated }` (how many were unread) |
| POST | `/articles/:id/like` | R W E A | — | **204**, idempotent. PUBLISHED only (else 404) |
| DELETE | `/articles/:id/like` | R W E A | — | **204**, idempotent. PUBLISHED only (else 404) |

Shapes:

- Comment: `{ id, body: string|null, state: "VISIBLE"|"HIDDEN"|"DELETED", author: {id,name,avatarUrl}, parentId, createdAt,
  updatedAt, replies: Comment[] }`. `body` is `null` unless VISIBLE: HIDDEN → UI shows "Removed by a moderator";
  a DELETED top-level comment is listed (as removed) only while it still has non-deleted replies, otherwise omitted;
  deleted replies are omitted.
- Moderation item: `{ id, body, state, author, parentId, article: {id,title,slug}, moderatedBy: {id,name}|null,
  moderatedAt, createdAt, updatedAt }` (always the real body).
- Notification: `{ id, type, title, link, articleId, readAt, createdAt }`.
- `GET /articles/slug/:slug` now also returns `likedByMe: boolean` (always present; `false` when anonymous). The route is
  `@OptionalAuth()`: public, but a valid Bearer token sets the caller; a missing/invalid/expired token is ignored (no 401).

Rules worth knowing:

- **Body**: plain text, never HTML (stored and returned as typed; React renders it as text). CRLF → LF, C0/C1 control
  characters and zero-width/bidi-override characters removed, trailing spaces per line dropped, at most one blank line in
  a row, trimmed; then 1–2000 characters (400 `VALIDATION_ERROR`, field `body`). `comment-rules.ts` / `CreateCommentDto`.
- **Replies**: one level; the parent must be a VISIBLE top-level comment of the same article and type (else
  400 `INVALID_PARENT`). The DB trigger backs this up.
- **comment_count** = number of VISIBLE PUBLIC comments (replies included). Create +1, hide −1, restore +1, delete −1 only
  if it was VISIBLE (`commentCountDelta`). Feedback never counts. Every change is in the same transaction as the comment
  write, using raw SQL so `articles.updated_at` (an edit timestamp) is not bumped. Likes work the same way with
  `like_count` (+1 only when a row was inserted, −1 only when one was deleted).
- **Moderation** sets `moderated_by` / `moderated_at` and logs `COMMENT_HIDDEN` / `COMMENT_RESTORED`
  (`entity_type = COMMENT`, `metadata: { articleId, from, to }`). Deletes log `COMMENT_DELETED` (`metadata.own`).
- **Rate limit**: `CommentThrottleGuard` (route-level, after authentication) limits comment + feedback creation to
  `THROTTLE_COMMENT_LIMIT` per minute per user, using the throttler's storage. The global per-IP limit still applies.

Notifications:

- `NotificationsService` (`modules/notifications`) extends `NotificationsPort` and is bound in `WorkflowModule`
  (`useExisting`), replacing the M3 no-op (`NoopNotificationsPort` is kept for tests). `notify(manager, input)` resolves
  recipients = `recipientIds` ∪ active users with `role`, minus `excludeIds` and minus `actorId` (new optional field:
  the actor is never notified about their own action), de-duplicated (`resolveRecipients`), and inserts the rows with the
  **caller's EntityManager**, so they commit or roll back with the workflow/comment transaction; an insert failure aborts
  the whole action. Titles are clamped to 140 characters.
- Emitted by: submit → `NEW_SUBMISSION` to every active EDITOR (admins are not editors); review start →
  `REVIEW_STARTED`; decisions → `CHANGES_REQUESTED` / `APPROVED` / `REJECTED`; publish → `PUBLISHED` (author; link
  `/article/:slug`). Public comment → `NEW_COMMENT` to the article author (link `/article/:slug#comment-:id`); reply →
  `COMMENT_REPLY` to the parent's author (who then does not also get `NEW_COMMENT`). Feedback → the other party gets
  `NEW_COMMENT` (title "New feedback on …"; the author when staff write, link `/write/:id`; when the author writes, the
  active editors/admins who decided on it, opened it for review or already wrote in the thread, link
  `/editor/review/:id`); a feedback reply → `COMMENT_REPLY` to the parent's author.

Modules: `NotificationsModule` (no feature-module imports; imported by `WorkflowModule` and `CommentsModule`),
`CommentsModule`, `LikesModule` (imported by `ArticlesModule` for `likedByMe`).

Tests: `src/modules/comments/comment-rules.spec.ts` (body normalisation/validation, count deltas, permissions, parent
rules), `src/modules/notifications/notification-recipients.spec.ts` and `notifications.service.spec.ts` (recipient
resolution, writes via the passed manager, failure propagation), `seed-content.spec.ts` (engagement seed references);
e2e `test/comments.e2e-spec.ts` (409 on unpublished, validation, reply depth incl. the DB trigger, listing order,
feedback access 404s and notifications, hide/restore with count sync and logs, moderation list, owner/editor delete,
removed-with-replies, per-user rate limit, likes idempotency/concurrency, `likedByMe`) and `test/notifications.e2e-spec.ts`
(every workflow action's notifications with the real port, actor never notified, rollback of submit / decision / publish /
comment when the notification insert fails, list/unread/mark-read own-only/read-all).

## AI classification and recommendations (M6, API side)

Spec: `../docs/06-ai-component.md`, `../docs/04-api.md` §10, §14 and `/articles/:id/related`, `../docs/01-product-requirements.md`
FR-08.3, FR-11, NFR-09/10. Migration `1797552000000-AiSuggestions` adds `ai_suggestions` (docs/03: FK article
`ON DELETE CASCADE`, `requested_by` FK users, `category_confidence numeric(4,3)` CHECK 0–1, `alternative_categories jsonb`
CHECK array, `suggested_tags text[]`, nullable `accepted_category` / `accepted_tags` / `final_category_label`) and
`idx_ai_suggestions_article (article_id, created_at DESC)`. `down()` drops both.

Endpoints (prefix `/api/v1`):

| Method | Path | Roles | Body | Response |
|--------|------|-------|------|----------|
| POST | `/articles/:id/ai/suggest` | W A (author only; DRAFT / CHANGES_REQUESTED) | — | 200 suggestion **with** `related`. Another writer 404, admin/editor-visible non-author 403 `NOT_ARTICLE_AUTHOR`, locked 409 `ARTICLE_LOCKED`, empty title and body 422 `AI_NEEDS_CONTENT`, AI down / timeout / bad reply **503 `AI_UNAVAILABLE`** |
| PATCH | `/ai/suggestions/:id` | W A (author of the article) | `{ acceptedCategory: boolean, acceptedTags: string[] }` | 200 suggestion (no `related`). Tags are slugified and kept only if they were suggested. Others: writer 404, admin 403 `NOT_ARTICLE_AUTHOR` |
| GET | `/articles/:id/ai/latest` | W (author) E (not drafts) A | — | 200 latest suggestion (no `related`); 404 if none or not visible |
| GET | `/admin/ai/metrics` | A | — | metrics (below) |
| GET | `/articles/:id/related` | Public | — | `{ items: ArticleSummary[] (≤ 4), source: "ai" \| "fallback" }`; PUBLISHED only (else 404) |

Suggestion shape:

```json
{ "id": "…", "articleId": "…", "modelVersion": "tfidf-lr-2026.12",
  "category": { "label": "tech", "categoryId": "…", "name": "Technology", "confidence": 0.87 },
  "alternatives": [ { "label": "business", "categoryId": "…", "name": "Business", "confidence": 0.07 } ],
  "tags": ["artificial-intelligence", "healthcare"], "lowConfidence": false,
  "acceptedCategory": null, "acceptedTags": null, "finalCategoryLabel": null, "createdAt": "…",
  "related": [ { "id": "…", "title": "…", "slug": "…", "score": 0.41 } ] }
```

- Labels map to categories through `categories.ai_label` (case-insensitive). An unmapped label keeps `label` and
  `confidence` with `categoryId: null, name: null` (the UI should not offer "Use category" for it). `category` is never
  null in practice (if the model gives no top label, the best alternative is used); `lowConfidence` is true when the
  top confidence < `AI_LOW_CONFIDENCE` (0.65, calibrated model). At most 3 alternatives and 5 tags (slugified, de-duplicated).
- `related` in a suggestion comes from the AI only (published, non-deleted, never the article itself); if `/related`
  fails it is `[]` (the classification is still returned).

Metrics shape (`RateBlock = { numerator, denominator, rate: number|null }`, rate rounded to 3 decimals, null when the
denominator is 0):

```json
{ "modelVersion": "fake-1" | null, "aiStatus": "up" | "down", "suggestions": 14,
  "categoryAcceptance": RateBlock,  // accepted_category = true ÷ suggestions the writer acted on
  "tagAcceptance": RateBlock,       // accepted tags ÷ suggested tags, over suggestions the writer acted on
  "agreement": RateBlock,           // suggested_category = final_category_label ÷ rows with a final label (submitted)
  "byLabel": [ { "label", "categoryId", "name", "suggestions", "avgConfidence",
                 "categoryAcceptance", "tagAcceptance", "agreement" } ] }
```

How it works:

- `AiClient` (`modules/ai/ai.client.ts`): global `fetch`, `X-Internal-Token: AI_SERVICE_TOKEN`, `AbortSignal.timeout(AI_TIMEOUT_MS)`,
  **no retries**, typed `AiServiceError` (`timeout | unreachable | http | bad_response | not_configured`). Failures are logged
  as `AI service /classify failed: timeout` — endpoint and reason only, never article text.
- `AiSuggestPortAdapter` (bound in `WorkflowModule` with `useExisting`): `classifyOnSubmit` → `/classify`, any failure → `null`
  (submit continues). `recordOnSubmit` (inside the submit transaction) sets `final_category_label` = the submitted category's
  `ai_label` on the latest earlier suggestion of the article, then stores the submit-time classification (if any) with
  `requested_by` = the submitter and the same final label. `onPublished` → background upsert into the AI index.
- Related (`RelatedService`): `/related` with `article_id`, title, body text, `k: 4`; ids are mapped to published,
  non-deleted articles in the AI's order. If the AI fails or nothing usable comes back → **fallback**: published articles
  sharing at least one tag or the category, ordered by most shared tags, then same category, then newest (`rankFallback`).
- Index sync (`AiIndexerService`): after `app.listen` (main.ts) a full reindex (`full: true` on the first batch of 200) runs in
  the background, retried at +5 s, +15 s, +45 s if the AI is not up yet; skipped when `AI_REINDEX_ON_START=false` (e2e).
  After every publish (`PUBLISH` and approve & publish), `WorkflowService` calls `onPublished` **after the transaction
  committed**; the upsert (`full: false`) is fire-and-forget with a 30 s timeout. Failures are only logged. The AI never
  influences a review or publish decision.
- `/health` pings the AI `/health` (quietly) and reports `ai: "up" | "down"`; `db` and `status` are unchanged.

Tests: `src/modules/ai/ai-rules.spec.ts` (label mapping, unmapped labels, low-confidence flag, tag clean-up, acceptance and
agreement math, fallback ordering, AI id ordering), `ai.service.spec.ts` (mocked `AiClient`: suggest shape, 503 mapping for
timeout/unreachable/HTTP 500, author-only rules, acceptance subset, port adapter on failure / with classification,
metrics with AI down), `related.service.spec.ts` (AI order, fallback on failure / empty), `ai.client.spec.ts` (local HTTP
server: token header, response mapping, 500, timeout without retry, bad shape), `workflow.service.spec.ts` (`onPublished`
only after commit, never fails a publish). E2E `test/ai.e2e-spec.ts` runs an in-process fake AI server on a random port
(`AI_SERVICE_URL` points at it): suggest happy path + token, auth, 503 on 500 and on timeout with submit still succeeding,
submit-time row and final label back-fill, acceptance PATCH auth/validation, latest-for-editors, related via AI and
fallback ordering, reindex after publish, `/health` ai up/down, metrics admin-only and math. `createTestApp` now defaults
`AI_SERVICE_URL` to an unreachable local port and `AI_REINDEX_ON_START=false`, so other suites never call a real AI service.

### Optional summaries for editors

`SummaryService` (docs/06 §10), migration `1797984000000-AiSummaries`. `GET` and `POST /articles/:id/ai/summary`, editors and
admins only, never drafts. `POST` returns the stored summary while the story's hash is unchanged; otherwise it checks the daily
limits, calls `AiClient.summarise` (40 s) and stores the result. No other module uses it. Tests: `test/ai-summary.e2e-spec.ts`.

## Search and discovery (M7)

Endpoints (all public, prefix `/api/v1`):

| Method | Path | Notes |
|--------|------|-------|
| GET | `/articles` | Feed and search. `q` uses `websearch_to_tsquery('english', q)`: stemmed words, `"exact phrase"`, `-exclude`, `or`. Never raises on odd input |
| GET | `/search/facets` | Same query string as `/articles` (`page`, `limit`, `sort` accepted and ignored) → `{ categories: [{slug,name,count}], tags: [{slug,name,count}] (top 15), authors: [{id,name,count}] (top 10) }` |
| GET | `/authors?q=` | Author filter autocomplete: up to 10 active users with ≥ 1 published article whose name (any word) starts with `q` (case-insensitive, LIKE wildcards escaped); empty `q` → most published. `[{ id, name, avatarUrl, publishedCount }]` |
| GET | `/users/:id/profile` | `{ id, name, bio, avatarUrl, role, publishedCount, joinedAt }`; 404 if the user is missing or deactivated. The article list is `GET /articles?author=:id` |

`GET /articles` rules (`src/modules/articles/article-search.ts`, pure and unit-tested):

- `q`: control characters → spaces, whitespace collapsed, trimmed; more than 200 characters → 400; empty → ignored.
- `category` / `tags` are slugs; unknown slugs give an empty result (200), not 404. `tags` up to 10;
  `tagMode=any` (default) matches articles with any of them, `tagMode=all` only those with every one.
- `from` / `to`: strict ISO 8601 (`2026-02-30` → 400). A bare `to` date includes that whole day (UTC).
  `from` after `to` → 400 `INVALID_DATE_RANGE`; the same day is fine.
- `sort`: from an allow-list only. Default is `relevance` when `q` is present, else `newest`; `relevance` without
  `q` means `newest`. Relevance = `ts_rank_cd(search_vector, query)` (title weight A, excerpt B, body C).
  Every order ends with `published_at DESC, id` (oldest: `ASC, ASC`) so pages never overlap.
- With `q`, each item has `headline`: a plain-text snippet of `body_text` from `ts_headline`
  (`MaxWords=35, MinWords=15`) in which matches are wrapped in `«` and `»`. No HTML: render it as text and
  split on the markers. Guillemets already in the article are turned into `‹ ›` first and unbalanced markers are
  dropped, so `«…»` always means a match. `meta.query` echoes the normalised search text. Without `q`, neither key
  is present.
- Queries per page: count, page ids (sorted), rows with author/category/tags in one joined query, and (with `q`)
  one `ts_headline` query for the page's ids. Facets are three grouped queries run in parallel.

Migration `1797638400000-SearchIndexes` (reversible):

- `idx_article_tags_tag_article (tag_id, article_id)` replaces `idx_article_tags_tag (tag_id)` (tag filters and tag
  facets read article ids from the index).
- `idx_articles_author_published (author_id, published_at DESC) WHERE status = 'PUBLISHED' AND deleted_at IS NULL`
  (author filter, profile count, author autocomplete).
- `idx_articles_category_published (category_id, published_at DESC) WHERE status = 'PUBLISHED' AND deleted_at IS NULL`
  (category tab / filter in feed order).

The feed (`status, published_at DESC` partial index) and search (GIN on `search_vector`) indexes are from M2.
To check plans on a seeded database:

```sql
EXPLAIN ANALYZE SELECT id FROM articles a
 WHERE a.status = 'PUBLISHED' AND a.deleted_at IS NULL
   AND a.search_vector @@ websearch_to_tsquery('english', 'climate')
 ORDER BY ts_rank_cd(a.search_vector, websearch_to_tsquery('english', 'climate')) DESC, a.published_at DESC, a.id DESC
 LIMIT 10;
```

With only the seed's ~40 articles Postgres prefers sequential scans; the indexes matter at the design target
(~10k articles).

### Load test (NFR-01)

`scripts/load-test.mjs` runs [autocannon](https://github.com/mcollina/autocannon) (dev dependency) with 50
connections for 20 s against `GET /articles`, `GET /articles?q=machine learning` and `GET /search/facets`, prints a table and the p95 latency
per scenario, and exits non-zero if p95 ≥ 2 s or any response is not 2xx. The global rate limit is per IP, so start
the API with a high limit for the run:

```powershell
cd backend
npm run build
$env:THROTTLE_GLOBAL_LIMIT = "1000000"; npm run start:prod     # terminal 1 (seeded DB)
npm run load-test                                              # terminal 2
# options: $env:LOAD_BASE_URL, LOAD_CONNECTIONS, LOAD_DURATION (s), LOAD_QUERY
```

Tests: `src/modules/articles/article-search.spec.ts` (search text normalisation, sort allow-list and defaults,
date range validation, filter clauses and bound parameters, tagMode, headline markers, DTO validation),
`src/modules/search/search.service.spec.ts` (author autocomplete parameters, LIKE escaping). E2E
`test/search.e2e-spec.ts`: stemming, web-search syntax, relevance order, headlines and `meta.query`, filter
combinations (category + tags any/all + author + dates + q), unknown slugs, pagination meta and stable order,
facet counts, `INVALID_DATE_RANGE`, injection-like input, drafts/deleted never shown, author autocomplete,
profile shape and 404s.

## Views and analytics (M8)

Migration `1797724800000-ArticleViews` (reversible) adds `article_views` (docs/03): `id bigserial`,
`article_id` (FK, CASCADE), `viewer_id` (FK users, SET NULL), `visitor_key varchar(64)`, `viewed_at timestamptz`,
CHECK that `viewer_id` and `visitor_key` are never both set, plus `idx_views_article_time (article_id, viewed_at)`
and `idx_views_viewed_at (viewed_at)`.

### View tracking

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| POST | `/articles/:id/view` | Public (Bearer optional) | PUBLISHED, non-deleted only (else 404). Always 204. Throttled per IP (`THROTTLE_VIEW_LIMIT`, 30/min) |

- One counted view per (viewer, article) or (visitor, article) per **30 minutes**. The dedupe check, the insert
  and `view_count = view_count + 1` run in one transaction, serialised per (article, identity) by
  `pg_advisory_xact_lock`, so concurrent duplicates cannot both count.
- Anonymous callers get an `sid_v` cookie: 128 random bits (hex), `HttpOnly`, `SameSite=Lax`, `Secure` in
  production, path `/api/v1/articles`, 1 year. Only `HMAC-SHA256(key, cookie)` is stored as `visitor_key`, where
  `key = HMAC-SHA256(JWT_REFRESH_SECRET, "sonder:article-views:visitor-key:v1")` (a derived key with its own
  label, never the secret itself). No IP or User-Agent is stored.
- Logged-in callers are identified by `viewer_id` (no cookie). Authors viewing their own article and User-Agents
  containing `bot` / `crawl` / `spider` are ignored (still 204).
- `sort=popular` on `/articles` is unchanged: `view_count + 3 * like_count + 2 * comment_count`; `view_count` is now
  real.

### Dashboards

All `GET`, `?range=7d|30d|90d` (default `30d`; anything else → 400 `VALIDATION_FAILED`). Ranges are whole UTC
days ending today (`from`/`to` in the response are the first and last day, inclusive); the previous period is
the same number of days immediately before. Days and ISO weeks (Monday 00:00 UTC) are bucketed in SQL with
`date_trunc(... AT TIME ZONE 'UTC')` + `generate_series`, and every bucket is present (0 when empty). Weekly series
count only events inside the range, so the first/last week can be partial. Soft-deleted articles are excluded
everywhere; only `PUBLIC` + `VISIBLE` comments count.

| Path | Roles | Response |
|------|-------|----------|
| `/analytics/writer` | W A | `{ range, from, to, totals: {views, comments, likes, published}, previousTotals: {…same}, viewsPerDay: [{date, views}], articles: [{id, title, slug, status, publishedAt, views, comments, likes, totalViews}], mostPopular: {id, title, slug, views} \| null }` |
| `/analytics/editor` | E A | `{ range, from, to, pendingReviews, awaitingPublish, avgTimeInReviewHours \| null, decisionsPerWeek: [{week, approved, changesRequested, rejected}], myDecisions, recentActivity: [{at, actor: {id, name}, action, article: {id, title}}] }` |
| `/analytics/admin` | A | `{ range, from, to, usersByRole: [{role, count}], registrationsPerWeek: [{week, count}], articlesByStatus: [{status, count}], publishedPerWeek, commentsPerWeek, viewsPerWeek: [{week, count}], topCategories: [{slug, name, published, views}], totals: {users, publishedArticles, comments, views} }` |

Definitions:

- **Writer** (own articles only; an admin sees their own). `totals.views/comments/likes` are events in the range on
  any of the caller's non-deleted articles; `totals.published` = own articles published in the range.
  `articles` lists all own PUBLISHED articles (sorted by in-range views; sortable client-side) with in-range
  counts and all-time `totalViews` (`view_count`). `mostPopular` = the top row (null if nothing is published).
- **Editor**. `pendingReviews` = UNDER_REVIEW now, `awaitingPublish` = APPROVED now. `avgTimeInReviewHours`
  (1 decimal) = mean of decision time − the latest `ARTICLE_SUBMITTED` log before it (fallback
  `articles.submitted_at`) for decisions in the range; null if none. `myDecisions` = the caller's decisions in the
  range. `recentActivity` = the last 10 workflow log entries (submitted, review started, approved, changes
  requested, rejected, published, reopened), not range-limited.
- **Admin**. `usersByRole` / `articlesByStatus` include every enum value (0 if none). `topCategories` = top 8
  categories by in-range views, then published count. `totals` are all-time.

Editor (except `myDecisions`) and admin aggregates are cached in memory per range for `ANALYTICS_CACHE_TTL_MS`
(60 s); writer data is per user and not cached.

Seeds: `npm run seed` adds ~1–2k `article_views` for the seeded published articles (deterministic per-article RNG
in `seed-views.ts`, skewed popularity, decaying after publication, all within the last 90 days) with
`visitor_key = 'seed:…'` so a re-run replaces only seeded rows, then recomputes their `view_count`. It also adds
workflow activity-log entries (submitted / decided / published) for seeded articles, insert-once. Seeded likes and
comments were already spread over time (M5).

Tests: `src/modules/analytics/analytics-range.spec.ts` (range and previous period, UTC boundaries, ISO weeks,
bucket filling), `view-tracking.spec.ts` (visitor key HMAC, cookie parsing, bot detection, 30-minute window),
`ttl-cache.spec.ts`, `src/database/seeds/seed-views.spec.ts`. E2E `test/analytics.e2e-spec.ts`: counting, dedupe
(and re-count after 30 min), cookie flags, author/bot ignored, draft/unknown 404, popular sort, writer isolation,
role guards (401/403), range 400, editor numbers, admin totals after known inserts, soft-delete exclusion.

### Fixes from the first full e2e run against a real database (M8)

- `FixAppendOnlyTrigger1797724900000`: the shared append-only trigger read `OLD.category_id` on `article_reviews`
  rows (PL/pgSQL does not short-circuit `AND`), so blocked UPDATE/DELETE raised the wrong error. The table check
  is now a separate outer `IF`; behaviour is otherwise unchanged.
- Likes: `unlike` read `.length` of a TypeORM `DELETE … RETURNING` result (`[rows, rowCount]`, always 2), so a
  repeated unlike decremented `like_count` again. It is now one guarded CTE statement.
- Comments: the same `[rows, rowCount]` misread made the "article stopped being published" guard on
  `comment_count` never fire.
- `AllExceptionsFilter`: 5xx messages from an `AppException` (written for people, e.g. 503 `AI_UNAVAILABLE`) are
  kept; other 5xx messages stay generic.

## Activity logs, performance, backups and deployment (M9)

### Activity log API

`GET /admin/activity-logs` (ADMIN) — filters `actor` (user id), `action` (repeat or comma list, e.g.
`action=USER_LOGIN,USER_LOGIN_FAILED`), `entityType`, `entityId`, `from`/`to` (a bare date `to` means end of
that day), `page`/`limit`; newest first. Rows: `{ id, at, actor: {id,name,role}|null, action, entityType,
entityId, entityTitle?, ip?, meta }`. `entityTitle` is resolved in one query per entity type (article title,
user/category/tag name, a comment's article title). `ip` is the first 16 hex chars of an HMAC-SHA256 of the
client IP keyed from `JWT_REFRESH_SECRET`; raw IPs are never stored. `GET /admin/activity-logs/actions` → the
distinct action codes (string array, for the filter menu).

Logged: register, login success, **login failure** (`USER_LOGIN_FAILED` with `meta.reason` =
`UNKNOWN_EMAIL | WRONG_PASSWORD | DEACTIVATED`; never the typed email or password), role change, (de)activation,
article create/update/submit/review start/decision/publish/delete/restore, comment hide/remove, category and tag
CRUD, and **AI suggestion accept** (`AI_SUGGESTION_ACCEPTED` on the article with suggestion id, model version,
accepted category and tags; dismissals are not logged). Migration `1797811200000-ActivityLogIndexes` adds
`(entity_type, entity_id, created_at)` and `(action, created_at)`. Tests: `test/activity-logs.e2e-spec.ts`.

### Query plans (EXPLAIN ANALYZE)

Checked on the dev DB with the real SQL of the feed, search, facets and the three dashboards, both as seeded and
with ~20k articles / 200k views / 200k activity rows inserted inside a rolled-back transaction. Feed and search
use `idx_articles_status_published` / the GIN `idx_articles_search`; the remaining sequential scans are on tiny
tables (users, categories, tags) or on range aggregates that read most of `article_views` anyway (admin
dashboards, cached for `ANALYTICS_CACHE_TTL_MS`). One fix: the writer dashboard's view totals and daily series
joined all views in the range before filtering by author (seq scan, 150 ms / 85 ms at that scale); they now use
a per-article `LATERAL` count on `idx_views_article_time` (4 ms / 1 ms).

Load test (M9, second instance with `THROTTLE_GLOBAL_LIMIT=1000000`, 50 connections, 20 s, seeded dev DB):
feed p95 345 ms, search p95 256 ms, facets p95 146 ms, no errors.

### Backups

From the project root (PowerShell; uses `pg_dump`/`pg_restore` from the newest `C:\Program Files\PostgreSQL\*\bin`
or `PATH`; reads `DATABASE_URL` from `backend/.env` without printing it, and passes the password to the child
process via `PGPASSWORD` only):

```powershell
.\scripts\backup-db.ps1                     # -> backups\sonder-<db>-<yyyyMMdd-HHmmss>.dump (custom format)
.\scripts\backup-db.ps1 -Keep 10            # also prune to the newest 10 dumps
.\scripts\restore-db.ps1 -ListOnly          # check the newest dump is readable (table of contents)
.\scripts\restore-db.ps1 -File backups\x.dump -TargetDb sonder_restore -CreateDb   # needs CREATEDB
.\scripts\restore-db.ps1 -File backups\x.dump -TargetDb sonder -Force              # overwrite the live DB
```

`backups/` and `*.dump` are git-ignored. Restoring into the database named in `DATABASE_URL` is refused without
`-Force`; restores use `--clean --if-exists --no-owner --exit-on-error`. The local `sonder` role has no
CREATEDB, so the M9 drill verified the dump with `-ListOnly` (120 entries, 14 tables with data); do a full
restore drill as a superuser or into a database created for it.

### Deployment

Not deployed; this is the checklist that was verified locally with `NODE_ENV=production node dist/main`
(refresh cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`, HSTS and CSP from helmet, no
`X-Powered-By`, foreign origins get no CORS header, 404/400/500 bodies are the generic shape without stacks).

1. **Environment** (`.env` or the host's secret store, never git): `NODE_ENV=production`, `PORT`,
   `DATABASE_URL`, `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (different, ≥ 32 random chars),
   `CORS_ORIGIN` (comma list of the real frontend origins), `TRUST_PROXY=1` behind one reverse proxy,
   `UPLOAD_DIR` (persistent volume), `AI_SERVICE_URL`, `AI_SERVICE_TOKEN` (same value as the AI service),
   optional `AI_LOW_CONFIDENCE`, `THROTTLE_*`, `ANALYTICS_CACHE_TTL_MS`. Do not set `SEED_PASSWORD`.
2. **Build and migrate**: `npm ci; npm run build; npm run migration:run` (migrations only, `synchronize` is
   off). Take a backup first (`scripts/backup-db.ps1`). Each migration has a `down`.
3. **Seeding is development-only.** `npm run seed` creates known accounts with one shared password; never run
   it against production.
4. **Run**: `node dist/main` under a process manager (systemd, pm2, a container) with restart on failure; the
   process handles SIGTERM (shutdown hooks). Health: `GET /api/v1/health`.
5. **Frontend**: `cd frontend; npm ci; npm run build` and serve `frontend/dist` as static files from the
   reverse proxy (with SPA fallback to `index.html`), proxying `/api/` to the API so the refresh cookie
   stays same-site. Terminate TLS at the proxy (the cookie is `Secure`).
6. **AI service**: `cd ai-service; pip install -r requirements.txt;`
   `AI_ENV=production AI_SERVICE_TOKEN=… uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 2`
   (each worker loads the model, ~ tens of MB; bind to localhost/private network only; `AI_ENV=production`
   turns off `/docs`). With more than one worker, the related-articles index lives per worker: the API's
   `/reindex` reaches one worker, so use `--workers 1` unless the index is shared, or reindex on start per worker.
7. **Backups**: schedule `scripts/backup-db.ps1 -Keep 14` (or `pg_dump -Fc` on Linux) and copy dumps off the host.

See `SECURITY-CHECKLIST.md` for the security review.

