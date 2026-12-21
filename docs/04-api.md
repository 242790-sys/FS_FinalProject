# 04 · REST API

Base URL: `/api/v1`. JSON in and out (except image upload: `multipart/form-data`).

## 1. Conventions

- **Auth:** `Authorization: Bearer <accessToken>`. A global `JwtAuthGuard` protects everything; routes marked **Public** use `@Public()`.
- **Roles column:** `R` Reader, `W` Writer, `E` Editor, `A` Admin, `Pub` no login needed. "Own" means the caller must be the author.
- **Validation:** global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`. Unknown fields → 400.
- **Pagination:** `?page=1&limit=10` (max 50). Response:
  ```json
  { "data": [...], "meta": { "page": 1, "limit": 10, "total": 134, "totalPages": 14 } }
  ```
- **Errors:** one shape from `AllExceptionsFilter`:
  ```json
  {
    "statusCode": 409,
    "error": "INVALID_TRANSITION",
    "message": "This article is a draft. Submit it for review before approving.",
    "details": [ { "field": "body", "message": "Body must be at least 200 words." } ],
    "path": "/api/v1/articles/…/review",
    "timestamp": "2026-12-13T10:00:00Z"
  }
  ```
  `message` is written for a person (NFR-04). Stack traces are never returned.
- **Status codes:** 200 OK, 201 Created, 204 No Content, 400 invalid input, 401 not logged in, 403 role/ownership, 404 missing (also used when a non-author asks for someone else's draft), 409 state conflict, 413 file too large, 415 bad file type, 422 business validation (submit checks), 429 rate limited.

## 2. Auth

| Method | Path | Roles | Body / Query | Notes |
|--------|------|-------|--------------|-------|
| POST | `/auth/register` | Pub | `{ name, email, password, role: "READER"\|"WRITER" }` | 201 user; rate-limited 5/min/IP |
| POST | `/auth/login` | Pub | `{ email, password }` | 200 `{ accessToken, user }` + httpOnly `refresh_token` cookie; rate-limited 10/min/IP |
| POST | `/auth/refresh` | Pub (cookie) | — | Rotates refresh token; 200 `{ accessToken, user }` |
| POST | `/auth/logout` | R W E A | — | Clears cookie and `refresh_token_hash`; 204 |
| GET | `/auth/me` | R W E A | — | Current user |

## 3. Users

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| PATCH | `/users/me` | R W E A | `{ name, bio }` |
| POST | `/users/me/avatar` | R W E A | multipart `file` |
| PATCH | `/users/me/password` | R W E A | `{ currentPassword, newPassword }` |
| GET | `/users/:id/profile` | Pub | Public profile + their published articles (paginated) |
| GET | `/admin/users` | A | `?search=&role=&isActive=&page=` |
| PATCH | `/admin/users/:id/role` | A | `{ role }`; cannot change own role; logged |
| PATCH | `/admin/users/:id/status` | A | `{ isActive }`; cannot deactivate self; logged |

## 4. Articles

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/articles` | Pub | Published only. `?q=&category=&tags=a,b&author=&from=&to=&sort=newest\|oldest\|popular\|relevance&page=&limit=` (FR-08) |
| GET | `/articles/slug/:slug` | Pub | Published article with author, category, tags, plus `likedByMe` / `savedByMe` for the caller (false for visitors) |
| GET | `/articles/:id` | W(own) E A | Any status, for the editor and review screens |
| GET | `/me/articles` | W | Own articles. `?status=DRAFT,CHANGES_REQUESTED&page=` |
| POST | `/articles` | W | `{ title, excerpt?, bodyHtml?, categoryId?, tags?: string[] }` → DRAFT |
| PATCH | `/articles/:id` | W(own) | Same fields; allowed in DRAFT and CHANGES_REQUESTED only (moves the latter to DRAFT). `status` is not an accepted field |
| DELETE | `/articles/:id` | W(own, DRAFT) A | Soft delete; 204 |
| POST | `/articles/:id/cover` | W(own) | multipart `file`: jpg/png/webp ≤ `UPLOAD_MAX_BYTES` (5 MB locally, 4 MB on Vercel; the web app allows 4 MB) |
| POST | `/articles/:id/views` | Pub | Records a view; de-duplicated per viewer per 30 min; 204 |
| POST | `/articles/:id/like` | R W E A | Idempotent; 204 |
| DELETE | `/articles/:id/like` | R W E A | 204 |
| POST | `/articles/:id/bookmark` | R W E A | Saves a published article to the caller's Library. Idempotent; 204; 404 if not published |
| DELETE | `/articles/:id/bookmark` | R W E A | Idempotent; 204, also when the article has been deleted |
| GET | `/me/bookmarks` | R W E A | The caller's saved articles, last saved first. `?page=&limit=`; deleted articles are left out |
| GET | `/articles/:id/related` | Pub | Up to 4 published articles |

