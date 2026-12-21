# 03 · Database Design

PostgreSQL 16, accessed through TypeORM entities and **migrations** (no `synchronize` outside throwaway local dev).

Conventions:
- Primary keys: `uuid` (`gen_random_uuid()`), so IDs are not guessable and tables can grow or be merged (NFR-05).
- Columns `snake_case`; entities `PascalCase`.
- Every table has `created_at timestamptz NOT NULL DEFAULT now()`; mutable tables also have `updated_at`.
- Append-only tables (versions, reviews, activity logs) have no `updated_at` and no update endpoints (NFR-08).

The brief asks for at least 6 entities and recommends 9 + ArticleReviews. This design has **19**: the 10 from the brief, plus `article_views`, `article_likes` and `ai_suggestions` to support analytics and AI evaluation, `article_bookmarks` for saved stories, `ai_summaries` for the optional summaries editors can ask for, and `communities`, `community_members`, `community_posts` and `community_comments` for FR-13.

## 1. ER diagram

```mermaid
erDiagram
  USERS ||--o{ ARTICLES : writes
  USERS ||--o{ COMMENTS : writes
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ ACTIVITY_LOGS : performs
  USERS ||--o{ ARTICLE_REVIEWS : reviews
  USERS ||--o{ ARTICLE_VERSIONS : saves
  CATEGORIES ||--o{ ARTICLES : contains
  CATEGORIES ||--o{ COMMUNITIES : "topic of"
  COMMUNITIES ||--o{ COMMUNITY_MEMBERS : has
  USERS ||--o{ COMMUNITY_MEMBERS : joins
  COMMUNITIES ||--o{ COMMUNITY_POSTS : has
  USERS ||--o{ COMMUNITY_POSTS : writes
  COMMUNITY_POSTS ||--o{ COMMUNITY_COMMENTS : has
  USERS ||--o{ COMMUNITY_COMMENTS : writes
  ARTICLES ||--o{ ARTICLE_VERSIONS : has
  ARTICLES ||--o{ ARTICLE_TAGS : tagged
  TAGS ||--o{ ARTICLE_TAGS : labels
  ARTICLES ||--o{ COMMENTS : has
  COMMENTS ||--o{ COMMENTS : replies
  ARTICLES ||--o{ ARTICLE_REVIEWS : receives
  ARTICLES ||--o{ ARTICLE_VIEWS : viewed
  ARTICLES ||--o{ ARTICLE_LIKES : liked
  USERS ||--o{ ARTICLE_LIKES : likes
  ARTICLES ||--o{ ARTICLE_BOOKMARKS : saved
  USERS ||--o{ ARTICLE_BOOKMARKS : saves
  ARTICLES ||--o{ AI_SUGGESTIONS : analysed
  ARTICLES ||--o{ AI_SUMMARIES : summarised
```

## 2. Enums

```sql
CREATE TYPE user_role       AS ENUM ('ADMIN','EDITOR','WRITER','READER');
CREATE TYPE article_status  AS ENUM ('DRAFT','UNDER_REVIEW','CHANGES_REQUESTED','APPROVED','PUBLISHED','REJECTED');
CREATE TYPE review_decision AS ENUM ('APPROVED','CHANGES_REQUESTED','REJECTED');
CREATE TYPE comment_type    AS ENUM ('PUBLIC','EDITORIAL');
CREATE TYPE comment_state   AS ENUM ('VISIBLE','HIDDEN','DELETED');
```

## 3. Tables

### users
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| name | varchar(80) | NOT NULL |
| email | citext | NOT NULL, UNIQUE |
| password_hash | varchar(100) | NOT NULL (bcrypt) |
| role | user_role | NOT NULL DEFAULT 'READER' |
| bio | varchar(300) | NULL |
| avatar_url | varchar(255) | NULL |
| is_active | boolean | NOT NULL DEFAULT true |
| refresh_token_hash | varchar(100) | NULL (cleared on logout) |
| last_login_at | timestamptz | NULL |
| created_at, updated_at | timestamptz | |

