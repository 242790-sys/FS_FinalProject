# Sonder REST API — reference

Taken from the controllers in `backend/src/modules/**/*.controller.ts` (where they differ from `docs/04-api.md`, the code wins). Base URL: `http://localhost:3000/api/v1`.

**Conventions**

- **Auth:** `Authorization: Bearer <accessToken>`. A global JWT guard protects every route unless it is marked **Public**. **Optional** means public, but a valid token identifies the caller.
- **Roles:** R = Reader, W = Writer, E = Editor, A = Admin. **Any** means any logged-in user. *(own)* means the caller must be the article's author.
- **Validation:** `whitelist + forbidNonWhitelisted`. Unknown fields return 400 `VALIDATION_ERROR`, so `status`, `authorId`, `slug` and the counters cannot be sent.
- **Pagination:** `?page=1&limit=10` returns `{ data: [...], meta: { page, limit, total, totalPages } }`.
- **Malformed ids:** a non-UUID `:id` returns **404** `NOT_FOUND`, the same as an unknown id (`uuidParam` pipe).
- **Error shape** (every error):
  ```json
  { "statusCode": 422, "error": "ARTICLE_INCOMPLETE", "message": "…for a person…",
    "details": [{ "field": "bodyHtml", "message": "…" }], "path": "/api/v1/…", "timestamp": "…" }
  ```
- **Rate limits:** 100 requests/min per IP globally; login 10/min per IP; register 5/min per IP; article views 30/min per IP; comments and feedback 10/min per user. Over the limit you get 429 `TOO_MANY_REQUESTS`.

## 1. All endpoints