## 5. Workflow & reviews

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| POST | `/articles/:id/submit` | W(own) | DRAFT → UNDER_REVIEW; 422 with `details` if incomplete |
| GET | `/reviews/queue` | E A | UNDER_REVIEW articles, oldest `submitted_at` first; excludes the caller's own |
| POST | `/articles/:id/review/start` | E A | Notifies author once per round; no status change |
| POST | `/articles/:id/review` | E A (not author) | `{ decision: "APPROVED"\|"CHANGES_REQUESTED"\|"REJECTED", feedback?, publish?: boolean }` |
| GET | `/articles/:id/reviews` | W(own) E A | Review history (timeline) |
| GET | `/reviews/publish-queue` | E A | APPROVED articles |
| POST | `/articles/:id/publish` | E A | APPROVED → PUBLISHED |

Full rules: [05-editorial-workflow.md](05-editorial-workflow.md).

## 6. Versions

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/articles/:id/versions` | W(own) E A | List: number, reason, author, date |
| GET | `/articles/:id/versions/:n` | W(own) E A | Full snapshot |
| POST | `/articles/:id/versions/:n/restore` | W(own, editable status) A | Creates a new version; 201 |

## 7. Categories & tags

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/categories` | Pub | With published article counts |
| POST | `/categories` | A | `{ name, description?, aiLabel? }` |
| PATCH | `/categories/:id` | A | |
| DELETE | `/categories/:id` | A | 409 if it has articles |
| GET | `/tags` | Pub | `?q=` prefix search for the tag input; top 20 |
| GET | `/tags/popular` | Pub | For the right rail |
| PATCH | `/tags/:id` | A | Rename |
| DELETE | `/tags/:id` | A | Removes from articles (versions keep tag names) |

## 8. Comments

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/articles/:id/comments` | Pub | PUBLIC, VISIBLE or HIDDEN (body replaced), paginated, with replies |
| POST | `/articles/:id/comments` | R W E A | `{ body, parentId? }`; article must be PUBLISHED |
| GET | `/articles/:id/feedback` | W(own) E A | EDITORIAL thread |
| POST | `/articles/:id/feedback` | W(own) E A | `{ body, parentId? }` |
| DELETE | `/comments/:id` | Own comment, E A | Soft delete (`DELETED`) |
| PATCH | `/comments/:id/moderate` | E A | `{ state: "HIDDEN"\|"VISIBLE" }`; logged |
| GET | `/moderation/comments` | E A | Recent public comments, filter by state |

## 9. Notifications

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/notifications` | R W E A | `?unread=true&page=` |
| GET | `/notifications/unread-count` | R W E A | `{ count }` — polled every 30 s |
| PATCH | `/notifications/:id/read` | R W E A | Own only |
| PATCH | `/notifications/read-all` | R W E A | |