### categories
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| name | varchar(60) | NOT NULL, UNIQUE |
| slug | varchar(70) | NOT NULL, UNIQUE |
| description | varchar(300) | NULL |
| ai_label | varchar(60) | NULL — maps to a model output label (see [06](06-ai-component.md#categories)) |
| created_at, updated_at | timestamptz | |

### tags
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| name | varchar(40) | NOT NULL |
| slug | varchar(50) | NOT NULL, UNIQUE |
| created_at | timestamptz | |

### articles — *current* content only (brief's final recommendation)
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| author_id | uuid | FK → users, NOT NULL, ON DELETE RESTRICT |
| category_id | uuid | FK → categories, NULL while drafting, ON DELETE RESTRICT |
| title | varchar(150) | NOT NULL |
| slug | varchar(180) | UNIQUE, set on publish |
| excerpt | varchar(300) | NULL |
| body_html | text | NOT NULL DEFAULT '' (sanitized) |
| body_text | text | NOT NULL DEFAULT '' (derived; for search and AI) |
| cover_image_url | varchar(255) | NULL |
| status | article_status | NOT NULL DEFAULT 'DRAFT' |
| reading_minutes | smallint | NOT NULL DEFAULT 0, CHECK ≥ 0 |
| current_version | integer | NOT NULL DEFAULT 0 |
| view_count | integer | NOT NULL DEFAULT 0, CHECK ≥ 0 (denormalised counter) |
| like_count | integer | NOT NULL DEFAULT 0, CHECK ≥ 0 |
| comment_count | integer | NOT NULL DEFAULT 0, CHECK ≥ 0 |
| search_vector | tsvector | GENERATED ALWAYS AS (setweight(to_tsvector('english', title),'A') \|\| setweight(to_tsvector('english', coalesce(excerpt,'')),'B') \|\| setweight(to_tsvector('english', body_text),'C')) STORED |
| submitted_at | timestamptz | NULL |
| approved_at | timestamptz | NULL |
| published_at | timestamptz | NULL |
| published_by | uuid | FK → users, NULL |
| deleted_at | timestamptz | NULL (soft delete) |
| created_at, updated_at | timestamptz | |

Checks:
- `CHECK (status <> 'PUBLISHED' OR (published_at IS NOT NULL AND slug IS NOT NULL AND category_id IS NOT NULL))`
- `CHECK (status NOT IN ('UNDER_REVIEW','APPROVED','PUBLISHED') OR category_id IS NOT NULL)`

### article_tags
| Column | Type | Constraints |
|--------|------|-------------|
| article_id | uuid | FK → articles ON DELETE CASCADE |
| tag_id | uuid | FK → tags ON DELETE CASCADE |
| | | PK (article_id, tag_id) |

Max 5 tags per article is enforced in the service (and a test).

### article_versions — append-only
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| article_id | uuid | FK → articles ON DELETE CASCADE |
| version_number | integer | NOT NULL, UNIQUE (article_id, version_number) |
| title, excerpt, body_html | | snapshot |
| category_id | uuid | snapshot, FK → categories ON DELETE SET NULL |
| tag_slugs | text[] | snapshot (array, so deleting a tag never rewrites history) |
| status_at_save | article_status | NOT NULL |
| reason | varchar(40) | NOT NULL — `SAVE` / `SUBMIT` / `RESTORE` / `PUBLISH` |
| restored_from | integer | NULL |
| created_by | uuid | FK → users, NOT NULL |
| created_at | timestamptz | |

### article_reviews — append-only, one row per editorial decision
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| article_id | uuid | FK → articles ON DELETE CASCADE |
| reviewer_id | uuid | FK → users, NOT NULL |
| version_number | integer | NOT NULL — which version was reviewed |
| decision | review_decision | NOT NULL |
| feedback | text | NULL; CHECK `decision = 'APPROVED' OR length(trim(feedback)) > 0` |
| created_at | timestamptz | |

### comments
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| article_id | uuid | FK → articles ON DELETE CASCADE |
| author_id | uuid | FK → users, NOT NULL |
| parent_id | uuid | FK → comments ON DELETE CASCADE, NULL |
| type | comment_type | NOT NULL DEFAULT 'PUBLIC' |
| body | varchar(2000) | NOT NULL, CHECK length(trim(body)) > 0 |
| state | comment_state | NOT NULL DEFAULT 'VISIBLE' |
| moderated_by | uuid | FK → users, NULL |
| moderated_at | timestamptz | NULL |
| created_at, updated_at | timestamptz | |

Service rules: PUBLIC only on PUBLISHED articles; EDITORIAL only by author/editor/admin; replies only one level deep and same `type` as parent.

### notifications
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| recipient_id | uuid | FK → users ON DELETE CASCADE |
| type | varchar(40) | NOT NULL — `REVIEW_STARTED`, `CHANGES_REQUESTED`, `APPROVED`, `REJECTED`, `PUBLISHED`, `NEW_SUBMISSION`, `NEW_COMMENT`, `COMMENT_REPLY` |
| title | varchar(140) | NOT NULL |
| link | varchar(255) | NULL — frontend route |
| article_id | uuid | FK → articles ON DELETE CASCADE, NULL |
| read_at | timestamptz | NULL |
| created_at | timestamptz | |

### activity_logs — append-only
| Column | Type | Constraints |
|--------|------|-------------|
| id | bigserial | PK (high volume, ordered) |
| actor_id | uuid | FK → users ON DELETE SET NULL, NULL |
| action | varchar(50) | NOT NULL — e.g. `ARTICLE_CREATED`, `ARTICLE_SUBMITTED`, `ARTICLE_APPROVED`, `USER_ROLE_CHANGED` |
| entity_type | varchar(30) | NOT NULL — `ARTICLE`, `USER`, `COMMENT`, `CATEGORY` |
| entity_id | uuid | NULL |
| metadata | jsonb | NOT NULL DEFAULT '{}' — e.g. `{ "from": "DRAFT", "to": "UNDER_REVIEW" }` |
| ip_hash | varchar(64) | NULL |
| created_at | timestamptz | |

### article_views
| Column | Type | Constraints |
|--------|------|-------------|
| id | bigserial | PK |
| article_id | uuid | FK → articles ON DELETE CASCADE |
| viewer_id | uuid | FK → users ON DELETE SET NULL, NULL for visitors |
| visitor_key | varchar(64) | hash of anonymous id cookie, NULL for users |
| viewed_at | timestamptz | NOT NULL DEFAULT now() |

### article_likes
| Column | Type | Constraints |
|--------|------|-------------|
| article_id | uuid | FK → articles ON DELETE CASCADE |
| user_id | uuid | FK → users ON DELETE CASCADE |
| created_at | timestamptz | |
| | | PK (article_id, user_id) |

### article_bookmarks
Private to the user: no counter on `articles`, never returned to anyone else.

| Column | Type | Constraints |
|--------|------|-------------|
| user_id | uuid | FK → users ON DELETE CASCADE |
| article_id | uuid | FK → articles ON DELETE CASCADE |
| created_at | timestamptz | NOT NULL DEFAULT now() |
| | | PK (user_id, article_id) |

### ai_suggestions
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| article_id | uuid | FK → articles ON DELETE CASCADE |
| requested_by | uuid | FK → users |
| model_version | varchar(40) | NOT NULL |
| suggested_category | varchar(60) | NOT NULL (model label) |
| category_confidence | numeric(4,3) | CHECK between 0 and 1 |
| alternative_categories | jsonb | `[{"label":"business","confidence":0.12}]` |
| suggested_tags | text[] | |
| accepted_category | boolean | NULL until the writer acts |
| accepted_tags | text[] | NULL |
| final_category_label | varchar(60) | NULL — filled at submit, used as ground truth for live evaluation |
| created_at | timestamptz | |

### ai_summaries
Written only when an editor or admin asks ([06 §10](06-ai-component.md#10-optional-article-summary-for-editors)). Never public.

| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| article_id | uuid | FK → articles ON DELETE CASCADE |
| requested_by | uuid | FK → users |
| model | varchar(80) | NOT NULL |
| content_hash | char(64) | NOT NULL — SHA-256 of the title and text; a different hash means the story has changed |
| summary | text | NOT NULL |
| key_points | text[] | NOT NULL |
| truncated | boolean | true when only the first part of a long story was read |
| created_at | timestamptz | Also used for the daily limits |

### communities
No link to articles or article comments. Deleting a community row removes only its `community_members`, `community_posts` and `community_comments` rows; the API has no delete, only archiving.

| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| name | varchar(80) | NOT NULL, unique ignoring case |
| slug | varchar(90) | NOT NULL, UNIQUE; set once, so links survive a rename |
| description | varchar(500) | NOT NULL |
| category_id | uuid | FK → categories ON DELETE RESTRICT |
| visibility | community_visibility | `PUBLIC` / `PRIVATE`, DEFAULT 'PUBLIC' |
| created_by | uuid | FK → users ON DELETE RESTRICT |
| member_count, post_count | integer | DEFAULT 0, CHECK ≥ 0; ACTIVE members and VISIBLE posts only |
| archived_at | timestamptz | NULL = open |
| created_at, updated_at | timestamptz | |

### community_members
| Column | Type | Constraints |
|--------|------|-------------|
| community_id | uuid | FK → communities ON DELETE CASCADE |
| user_id | uuid | FK → users ON DELETE CASCADE |
| role | community_role | `ADMINISTRATOR` / `MODERATOR` / `MEMBER`; above MEMBER only while ACTIVE (CHECK) |
| status | community_member_status | `ACTIVE` / `PENDING` / `BLOCKED` (the last two arrive with C3) |
| created_at | timestamptz | When the person joined |
| | | PK (community_id, user_id); unique partial index allows one ADMINISTRATOR per community |

### community_posts
Plain text only, shown as text, never as HTML. Deleting one sets `state = DELETED`; the row stays so moderation history holds.

| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| community_id | uuid | FK → communities ON DELETE CASCADE |
| author_id | uuid | FK → users ON DELETE RESTRICT |
| title | varchar(150) | NOT NULL, not blank (CHECK) |
| body | varchar(5000) | NOT NULL, not blank (CHECK) |
| state | comment_state | `VISIBLE` / `HIDDEN` / `DELETED`, DEFAULT 'VISIBLE' (the type article comments use) |
| comment_count | integer | DEFAULT 0, CHECK ≥ 0; VISIBLE comments only |
| search_vector | tsvector | GENERATED from title (weight A) and body (weight B), STORED |
| moderated_by | uuid | FK → users ON DELETE SET NULL |
| moderated_at, edited_at | timestamptz | NULL until it happens |
| last_activity_at | timestamptz | Creation or the latest comment; the "recently active" order |
| created_at | timestamptz | |

### community_comments
| Column | Type | Constraints |
|--------|------|-------------|
| id | uuid | PK |
| post_id | uuid | FK → community_posts ON DELETE CASCADE |
| author_id | uuid | FK → users ON DELETE RESTRICT |
| parent_id | uuid | FK → community_comments ON DELETE CASCADE; a trigger allows only replies to a top-level comment of the same post |
| body | varchar(2000) | NOT NULL, not blank (CHECK) |
| state | comment_state | DEFAULT 'VISIBLE' |
| moderated_by | uuid | FK → users ON DELETE SET NULL |
| moderated_at, edited_at, created_at | timestamptz | |

## 4. Indexes

```sql
CREATE INDEX idx_articles_status_published ON articles (status, published_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_articles_author          ON articles (author_id, updated_at DESC);
CREATE INDEX idx_articles_category        ON articles (category_id);
CREATE INDEX idx_articles_search          ON articles USING GIN (search_vector);
CREATE INDEX idx_article_tags_tag         ON article_tags (tag_id);
CREATE INDEX idx_comments_article         ON comments (article_id, created_at DESC);
CREATE INDEX idx_notifications_unread     ON notifications (recipient_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX idx_activity_created         ON activity_logs (created_at DESC);
CREATE INDEX idx_activity_actor           ON activity_logs (actor_id, created_at DESC);
CREATE INDEX idx_views_article_time       ON article_views (article_id, viewed_at);
CREATE INDEX idx_reviews_article          ON article_reviews (article_id, created_at DESC);
CREATE INDEX idx_article_bookmarks_user_recent ON article_bookmarks (user_id, created_at DESC);
CREATE INDEX idx_ai_summaries_article    ON ai_summaries (article_id, created_at DESC);
CREATE INDEX idx_ai_summaries_recent     ON ai_summaries (created_at);
CREATE UNIQUE INDEX uq_community_members_administrator ON community_members (community_id) WHERE role = 'ADMINISTRATOR';
CREATE UNIQUE INDEX uq_communities_name  ON communities (LOWER(name));
CREATE INDEX idx_communities_category    ON communities (category_id);
CREATE INDEX idx_community_members_user  ON community_members (user_id);
CREATE INDEX idx_community_posts_newest  ON community_posts (community_id, created_at DESC);
CREATE INDEX idx_community_posts_active  ON community_posts (community_id, last_activity_at DESC);
CREATE INDEX idx_community_posts_search  ON community_posts USING GIN (search_vector);
CREATE INDEX idx_community_comments_post ON community_comments (post_id, created_at DESC);
CREATE INDEX idx_community_comments_parent ON community_comments (parent_id, created_at) WHERE parent_id IS NOT NULL;
```

## 5. Transactions (NFR-03)

Operations that touch more than one table run in a single `QueryRunner` / `dataSource.transaction()`:

| Operation | Tables written |
|-----------|----------------|
| Save draft (content changed) | articles, article_versions, article_tags, activity_logs |
| Submit | articles, article_versions, ai_suggestions, notifications, activity_logs |
| Review decision | articles, article_reviews, notifications, activity_logs |
| Publish | articles, article_versions, notifications, activity_logs |
| Join, leave, change a community role, transfer, archive | communities, community_members, activity_logs (not for joining and leaving). The community row is locked first, so simultaneous requests wait their turn |
| Write, edit, delete or moderate a community post or comment | community_posts, community_comments, communities.post_count, community_posts.comment_count, notifications, activity_logs (moderation only). The community row is locked first, then membership and the post are read again |
| Restore version | articles, article_tags, article_versions, activity_logs |
| Add/remove comment | comments, articles.comment_count, notifications |
| Like/unlike | article_likes, articles.like_count |

Status updates use a guarded `UPDATE … WHERE id = $1 AND status = $expected` and check the affected row count, so two editors deciding at once cannot both win (second gets 409).

## 6. Seed data

`npm run seed` creates:
- 1 admin, 2 editors, 3 writers, 3 readers (passwords from `backend/.env.example` → `SEED_PASSWORD`, never committed real values).
- Categories aligned to the AI labels (see [06](06-ai-component.md#categories)).
- ~30 published articles across categories, plus drafts and items in every status so each screen has data for the demo.