| # | Method | Path | Auth / roles | Purpose |
|---|--------|------|--------------|---------|
| 1 | POST | `/auth/register` | Public | Create a READER or WRITER account |
| 2 | POST | `/auth/login` | Public | Log in; returns `{ accessToken, user }` and sets the `refresh_token` cookie |
| 3 | POST | `/auth/refresh` | Public (cookie) | Rotate the refresh cookie and get a new access token |
| 4 | POST | `/auth/logout` | Any | Clear the refresh session (204) |
| 5 | GET | `/auth/me` | Any | Current user |
| 6 | PATCH | `/users/me` | Any | Update own `name` and `bio` |
| 7 | PATCH | `/users/me/password` | Any | Change password (`currentPassword`, `newPassword`), 204 |
| 8 | GET | `/users/:id/profile` | Public | Public profile with published count |
| 9 | GET | `/admin/users` | A | List users (`search`, `role`, `isActive`, pagination) |
| 10 | PATCH | `/admin/users/:id/role` | A | Change a user's role (not your own) |
| 11 | PATCH | `/admin/users/:id/status` | A | Activate or deactivate a user (not yourself) |
| 12 | GET | `/articles` | Public | Published feed and search (`q`, `category`, `tags`, `tagMode`, `author`, `from`, `to`, `sort`) |
| 13 | GET | `/articles/slug/:slug` | Optional | Published article by slug, with `likedByMe` |
| 14 | GET | `/articles/:id` | W *(own)*, E (not drafts), A | Article in any status (editor and review screens) |
| 15 | GET | `/me/articles` | W, A | Own articles, filtered by `status` |
| 16 | POST | `/articles` | W, A | Create a DRAFT (201) |
| 17 | PATCH | `/articles/:id` | W, A *(own)* | Edit while DRAFT or CHANGES_REQUESTED (CHANGES_REQUESTED moves back to DRAFT) |
| 18 | DELETE | `/articles/:id` | W *(own, DRAFT)*, A | Soft delete (204) |
| 19 | POST | `/articles/:id/cover` | W, A *(own)* | Upload a cover image (multipart `file`) |
| 20 | DELETE | `/articles/:id/cover` | W, A *(own)* | Remove the cover image |
| 21 | POST | `/articles/:id/view` | Optional | Record a view (de-duplicated for 30 minutes), 204 |
| 22 | GET | `/articles/:id/related` | Public | Up to 4 related published articles (`source: ai \| fallback`) |
| 23 | GET | `/categories` | Public | Categories with published counts |
| 24 | POST | `/categories` | A | Create a category |
| 25 | PATCH | `/categories/:id` | A | Update a category |
| 26 | DELETE | `/categories/:id` | A | Delete a category (409 if in use) |
| 27 | GET | `/tags` | Public | Tag autocomplete (`q`), top 20 |
| 28 | GET | `/tags/popular` | Public | Popular tags with counts (`limit`) |
| 29 | PATCH | `/tags/:id` | A | Rename a tag |
| 30 | DELETE | `/tags/:id` | A | Delete a tag (removed from articles) |
| 31 | GET | `/uploads/:file` | Public | Serve a stored image |
| 32 | POST | `/articles/:id/submit` | W, A *(own)* | DRAFT → UNDER_REVIEW (422 if incomplete) |
| 33 | POST | `/articles/:id/review/start` | E, A (not author) | Mark the review as started and notify the author |
| 34 | POST | `/articles/:id/review` | E, A (not author) | Decision: APPROVED, CHANGES_REQUESTED or REJECTED (optionally approve and publish) |
| 35 | GET | `/articles/:id/reviews` | W *(own)*, E, A | Review history, newest first |
| 36 | POST | `/articles/:id/publish` | E, A | APPROVED → PUBLISHED |
| 37 | GET | `/reviews/queue` | E, A | UNDER_REVIEW articles, oldest first, excluding your own |
| 38 | GET | `/reviews/publish-queue` | E, A | APPROVED articles waiting to be published |
| 39 | GET | `/articles/:id/versions` | W *(own)*, E, A | Version list |
| 40 | GET | `/articles/:id/versions/:n` | W *(own)*, E, A | One full snapshot |
| 41 | POST | `/articles/:id/versions/:n/restore` | W *(own)*, A | Restore a version as a new version (201) |
| 42 | GET | `/articles/:id/comments` | Public | Public comments with replies (paginated) |
| 43 | POST | `/articles/:id/comments` | Any | Comment or reply (`body`, `parentId?`); PUBLISHED articles only |
| 44 | GET | `/articles/:id/feedback` | Author, E, A | Editorial feedback thread |
| 45 | POST | `/articles/:id/feedback` | Author, E, A | Post editorial feedback |
| 46 | DELETE | `/comments/:id` | Own comment, E, A | Soft delete a comment (204) |
| 47 | PATCH | `/comments/:id/moderate` | E, A | Hide or restore a public comment |
| 48 | GET | `/moderation/comments` | E, A | Recent public comments, filtered by `state` |
| 49 | POST | `/articles/:id/like` | Any | Like a published article (idempotent, 204) |
| 50 | DELETE | `/articles/:id/like` | Any | Remove a like (idempotent, 204) |
| 51 | GET | `/notifications` | Any | Own notifications (`unread`, pagination) |
| 52 | GET | `/notifications/unread-count` | Any | `{ count }` |
| 53 | PATCH | `/notifications/read-all` | Any | Mark all as read: `{ updated }` |
| 54 | PATCH | `/notifications/:id/read` | Any (own) | Mark one as read |
| 55 | GET | `/search/facets` | Public | Category, tag and author counts for the same filters as `/articles` |
| 56 | GET | `/authors` | Public | Author autocomplete (`q`) |
| 57 | POST | `/articles/:id/ai/suggest` | W, A *(own; DRAFT or CHANGES_REQUESTED)* | Run AI classification: category, alternatives, tags and related articles |
| 58 | GET | `/articles/:id/ai/latest` | W *(own)*, E (not drafts), A | Latest stored suggestion |
| 59 | PATCH | `/ai/suggestions/:id` | W, A *(author)* | Record what the writer accepted |
| 60 | GET | `/admin/ai/metrics` | A | Acceptance rates and agreement with final categories |
| 61 | GET | `/analytics/writer` | W, A | Writer dashboard (`range=7d\|30d\|90d`) |
| 62 | GET | `/analytics/editor` | E, A | Editor dashboard |
| 63 | GET | `/analytics/admin` | A | Admin dashboard |
| 64 | GET | `/admin/activity-logs` | A | Activity log (`actor`, `action`, `entityType`, `entityId`, `from`, `to`) |
| 65 | GET | `/admin/activity-logs/actions` | A | Distinct action codes |
| 66 | GET | `/health` | Public | `{ status, db, ai }` |

Total: 66 routes across 20 controllers. Each method and path pair is counted once, so for example `POST` and `DELETE /articles/:id/like` are two rows.

## 2. Key endpoints in detail

### 2.1 `POST /auth/login` (Public, 10 requests/min per IP)