## 10. AI

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| POST | `/articles/:id/ai/suggest` | W(own) | Runs classification on current content; stores and returns suggestion. 503 `AI_UNAVAILABLE` if the AI service is down (UI shows a calm message; writing continues) |
| PATCH | `/ai/suggestions/:id` | W(own) | `{ acceptedCategory: boolean, acceptedTags: string[] }` — records what the writer used |
| GET | `/admin/ai/metrics` | A | Live acceptance rate and agreement with final categories |
| GET | `/articles/:id/ai/summary` | E A | `{ summary: … or null }` — the latest stored summary. Never contacts the AI service. Editors get 404 for other people's drafts |
| POST | `/articles/:id/ai/summary` | E A | Optional helper ([06 §10](06-ai-component.md#10-optional-article-summary-for-editors)). Returns the stored summary if the story hasn't changed, otherwise writes a new one. 409 `ARTICLE_IS_DRAFT`, 422 `AI_NEEDS_CONTENT`, 429 `AI_SUMMARY_LIMIT` (daily limit, or the provider's quota is used up), 429 `TOO_MANY_REQUESTS` (5 a minute per user), 503 `AI_SUMMARY_UNAVAILABLE` |

Response of `suggest`:
```json
{
  "id": "…",
  "modelVersion": "tfidf-lr-2026.12",
  "category": { "label": "tech", "categoryId": "…", "name": "Technology", "confidence": 0.87 },
  "alternatives": [ { "label": "business", "name": "Business", "confidence": 0.07 } ],
  "tags": ["artificial-intelligence", "healthcare", "machine-learning"],
  "related": [ { "id": "…", "title": "…", "slug": "…", "score": 0.41 } ]
}
```

Response of `POST …/ai/summary`:
```json
{
  "summary": "Two or three sentences.",
  "keyPoints": ["…", "…", "…"],
  "model": "openai/gpt-oss-120b",
  "truncated": false,
  "outdated": false,
  "createdAt": "2026-12-20T18:00:00.000Z"
}
```

## 11. Analytics

| Method | Path | Roles | Returns |
|--------|------|-------|---------|
| GET | `/analytics/writer` | W | `?range=7d\|30d\|90d` totals, per-article table, views per day |
| GET | `/analytics/editor` | E A | pending count, avg time in review, decisions per week, recent activity |
| GET | `/analytics/admin` | A | users by role, registrations per week, articles by status, published per week, comments per week, top categories |

## 12. Activity logs, uploads, health

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/admin/activity-logs` | A | `?actor=&action=a,b&entityType=&entityId=&from=&to=&page=&limit=` → `{data:[{id, at, actor:{id,name,role}\|null, action, entityType, entityId, entityTitle?, ip? (keyed hash), meta}], meta}` — newest first, read-only |
| GET | `/admin/activity-logs/actions` | A | sorted list of action codes recorded so far (for the filter) |
| GET | `/uploads/:file` | Pub | Static, served with `Content-Disposition: inline`, `X-Content-Type-Options: nosniff` |
| GET | `/health` | Pub | `{ status: "ok", db: "up", ai: "up"\|"down" }`; also starts an AI index rebuild when the AI reports an empty index |
| GET | `/health/live` | Pub | `{ status: "ok" }` — process only, no DB or AI call (host health checks) |

Malformed JSON bodies return 400 `MALFORMED_JSON`. The AI service `/health` also returns `recommended_threshold` (0.65).

## 13. Communities (FR-13)

Community roles are not site roles: **CA** = community administrator, **M** = any active member. `A` is a site admin.

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/communities` | Pub | `?q=&topic=<category slug>&joined=true&page=&limit=`. By name, archived ones last. `joined=true` needs a login (401). An expired token also gives 401, so a member is never shown the visitor's answer |
| POST | `/communities` | A | `{ name, description, categoryId }`; 201. The creator becomes community administrator. 409 `COMMUNITY_EXISTS` |
| GET | `/communities/:slug` | Pub | Adds `team`, `can: { read, seeMembers, manage, archive, takePart, moderate }` and `needsAdministrator` (site admins only: the administrator is deactivated). For a private community, outsiders get `can.read = false` and an empty `team` |
| PATCH | `/communities/:id` | CA A | `{ name?, description?, categoryId? }`; `archived` A only. The slug never changes |
| POST | `/communities/:id/transfer` | CA A | `{ userId }` of an active member; 200. 409 `ACCOUNT_DEACTIVATED` |
| POST | `/communities/:id/join` | R W E A | Idempotent; 200. 10 per minute per user. 403 if blocked or private |
| DELETE | `/communities/:id/members/me` | R W E A | Idempotent; 204. 409 `COMMUNITY_ADMINISTRATOR` before handing over. A block is not removed |
| GET | `/communities/:id/members` | M A | `?q=&page=&limit=`; administrator first, then moderators; no email addresses |
| PATCH | `/communities/:id/members/:userId` | CA A | `{ role: MODERATOR \| MEMBER }`. 409 `COMMUNITY_ADMINISTRATOR` for the administrator |

Changes to an archived community give 409 `COMMUNITY_ARCHIVED`, except leaving and reopening. `visibility` in a request is a 400 until private communities are built (C3).

### Posts and comments (C2)

**Mod** = community administrator, moderator, site admin, or site editor in a public community. Writing needs an active membership; site staff join like everyone else.

| Method | Path | Roles | Notes |
|--------|------|-------|-------|
| GET | `/communities/:id/posts` | Pub | `?sort=newest\|active&page=&limit≤50`. 403 for a private community you cannot open. Hidden posts appear only for Mod |
| POST | `/communities/:id/posts` | M | `{ title ≤150, body ≤5000 }`; 201. 5 per minute per user. The same text again within 5 minutes returns the first post |
| GET | `/community-posts` | Pub | Search: `?q=&communityId=&sort=relevance\|newest\|active&page=&limit≤50`. Visible posts in communities you may open; `headline` marks the match |
| GET | `/community-posts/:id` | Pub | 404 if deleted or in a community you cannot open. A hidden post shows `title`/`body` as null except to Mod |
| PATCH | `/community-posts/:id` | author | `{ title?, body? }`. Active members only; 409 `REMOVED_BY_MODERATOR` if hidden |
| DELETE | `/community-posts/:id` | author, Mod | 204. Also after leaving, and in archived communities |
| PATCH | `/community-posts/:id/moderate` | Mod | `{ state: HIDDEN \| VISIBLE }` |
| GET | `/community-posts/:id/comments` | Pub | Top-level comments with their replies, paged. 404 for a hidden post except to Mod |
| POST | `/community-posts/:id/comments` | M | `{ body ≤2000, parentId? }`; 201. One level of replies. 10 per minute per user. Notifies the parent's and the post's author |
| PATCH | `/community-comments/:id` | author | `{ body }` |
| DELETE | `/community-comments/:id` | author, Mod | 204 |
| PATCH | `/community-comments/:id/moderate` | Mod | `{ state: HIDDEN \| VISIBLE }` |

Creating, editing and commenting in an archived community give 409 `COMMUNITY_ARCHIVED`. Notification links have the form `/communities/<slug>/posts/<id>#comment-<id>`; notification text names the person and the community, never the post or comment.

## 14. Internal AI service contract (not public)

Called only by the API, with header `X-Internal-Token: $AI_SERVICE_TOKEN`.

| Method | Path | Body | Response |
|--------|------|------|----------|
| POST | `/classify` | `{ title, text }` | `{ model_version, category: {label, confidence}, alternatives: [...], tags: [...] }` |
| POST | `/related` | `{ article_id?, title, text, k: 4 }` | `{ items: [{ article_id, score }] }` |
| POST | `/reindex` | `{ articles: [{ id, title, text, tags }] }` | `{ indexed: n }` — API calls this on publish and at start-up |
| POST | `/summarise` | `{ title, text }` | `{ summary, key_points: [...], model, truncated }`. Optional: 503 without a provider key or when the provider is down, 429 when its quota is used up, 502 for an unusable answer |
| GET | `/health` | — | `{ status, model_version, recommended_threshold, indexed }` — `indexed`: articles in the related-articles index |