Request:
```json
{ "email": "writer1@sonder.test", "password": "••••" }
```
200 response (also sets `refresh_token`, an `HttpOnly; SameSite=Strict; Path=/api/v1/auth` cookie):
```json
{ "accessToken": "<redacted>",
  "user": { "id": "b4412716-…", "name": "Wren Hayes", "email": "writer1@sonder.test", "role": "WRITER",
            "bio": "…", "avatarUrl": null, "isActive": true, "createdAt": "…", "lastLoginAt": "…" } }
```
Errors: 400 `VALIDATION_ERROR` (missing or too-long field) · 401 `INVALID_CREDENTIALS` (wrong email or password, same message for both) · 403 `ACCOUNT_DEACTIVATED` · 429.

### 2.2 `POST /auth/register` (Public, 5 requests/min per IP)

Body: `name` (1–80), `email`, `password` (at least 8 characters with a letter and a digit, at most 72 bytes), `role?` (`READER` by default, or `WRITER`). Returns 201 with the user object (no token).
Errors: 400 `VALIDATION_ERROR` with `details[{field,message}]` · 409 `EMAIL_TAKEN` · 429.

### 2.3 `GET /articles` (Public): feed and search

| Query | Rule |
|-------|------|
| `q` | Web-search syntax (`"phrase"`, `-word`, `or`), at most 200 characters; adds `headline` (matches wrapped in `«…»`) and `meta.query` |
| `category` | Category slug (an unknown slug returns an empty result) |
| `tags`, `tagMode` | Up to 10 comma-separated tag slugs; `any` (default) or `all` |
| `author` | User UUID |
| `from`, `to` | Strict ISO dates; `from` must be on or before `to` |
| `sort` | `newest` \| `oldest` \| `popular` \| `relevance` (the default when `q` is given) |
| `page`, `limit` | Pagination, `limit` at most 50 |

200: `{ data: ArticleSummary[], meta: { page, limit, total, totalPages, query? } }`.
Errors: 400 `VALIDATION_ERROR` (bad sort, date or slug) · 400 `INVALID_DATE_RANGE`.

### 2.4 `POST /articles` (W, A): create a draft

```json
{ "title": "How hospitals use machine learning", "excerpt": "Optional, ≤ 300 chars",
  "bodyHtml": "<p>…</p>", "categoryId": "d270ed42-…", "tags": ["machine-learning", "health"] }
```
`title` is required (at most 150 characters). The HTML is sanitised on the server. At most 5 distinct tags; new tags are created as needed.
201: the article detail (`id, title, slug:null, excerpt, bodyHtml, status:"DRAFT", readingMinutes, currentVersion:1, category, tags, author, createdAt, …`).
Errors: 400 `VALIDATION_ERROR` (including unknown fields such as `status`) · 400 `TOO_MANY_TAGS` · 401 · 403 `FORBIDDEN` (reader or editor).

### 2.5 `PATCH /articles/:id` (author: W or A)

Same fields as create, all optional. Allowed only while the article is DRAFT or CHANGES_REQUESTED; an edit in CHANGES_REQUESTED moves it back to DRAFT. A real change adds a SAVE version.
Errors: 400 · 403 `FORBIDDEN` (reader or editor, role guard) · 403 `NOT_ARTICLE_AUTHOR` (admin on someone else's article) · 404 (another writer's article, or an unknown or malformed id) · 409 `ARTICLE_LOCKED` (UNDER_REVIEW, APPROVED, PUBLISHED or REJECTED).

### 2.6 `DELETE /articles/:id`

Author while the article is DRAFT, or an admin in any status. This is a soft delete; returns 204.
Errors: 404 · 409 `ARTICLE_LOCKED` ("Only drafts can be deleted…") for an author once the article has been submitted.

### 2.7 `POST /articles/:id/submit` (author: W or A)

No body. Moves DRAFT → UNDER_REVIEW, saves a SUBMIT version, runs the AI classification (a failure never blocks the submit) and notifies the editors. Returns 200 with the article.
422 example:
```json
{ "statusCode": 422, "error": "ARTICLE_INCOMPLETE",
  "message": "This article is not ready for review yet. Fix the items listed and submit again.",
  "details": [ { "field": "bodyHtml", "message": "Body needs at least 200 words — currently 6." },
               { "field": "categoryId", "message": "Add a category." } ], "path": "…", "timestamp": "…" }
```
Other errors: 404 (not yours) · 409 `INVALID_TRANSITION` (not a DRAFT).

### 2.8 `POST /articles/:id/review` (E or A, not the author)

```json
{ "decision": "CHANGES_REQUESTED", "feedback": "Please add a source for the second paragraph.", "publish": false }
```
`decision` is APPROVED, CHANGES_REQUESTED or REJECTED. `feedback` (at most 5000 characters) is required unless the decision is APPROVED. `publish: true` is allowed only with APPROVED (approve and publish in one step). Returns 200 with the article in its new status, and adds a review row and a notification for the author.
Errors: 400 `VALIDATION_ERROR` (bad decision) · 400 `FEEDBACK_REQUIRED` · 403 `FORBIDDEN` (writer or reader) · 403 `CANNOT_REVIEW_OWN_ARTICLE` · 404 · 409 `INVALID_TRANSITION` (not UNDER_REVIEW, or another editor decided first).

### 2.9 `POST /articles/:id/publish` (E, A)

No body. Moves APPROVED → PUBLISHED: sets a unique slug and `publishedAt`, saves a PUBLISH version, notifies the author and updates the AI index after the commit. Returns 200 with the article. Publishing cannot be undone.
Errors: 403 · 404 · 409 `INVALID_TRANSITION` ("…Only approved articles can be published.").

### 2.10 `POST /articles/:id/comments` (any logged-in user)

```json
{ "body": "Great read — thanks for writing this.", "parentId": null }
```
The body is plain text, 1–2000 characters after normalisation. Replies go one level deep. Returns 201 with `{ id, body, state:"VISIBLE", author, parentId, createdAt, updatedAt, replies:[] }`.
Errors: 400 `VALIDATION_ERROR` (empty body) · 400 `INVALID_PARENT` · 401 · 404 · 409 `COMMENTS_CLOSED` (article not published) · 429 (more than 10 per minute per user).

### 2.11 `POST /articles/:id/ai/suggest` (author: W or A; DRAFT or CHANGES_REQUESTED)

No body. Returns 200:
```json
{ "id": "2f279a90-…", "articleId": "3cc10306-…", "modelVersion": "tfidf-lr-cal-2026.12",
  "category": { "label": "tech", "categoryId": "d270ed42-…", "name": "Technology", "confidence": 0.958 },
  "alternatives": [ { "label": "sport", "categoryId": "…", "name": "Sport", "confidence": 0.017 } ],
  "tags": ["machine-learning", "software"], "lowConfidence": false,
  "acceptedCategory": null, "acceptedTags": null, "finalCategoryLabel": null, "createdAt": "…",
  "related": [ { "id": "…", "title": "…", "slug": "…", "score": 0.41 } ] }
```
Errors: 403 `NOT_ARTICLE_AUTHOR` · 404 · 409 `ARTICLE_LOCKED` · 422 `AI_NEEDS_CONTENT` · 503 `AI_UNAVAILABLE` (writing continues without suggestions).

### 2.12 `GET /admin/ai/metrics` (A)

200:
```json
{ "modelVersion": "tfidf-lr-cal-2026.12", "aiStatus": "up", "suggestions": 14,
  "categoryAcceptance": { "numerator": 9, "denominator": 12, "rate": 0.75 },
  "tagAcceptance": { "numerator": 20, "denominator": 40, "rate": 0.5 },
  "agreement": { "numerator": 10, "denominator": 12, "rate": 0.833 },
  "byLabel": [ { "label": "tech", "categoryId": "…", "name": "Technology", "suggestions": 5, "avgConfidence": 0.81,
                 "categoryAcceptance": { … }, "tagAcceptance": { … }, "agreement": { … } } ] }
```
Errors: 401 · 403 `FORBIDDEN` (any role except admin).

### 2.13 `GET /analytics/writer?range=7d|30d|90d` (W, A)

200: `{ range, from, to, totals: { views, comments, likes, published }, previousTotals, viewsPerDay: [{ date, views }], articles: [...], mostPopular }`.
Errors: 400 `VALIDATION_ERROR` (`range=5d` returns "range must be 7d, 30d or 90d.", field `range`) · 401 · 403.

### 2.14 `GET /health` (Public)

200: `{ "status": "ok", "db": "up", "ai": "up" }`. `ai` is `"down"` when the AI service cannot be reached; the API keeps working.

## 3. Differences from `docs/04-api.md`

- The view endpoint is `POST /articles/:id/view` (the docs say `/views`).
- `POST /users/me/avatar` is in the docs, but no controller has this route.
- Routes the docs do not list: `DELETE /articles/:id/cover`, `GET /articles/:id/ai/latest`, `GET /search/facets`, `GET /authors`, `GET /admin/activity-logs/actions`.
- A malformed `:id` returns 404, not 400.
- `POST /articles` and `POST /articles/:id/ai/suggest` also allow ADMIN, but `ai/suggest` and the article edits still require the caller to be the author.
