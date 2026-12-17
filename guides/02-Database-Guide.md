---
title: "Sonder — PostgreSQL Database Guide"
subtitle: "Every table, column, constraint, index, trigger and migration explained"
---

# 1. Overview

## 1.1 What the database is for

Sonder is an editorial publishing platform. Writers draft articles, editors review them,
admins manage users and taxonomy, and readers read, like and comment. Every piece of that
state lives in one **PostgreSQL 16** database. The NestJS 11 backend reaches it only through
**TypeORM 0.3** (entities, repositories, query builders and some hand-written SQL).

The schema has **13 application tables** plus the **`typeorm_migrations`** bookkeeping
table, **5 enum types**, **2 PL/pgSQL trigger functions** with **3 triggers**, one
**generated `tsvector` column** with a GIN index, and the `citext` extension.

| Group | Tables |
|-------|--------|
| Identity and auth | `users` (refresh-token hash lives here, there is no separate sessions table) |
| Taxonomy | `categories`, `tags`, `article_tags` |
| Content and workflow | `articles`, `article_versions`, `article_reviews` |
| Community | `comments`, `article_likes`, `notifications` |
| Analytics and audit | `article_views`, `activity_logs` |
| AI | `ai_suggestions` |
| Tooling | `typeorm_migrations` |

Design conventions used everywhere:

- Primary keys are `uuid DEFAULT gen_random_uuid()` (not guessable, safe to merge). The two
  high-volume, append-only tables (`activity_logs`, `article_views`) use `bigserial`
  because they are ordered by insertion and never exposed by id.
- Names are `snake_case` in SQL and `camelCase` in TypeScript; every entity maps the name
  explicitly with `@Column({ name: 'snake_case' })`.
- Every table has `created_at timestamptz NOT NULL DEFAULT now()`. Mutable tables also have
  `updated_at`. Append-only tables (`article_versions`, `article_reviews`,
  `activity_logs`) have no `updated_at`.
- Constraints are named with a prefix that says what they are: `pk_`, `fk_`, `uq_`,
  `chk_`, `idx_`, `trg_`. Error messages from PostgreSQL therefore name the rule that
  failed.

## 1.2 Local setup: roles, databases and extensions

`scripts/setup-local-db.ps1` prepares a local PostgreSQL install. It reads the user,
password, host, port and database name out of the `DATABASE_URL` line in `backend/.env`
(never printing it), asks for the `postgres` superuser password, and runs:

```sql
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '<user>') THEN
    CREATE ROLE <user> LOGIN PASSWORD '<password>';
  ELSE
    ALTER ROLE <user> WITH LOGIN PASSWORD '<password>';
  END IF;
END $$;
SELECT 'CREATE DATABASE sonder OWNER <user>'
 WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'sonder')\gexec
SELECT 'CREATE DATABASE sonder_test OWNER <user>'
 WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'sonder_test')\gexec
\c sonder
CREATE EXTENSION IF NOT EXISTS citext;
\c sonder_test
CREATE EXTENSION IF NOT EXISTS citext;
```

So there are two databases owned by the same application role:

| Database | Used by | Environment variable |
|----------|---------|----------------------|
| `sonder` | the running API, the seed, backups | `DATABASE_URL` |
| `sonder_test` | the e2e test suite (truncated between tests) | `DATABASE_URL_TEST` |

`citext` (case-insensitive text) is used for `users.email`, so `Ali@Example.com` and
`ali@example.com` collide on the unique constraint without any `lower()` calls. The first
migration also runs `CREATE EXTENSION IF NOT EXISTS citext`, so a database created any
other way still works. `gen_random_uuid()` is built into PostgreSQL 13+ and needs no
extension.

## 1.3 How TypeORM connects

There are two connection paths, and both read only **environment variable names**; the
values live in `backend/.env` (git-ignored; `backend/.env.example` lists the names).

1. **The Nest application** (`backend/src/app.module.ts`) uses `TypeOrmModule.forRootAsync`.
   The factory reads `database.url` from the typed `ConfigService` (which is filled from
   `DATABASE_URL` and validated by a Joi schema at startup):

```ts
TypeOrmModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService<AppConfig, true>) => ({
    type: 'postgres',
    url: config.get('database', { infer: true }).url,
    autoLoadEntities: true,   // every TypeOrmModule.forFeature([...]) entity
    synchronize: false,       // never let TypeORM alter the schema
    migrationsRun: false,     // migrations are run explicitly, not at boot
    retryAttempts: 3,
    logging: ['error'],
  }),
}),
```

2. **The CLI, seeds and e2e setup** use `backend/src/database/data-source.ts`, which calls
   `loadEnv()` (dotenv on `backend/.env`) and picks `DATABASE_URL`, or
   `DATABASE_URL_TEST` when `DB_TARGET=test`. Options are shared through
   `data-source-options.ts`:

```ts
export function buildDataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [join(__dirname, '..', '**', '*.entity.{ts,js}')],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
    migrationsTableName: 'typeorm_migrations',
    synchronize: false,
    logging: ['error'],
  };
}
```

`requireEnv(key)` throws `Missing required environment variable <KEY>` if a name is
unset, so a misconfigured machine fails loudly instead of connecting somewhere unexpected.

## 1.4 Migrations, not `synchronize`

`synchronize: true` makes TypeORM diff the entities against the database and issue
`ALTER TABLE` on every boot. It cannot express triggers, generated columns, partial
indexes, `CHECK` constraints that span columns, or data-preserving changes, and it can
silently drop columns. Sonder therefore sets `synchronize: false` everywhere and owns the
schema through **ten hand-written migrations** in `backend/src/database/migrations/`. The
entities describe the same shape for TypeORM's query building, but the migrations are the
source of truth (where they differ, the migration wins; see §9.2).

Each migration is a class with `up()` (apply) and `down()` (undo). TypeORM records every
applied migration in `typeorm_migrations`, so `migration:run` only applies new ones.

## 1.5 Everyday commands

Run from `Project/backend`:

| Task | Command |
|------|---------|
| Apply pending migrations to `sonder` | `npm run migration:run` |
| Apply them to `sonder_test` | `DB_TARGET=test npm run migration:run` (PowerShell: `$env:DB_TARGET='test'; npm run migration:run`) |
| Undo the last migration | `npm run migration:revert` |
| Create an empty migration | `npm run migration:create -- src/database/migrations/Name` |
| Seed demo data (idempotent) | `npm run seed` |
| Back up | `powershell -ExecutionPolicy Bypass -File scripts/backup-db.ps1` (from `Project`) |
| Check a dump is readable | `... scripts/restore-db.ps1 -ListOnly` |
| Restore drill | `... scripts/restore-db.ps1 -TargetDb sonder_restore_check -CreateDb` |

`npm run typeorm` is defined as `typeorm-ts-node-commonjs -d src/database/data-source.ts`,
so the CLI compiles the TypeScript migrations on the fly.

# 2. Diagrams

## 2.1 Entity-relationship diagram

![ERD — entities and cardinalities](../report/diagrams/03-erd.png)

## 2.2 Physical schema

![Database schema — tables, columns, keys](../report/diagrams/06-database-schema.png)

How to read them: a line from `users` to `articles` with a crow's foot at `articles` means
one user writes many articles. `article_tags` and `article_likes` are junction tables that
turn two one-to-many links into a many-to-many relationship. The self-link on `comments`
is the reply relationship (`parent_id`).

# 3. Tables, one by one

Each section follows the same layout: purpose, columns, keys and constraints, indexes,
triggers, the TypeORM entity and the services that use the table, and an example query.
Column types are copied from the migrations. "Null" means the column accepts `NULL`.

## 3.1 `users`

**Purpose.** One row per account of any role. Also holds the login session state: the
keyed hash of the current refresh token. There is **no separate `refresh_tokens` or
`sessions` table**: Sonder allows one active refresh token per user, rotated on every
refresh and cleared on logout or deactivation.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `name` | `varchar(80)` | no | | Display name |
| `email` | `citext` | no | | Login, case-insensitive, unique |
| `password_hash` | `varchar(100)` | no | | bcrypt hash; entity has `select: false` and `@Exclude()` |
| `role` | `user_role` | no | `'READER'` | `ADMIN`, `EDITOR`, `WRITER`, `READER` |
| `bio` | `varchar(300)` | yes | | Author profile text |
| `avatar_url` | `varchar(255)` | yes | | Path of the uploaded avatar |
| `is_active` | `boolean` | no | `true` | `false` = deactivated by an admin; login refused |
| `refresh_token_hash` | `varchar(100)` | yes | | Keyed hash (HMAC-SHA-256) of the current refresh token; `NULL` = logged out |
| `last_login_at` | `timestamptz` | yes | | Set on successful login |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Maintained by TypeORM `@UpdateDateColumn` |

- **PK** `pk_users (id)`. **UNIQUE** `uq_users_email (email)` (case-insensitive because of `citext`).
- **Indexes:** the two implicit B-trees of the PK and the unique constraint. The email one
  serves the login lookup `WHERE email = $1`.
- **Referenced by:** `articles.author_id` and `published_by` (RESTRICT),
  `article_versions.created_by` (RESTRICT), `article_reviews.reviewer_id` (RESTRICT),
  `comments.author_id` (RESTRICT), `comments.moderated_by` (SET NULL),
  `notifications.recipient_id` (CASCADE), `article_likes.user_id` (CASCADE),
  `article_views.viewer_id` (SET NULL), `activity_logs.actor_id` (SET NULL),
  `ai_suggestions.requested_by` (RESTRICT). Because several of these are RESTRICT, a user
  who has written anything cannot be hard-deleted; the application deactivates instead
  (`is_active = false`).
- **Entity:** `backend/src/modules/users/entities/user.entity.ts` (`User`).
- **Read/written by:** `AuthService` (register in a transaction, login, refresh rotation,
  logout), `UsersService` (profile, change password, change role, change status — each in
  a transaction with an activity-log row), `JwtStrategy` (loads the user and checks
  `is_active` on each request), plus joins from articles, comments and reviews for author
  names.

```sql
-- Login lookup (citext makes this case-insensitive)
SELECT id, name, role, is_active, password_hash
  FROM users WHERE email = 'Writer1@Sonder.Test';

-- Admin user list, newest first
SELECT id, name, email, role, is_active, last_login_at
  FROM users ORDER BY created_at DESC LIMIT 20;
```

## 3.2 `categories`

**Purpose.** The fixed editorial sections (seeded with five). Every article needs one
before it can leave `DRAFT`. `ai_label` links a section to the label the AI classifier
outputs, so a model prediction like `tech` can be turned into a real category.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `uuid` | no | `gen_random_uuid()` | PK |
| `name` | `varchar(60)` | no | | Display name, unique |
| `slug` | `varchar(70)` | no | | URL segment, unique |
| `description` | `varchar(300)` | yes | | Shown on the category page |
| `ai_label` | `varchar(60)` | yes | | Model output label this category maps to |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | `@UpdateDateColumn` |

- **PK** `pk_categories`. **UNIQUE** `uq_categories_name (name)`, `uq_categories_slug (slug)`.
- **Referenced by:** `articles.category_id` **ON DELETE RESTRICT** (a category in use
  cannot be deleted; `CategoriesService.remove` also counts articles first and returns
  `409 CATEGORY_IN_USE`), `article_versions.category_id` **ON DELETE SET NULL** (history
  survives deletion of a category).
- **Entity:** `modules/categories/entities/category.entity.ts` (`Category`).
- **Used by:** `CategoriesService` (CRUD; create/update/remove in transactions with an
  activity-log row), `ArticlesService` (validates the chosen category),
  `AiService` (maps `ai_label` to a category), `VersionRestoreService`, search facets and
  analytics.

```sql
SELECT c.name, c.slug, count(a.id) AS published
  FROM categories c
  LEFT JOIN articles a ON a.category_id = c.id
       AND a.status = 'PUBLISHED' AND a.deleted_at IS NULL
 GROUP BY c.id ORDER BY c.name;
```

## 3.3 `tags`

**Purpose.** Free-form keywords. Tags are created on demand when a writer types a new
one; the slug is the identity, the name is for display.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `uuid` | no | `gen_random_uuid()` | PK |
| `name` | `varchar(40)` | no | | Display text (not unique) |
| `slug` | `varchar(50)` | no | | Normalised key, unique |
| `created_at` | `timestamptz` | no | `now()` | |

- **PK** `pk_tags`. **UNIQUE** `uq_tags_slug`.
- **Index** `idx_tags_slug_prefix (slug varchar_pattern_ops)`: serves the tag
  autocomplete `WHERE slug LIKE 'ja%'`. A normal B-tree only supports `LIKE` prefixes in
  the `C` collation; `varchar_pattern_ops` makes it work under any database collation.
- **Referenced by:** `article_tags.tag_id` (CASCADE). Versions store tag **slugs as text**,
  not ids, so deleting a tag never rewrites history.
- **Entity:** `modules/tags/entities/tag.entity.ts` (`Tag`).
- **Used by:** `TagsService` (autocomplete, admin rename and remove, each in a transaction),
  `ArticlesService` (upserts tags on save), `VersionsService` (snapshots slugs).

```sql
SELECT name, slug FROM tags WHERE slug LIKE 'clim%' ORDER BY slug LIMIT 10;
```

## 3.4 `articles`

**Purpose.** The **current** state of every article (the course brief's recommended
design: current content in one table, history in `article_versions`). It also carries the
workflow status, timestamps of each workflow step, denormalised counters and the
full-text search vector.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `uuid` | no | `gen_random_uuid()` | PK |
| `author_id` | `uuid` | no | | FK `users`, the writer |
| `category_id` | `uuid` | yes | | FK `categories`; may be null only while drafting |
| `title` | `varchar(150)` | no | | |
| `slug` | `varchar(180)` | yes | | Unique public URL key, assigned on publish |
| `excerpt` | `varchar(300)` | yes | | Summary for cards and search weight B |
| `body_html` | `text` | no | `''` | Sanitised rich-text HTML |
| `body_text` | `text` | no | `''` | Plain text derived from the HTML, for search and AI |
| `cover_image_url` | `varchar(255)` | yes | | Uploaded cover image path |
| `status` | `article_status` | no | `'DRAFT'` | Workflow state; written only by `WorkflowService` |
| `reading_minutes` | `smallint` | no | `0` | Derived from word count |
| `current_version` | `integer` | no | `0` | Number of the newest row in `article_versions` |
| `view_count` | `integer` | no | `0` | Denormalised count of `article_views` |
| `like_count` | `integer` | no | `0` | Denormalised count of `article_likes` |
| `comment_count` | `integer` | no | `0` | Denormalised count of visible public comments |
| `search_vector` | `tsvector` | (generated) | `GENERATED ALWAYS ... STORED` | Weighted title/excerpt/body |
| `submitted_at` | `timestamptz` | yes | | Last submit for review |
| `approved_at` | `timestamptz` | yes | | Last approval |
| `published_at` | `timestamptz` | yes | | Publication time, feed order |
| `published_by` | `uuid` | yes | | FK `users`, the editor/admin who published |
| `deleted_at` | `timestamptz` | yes | | Soft delete marker (`@DeleteDateColumn`) |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | `@UpdateDateColumn` |

**Keys and constraints**

| Name | Rule |
|------|------|
| `pk_articles` | `PRIMARY KEY (id)` |
| `uq_articles_slug` | `UNIQUE (slug)` — several `NULL` slugs are allowed (drafts) |
| `fk_articles_author` | `author_id → users(id) ON DELETE RESTRICT` |
| `fk_articles_category` | `category_id → categories(id) ON DELETE RESTRICT` |
| `fk_articles_published_by` | `published_by → users(id) ON DELETE RESTRICT` |
| `chk_articles_reading_minutes`, `_current_version`, `_view_count`, `_like_count`, `_comment_count` | each `>= 0` (a counter bug can never drive a value negative) |
| `chk_articles_published_fields` | `status <> 'PUBLISHED' OR (published_at IS NOT NULL AND slug IS NOT NULL AND category_id IS NOT NULL)` |
| `chk_articles_category_after_draft` | `status NOT IN ('UNDER_REVIEW','APPROVED','PUBLISHED') OR category_id IS NOT NULL` |

The two status checks put workflow invariants in the database itself: even a buggy
service or a manual `UPDATE` cannot publish an article with no slug, date or category.

**Indexes and the queries they serve**

| Index | Definition | Serves |
|-------|-----------|--------|
| `idx_articles_status_published` | `(status, published_at DESC) WHERE deleted_at IS NULL` | Public feed "latest published", editor queues by status |
| `idx_articles_author` | `(author_id, updated_at DESC)` | Writer's "My articles" list, most recently edited first |
| `idx_articles_category` | `(category_id)` | FK look-ups, "is this category in use" count |
| `idx_articles_search` | `GIN (search_vector)` | `search_vector @@ websearch_to_tsquery(...)` |
| `idx_articles_author_published` | `(author_id, published_at DESC) WHERE status='PUBLISHED' AND deleted_at IS NULL` | Author filter, author profile, author autocomplete |
| `idx_articles_category_published` | `(category_id, published_at DESC) WHERE status='PUBLISHED' AND deleted_at IS NULL` | Category tab and `category=` filter, already in feed order |

Partial indexes (`WHERE ...`) only contain live, published rows, so they stay small and
match the exact predicate every public query uses.

**Triggers:** none on `articles`. `updated_at` is set by TypeORM, and `search_vector` is a
generated column, so no trigger is needed to keep it current (§4.3).

**Entity:** `modules/articles/entities/article.entity.ts` (`Article`). Notable mappings:
`@ManyToMany(() => Tag)` with `@JoinTable({ name: 'article_tags', ... })`,
`@DeleteDateColumn` on `deleted_at` (so normal `find()` calls skip soft-deleted rows), and
`search_vector` is deliberately **not mapped**: TypeORM must never try to write a
generated column, so queries refer to it by name in raw SQL.

**Used by:** `ArticlesService` (create, update/autosave, soft delete, cover upload, each in
a transaction), `WorkflowService` (the only writer of `status`, `submitted_at`,
`approved_at`, `published_at`, `published_by`, `slug`), `VersionsService` (bumps
`current_version`), `VersionRestoreService`, `SearchService` and `article-search.ts`
(feed and search), `LikesService` / `CommentsService` / `ViewsService` (counters),
`AnalyticsService` (dashboards), `AiService` and `RelatedService`.

```sql
-- Published article page by slug
SELECT a.id, a.title, a.body_html, a.published_at, u.name AS author, c.name AS category
  FROM articles a
  JOIN users u ON u.id = a.author_id
  JOIN categories c ON c.id = a.category_id
 WHERE a.slug = 'right-to-repair' AND a.status = 'PUBLISHED' AND a.deleted_at IS NULL;
```

## 3.5 `article_tags`

**Purpose.** Junction table for the many-to-many relationship between articles and tags
(maximum five tags per article, enforced in the service and covered by a test).

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `article_id` | `uuid` | no | | FK `articles` |
| `tag_id` | `uuid` | no | | FK `tags` |

- **PK** `pk_article_tags (article_id, tag_id)` — no duplicate tagging; the PK index also
  serves "tags of these articles".
- **FKs** both `ON DELETE CASCADE`: deleting an article or a tag removes the links.
- **Index** `idx_article_tags_tag_article (tag_id, article_id)` (replaced the original
  `idx_article_tags_tag (tag_id)` in migration 7) serves the tag filter and tag facets as
  an index-only scan.
- **Entity:** no class of its own; it is the `@JoinTable` of `Article.tags`.
- **Used by:** `ArticlesService` (replace the tag set on save), `VersionsService`
  (aggregate slugs into a snapshot), `VersionRestoreService`, `TagsService` (remove relies on the cascade), search.

```sql
SELECT a.title FROM article_tags at
  JOIN tags t ON t.id = at.tag_id
  JOIN articles a ON a.id = at.article_id
 WHERE t.slug = 'climate' AND a.status = 'PUBLISHED' AND a.deleted_at IS NULL;
```

## 3.6 `article_versions` (append-only)

**Purpose.** Immutable snapshots of an article's content. A row is written when content
is saved (`SAVE`), submitted (`SUBMIT`), restored (`RESTORE`) and published (`PUBLISH`).
Editors compare versions and writers restore old ones.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `uuid` | no | `gen_random_uuid()` | PK |
| `article_id` | `uuid` | no | | FK `articles` |
| `version_number` | `integer` | no | | 1, 2, 3 ... per article |
| `title` | `varchar(150)` | no | | Snapshot |
| `excerpt` | `varchar(300)` | yes | | Snapshot |
| `body_html` | `text` | no | `''` | Snapshot |
| `category_id` | `uuid` | yes | | Snapshot, FK `categories` |
| `tag_slugs` | `text[]` | no | `'{}'` | Sorted tag slugs at save time |
| `status_at_save` | `article_status` | no | | Status when the snapshot was taken |
| `reason` | `varchar(40)` | no | | `SAVE`, `SUBMIT`, `RESTORE`, `PUBLISH` |
| `restored_from` | `integer` | yes | | Version number copied, only for `RESTORE` |
| `created_by` | `uuid` | no | | FK `users` |
| `created_at` | `timestamptz` | no | `now()` | |

**Constraints**

- `uq_article_versions_number UNIQUE (article_id, version_number)` — its index also
  serves "newest first" lists and "latest version" look-ups with a backward scan.
- `fk_article_versions_article ... ON DELETE CASCADE`,
  `fk_article_versions_category ... ON DELETE SET NULL`,
  `fk_article_versions_created_by ... ON DELETE RESTRICT`.
- `chk_article_versions_number CHECK (version_number >= 1)`.
- `chk_article_versions_reason CHECK (reason IN ('SAVE','SUBMIT','RESTORE','PUBLISH'))`.
- `chk_article_versions_restored_from`: `(reason = 'RESTORE') = (restored_from IS NOT NULL)`
  and `restored_from` is between 1 and `version_number - 1`. A restore must say what it
  restored, and only from an earlier version.

**Trigger:** `trg_article_versions_append_only BEFORE UPDATE OR DELETE ... EXECUTE
FUNCTION forbid_append_only_change()` (see §4.2).

**Entity:** `modules/versions/entities/article-version.entity.ts` (`ArticleVersion`).
**Used by:** `VersionsService` (`SNAPSHOT_SQL`, list, diff),
`VersionRestoreService` (restore in a transaction), `WorkflowService` (via the
`VersionsPort` on submit and publish).

The snapshot is one statement that bumps the counter and inserts the copy, so the version
number and the content can never disagree:

```sql
WITH bumped AS (
  UPDATE articles SET current_version = current_version + 1
   WHERE id = $1 AND deleted_at IS NULL
   RETURNING id, current_version, title, excerpt, body_html, category_id, status
)
INSERT INTO article_versions (article_id, version_number, title, excerpt, body_html,
    category_id, tag_slugs, status_at_save, reason, restored_from, created_by)
SELECT b.id, b.current_version, b.title, b.excerpt, b.body_html, b.category_id,
       coalesce((SELECT array_agg(t.slug ORDER BY t.slug)
                   FROM article_tags atg JOIN tags t ON t.id = atg.tag_id
                  WHERE atg.article_id = b.id), '{}'::text[]),
       b.status, $2::varchar, $3::integer, $4::uuid
  FROM bumped b
RETURNING version_number;
```

## 3.7 `article_reviews` (append-only)

**Purpose.** One row per editorial decision on a submitted article. It records which
version was reviewed and the feedback the writer sees.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `uuid` | no | `gen_random_uuid()` | PK |
| `article_id` | `uuid` | no | | FK `articles` |
| `reviewer_id` | `uuid` | no | | FK `users` (editor or admin) |
| `version_number` | `integer` | no | | Version that was reviewed |
| `decision` | `review_decision` | no | | `APPROVED`, `CHANGES_REQUESTED`, `REJECTED` |
| `feedback` | `text` | yes | | Required unless approved |
| `created_at` | `timestamptz` | no | `now()` | |

- FKs: `article_id ON DELETE CASCADE`, `reviewer_id ON DELETE RESTRICT`.
- `chk_article_reviews_version CHECK (version_number >= 0)`.
- `chk_article_reviews_feedback CHECK (decision = 'APPROVED' OR length(trim(coalesce(feedback,''))) > 0)`
  — rejecting or requesting changes without a reason is impossible even outside the API.
- **Index** `idx_reviews_article (article_id, created_at DESC)`: the review history panel.
- **Trigger** `trg_article_reviews_append_only` (same function as versions).
- **Entity:** `modules/reviews/entities/article-review.entity.ts` (`ArticleReview`).
- **Used by:** `WorkflowService` (inserts the review inside the decision transaction),
  `ReviewsService` (review queue, history, start review), `AnalyticsService` (approval rate,
  time to decision).

```sql
SELECT r.created_at, u.name AS reviewer, r.decision, r.version_number, r.feedback
  FROM article_reviews r JOIN users u ON u.id = r.reviewer_id
 WHERE r.article_id = $1 ORDER BY r.created_at DESC;
```

## 3.8 `comments`

**Purpose.** Two kinds of discussion in one table: `PUBLIC` reader comments on published
articles, and `EDITORIAL` feedback threads between the author and editors during review.
Replies are one level deep.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `uuid` | no | `gen_random_uuid()` | PK |
| `article_id` | `uuid` | no | | FK `articles` |
| `author_id` | `uuid` | no | | FK `users` |
| `parent_id` | `uuid` | yes | | FK `comments`; `NULL` = top-level |
| `type` | `comment_type` | no | `'PUBLIC'` | `PUBLIC` or `EDITORIAL` |
| `body` | `varchar(2000)` | no | | Plain text |
| `state` | `comment_state` | no | `'VISIBLE'` | `VISIBLE`, `HIDDEN` (moderated), `DELETED` (soft) |
| `moderated_by` | `uuid` | yes | | FK `users`, who hid/restored it |
| `moderated_at` | `timestamptz` | yes | | When |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | `@UpdateDateColumn` |

**Constraints**

- FKs: `article_id ON DELETE CASCADE`, `author_id ON DELETE RESTRICT`,
  `parent_id → comments(id) ON DELETE CASCADE` (self-reference),
  `moderated_by ON DELETE SET NULL`.
- `chk_comments_body CHECK (length(btrim(body)) > 0 AND char_length(body) <= 2000)`.
- `chk_comments_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id)`.
- `chk_comments_moderation CHECK (moderated_by IS NULL OR moderated_at IS NOT NULL)`.

**Indexes**

| Index | Definition | Serves |
|-------|-----------|--------|
| `idx_comments_article` | `(article_id, created_at DESC)` | Comment list under an article |
| `idx_comments_parent` | `(parent_id, created_at) WHERE parent_id IS NOT NULL` | Replies of a page of top-level comments, oldest first |
| `idx_comments_public_recent` | `(created_at DESC) WHERE type = 'PUBLIC'` | Moderation queue of recent public comments |

**Trigger** `trg_comments_parent BEFORE INSERT OR UPDATE OF parent_id, article_id, type`
runs `check_comment_parent()`: a reply must answer a **top-level** comment of the **same
article** and the **same type** (§4.2). A CHECK constraint cannot do this because it would
need to read another row.

**Entity:** `modules/comments/entities/comment.entity.ts` (`Comment`).
**Used by:** `CommentsService` — `createPublic`, `createFeedback`, `remove` (soft delete:
`state = 'DELETED'`) and `moderate` each run in a transaction that also adjusts
`articles.comment_count` (only `VISIBLE PUBLIC` comments count, see `comment-rules.ts`)
and inserts notifications for the thread.

```sql
-- Top-level public comments, hiding deleted ones that have no live replies
SELECT c.id, u.name, c.body, c.created_at
  FROM comments c JOIN users u ON u.id = c.author_id
 WHERE c.article_id = $1 AND c.type = 'PUBLIC' AND c.parent_id IS NULL
   AND (c.state <> 'DELETED' OR EXISTS (
        SELECT 1 FROM comments r WHERE r.parent_id = c.id AND r.state <> 'DELETED'))
 ORDER BY c.created_at DESC LIMIT 20;
```

## 3.9 `notifications`

**Purpose.** In-app inbox. One row per message to one recipient, for example "Your article
was approved" or "New submission waiting".

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `uuid` | no | `gen_random_uuid()` | PK |
| `recipient_id` | `uuid` | no | | FK `users` |
| `type` | `varchar(40)` | no | | `REVIEW_STARTED`, `CHANGES_REQUESTED`, `APPROVED`, `REJECTED`, `PUBLISHED`, `NEW_SUBMISSION`, `NEW_COMMENT`, `COMMENT_REPLY` |
| `title` | `varchar(140)` | no | | Text shown in the bell menu |
| `link` | `varchar(255)` | yes | | Frontend route to open |
| `article_id` | `uuid` | yes | | FK `articles` |
| `read_at` | `timestamptz` | yes | | `NULL` = unread |
| `created_at` | `timestamptz` | no | `now()` | |

- FKs `recipient_id ON DELETE CASCADE`, `article_id ON DELETE CASCADE` (a notification
  about a removed article is meaningless).
- `chk_notifications_title CHECK (length(btrim(title)) > 0)`.
- `type` is `varchar`, not an enum, so a new notification kind needs no migration.

| Index | Definition | Serves |
|-------|-----------|--------|
| `idx_notifications_unread` | `(recipient_id, created_at DESC) WHERE read_at IS NULL` | Unread badge count and "unread only" filter |
| `idx_notifications_recipient` | `(recipient_id, created_at DESC)` | Full inbox, newest first |

**Entity:** `modules/notifications/entities/notification.entity.ts` (`Notification`).
**Used by:** `NotificationsService` (list, unread count, mark read, mark all read), and
every service that notifies (`WorkflowService`, `CommentsService`, `ReviewsService`)
through the `NotificationsPort`, always with the caller's transaction `manager`, so a
notification is only stored if the action that caused it commits.

```sql
UPDATE notifications SET read_at = now()
 WHERE id = $1 AND recipient_id = $2 AND read_at IS NULL;

SELECT count(*) FROM notifications WHERE recipient_id = $1 AND read_at IS NULL;
```

## 3.10 `article_likes`

**Purpose.** Which user liked which article. Junction table for the users-articles
"likes" many-to-many relationship.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `article_id` | `uuid` | no | | FK `articles` |
| `user_id` | `uuid` | no | | FK `users` |
| `created_at` | `timestamptz` | no | `now()` | |

- **PK** `pk_article_likes (article_id, user_id)`: a user can like an article once. The
  application uses `INSERT ... ON CONFLICT DO NOTHING`, so double clicks are harmless.
- Both FKs `ON DELETE CASCADE`.
- **Index** `idx_article_likes_user (user_id, created_at DESC)`: "articles I liked".
- **Entity:** `modules/likes/entities/article-like.entity.ts` (`ArticleLike`, two
  `@PrimaryColumn`s).
- **Used by:** `LikesService.like/unlike` (transaction with `articles.like_count`),
  feed queries (`liked_by_me`), analytics.

```sql
INSERT INTO article_likes (article_id, user_id) VALUES ($1, $2)
ON CONFLICT DO NOTHING RETURNING article_id;
-- only if a row came back:
UPDATE articles SET like_count = like_count + 1 WHERE id = $1;
```

## 3.11 `article_views`

**Purpose.** One row per **counted** view of a published article, for the analytics
charts. The API de-duplicates views per viewer and article (30-minute window), ignores
bots and the author's own views.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `bigserial` | no | sequence | PK |
| `article_id` | `uuid` | no | | FK `articles` |
| `viewer_id` | `uuid` | yes | | FK `users`, for logged-in readers |
| `visitor_key` | `varchar(64)` | yes | | HMAC of the anonymous `sid_v` cookie (never the raw cookie or an IP) |
| `viewed_at` | `timestamptz` | no | `now()` | |

- FKs `article_id ON DELETE CASCADE`, `viewer_id ON DELETE SET NULL` (the view still
  counts if the user is later removed).
- `chk_article_views_one_identity CHECK (viewer_id IS NULL OR visitor_key IS NULL)`:
  never both identities on one row.

| Index | Definition | Serves |
|-------|-----------|--------|
| `idx_views_article_time` | `(article_id, viewed_at)` | Per-article views series and the de-duplication check |
| `idx_views_viewed_at` | `(viewed_at)` | Platform-wide views per week (admin dashboard) |

**Entity:** `modules/analytics/entities/article-view.entity.ts` (`ArticleView`).
**Used by:** `ViewsService.recordView` (transaction with an advisory lock, then insert and
`view_count + 1`), `AnalyticsService` (charts).

```sql
SELECT date_trunc('day', viewed_at) AS day, count(*) AS views
  FROM article_views
 WHERE article_id = $1 AND viewed_at > now() - interval '30 days'
 GROUP BY 1 ORDER BY 1;
```

## 3.12 `activity_logs` (append-only)

**Purpose.** The audit trail: who did what to which entity, and when. Written for every
workflow transition, role/status change, category/tag administration, article creation
and deletion, comment moderation, login events and more. Shown to admins on the Activity
Log screen and used by analytics ("time in review").

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `bigserial` | no | sequence | PK, insertion order |
| `actor_id` | `uuid` | yes | | FK `users`; `NULL` for system actions or deleted users |
| `action` | `varchar(50)` | no | | e.g. `ARTICLE_CREATED`, `ARTICLE_SUBMITTED`, `REVIEW_STARTED`, `USER_ROLE_CHANGED` |
| `entity_type` | `varchar(30)` | no | | `ARTICLE`, `USER`, `COMMENT`, `CATEGORY`, `TAG` ... |
| `entity_id` | `uuid` | yes | | Id of the affected row |
| `metadata` | `jsonb` | no | `'{}'::jsonb` | Details, e.g. `{"from":"DRAFT","to":"UNDER_REVIEW"}` |
| `ip_hash` | `varchar(64)` | yes | | Hashed client IP, never the raw address |
| `created_at` | `timestamptz` | no | `now()` | |

- FK `fk_activity_logs_actor → users ON DELETE SET NULL`: the log outlives the user.
- `entity_id` is deliberately **not** a foreign key: it is polymorphic (points into
  different tables depending on `entity_type`) and must survive deletion of the entity.

| Index | Definition | Serves |
|-------|-----------|--------|
| `idx_activity_created` | `(created_at DESC)` | Admin log, newest first, unfiltered |
| `idx_activity_actor` | `(actor_id, created_at DESC)` | Filter by user |
| `idx_activity_entity_action` | `(entity_id, action, created_at DESC)` | "Who started reviewing this article" (`REVIEW_STARTED`) in the review queue |
| `idx_activity_entity` | `(entity_type, entity_id, created_at)` | An entity's audit trail, time-in-review analytics, `?entityType=&entityId=` filter |
| `idx_activity_action` | `(action, created_at)` | `?action=` filter, editor dashboard recent activity, list of distinct actions |

**Append-only:** there is no update or delete endpoint and no `updated_at`. Unlike versions
and reviews, this rule is enforced by the application (the docs list it as append-only;
there is no trigger on this table — see §9.2).

**Entity:** `modules/activity-logs/entities/activity-log.entity.ts` (`ActivityLog`).
**Used by:** `ActivityLogService.record(entry, manager)` — called by nearly every
service inside its own transaction; `ActivityLogsService` (admin list and filters),
`ReviewsService`, `AnalyticsService`.

```sql
SELECT l.created_at, u.name AS actor, l.action, l.entity_type, l.metadata
  FROM activity_logs l LEFT JOIN users u ON u.id = l.actor_id
 WHERE l.action = 'ARTICLE_PUBLISHED'
 ORDER BY l.created_at DESC LIMIT 50;
```

## 3.13 `ai_suggestions`

**Purpose.** Every suggestion the AI service made for an article (category with
confidence, alternatives, tags), and what the writer did with it. It doubles as the
ground-truth log used to evaluate the model on live data.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `uuid` | no | `gen_random_uuid()` | PK |
| `article_id` | `uuid` | no | | FK `articles` |
| `requested_by` | `uuid` | no | | FK `users` |
| `model_version` | `varchar(40)` | no | | Which trained model answered |
| `suggested_category` | `varchar(60)` | no | | Model label (matches `categories.ai_label`) |
| `category_confidence` | `numeric(4,3)` | no | `0` | 0.000 to 1.000 |
| `alternative_categories` | `jsonb` | no | `'[]'::jsonb` | e.g. `[{"label":"business","confidence":0.12}]` |
| `suggested_tags` | `text[]` | no | `'{}'` | |
| `accepted_category` | `boolean` | yes | | `NULL` until the writer acts |
| `accepted_tags` | `text[]` | yes | | Tags the writer kept |
| `final_category_label` | `varchar(60)` | yes | | Label of the category actually submitted (ground truth) |
| `created_at` | `timestamptz` | no | `now()` | |

- FKs `article_id ON DELETE CASCADE`, `requested_by ON DELETE RESTRICT`.
- `chk_ai_suggestions_confidence CHECK (category_confidence >= 0 AND category_confidence <= 1)`.
- `chk_ai_suggestions_alternatives CHECK (jsonb_typeof(alternative_categories) = 'array')`.
- **Index** `idx_ai_suggestions_article (article_id, created_at DESC)`: latest suggestion
  for an article.
- **Entity:** `modules/ai/entities/ai-suggestion.entity.ts` (`AiSuggestion`; `numeric`
  is read through a transformer into a JS `number`).
- **Used by:** `AiService` (store a suggestion, `recordAcceptance` in a transaction,
  `recordOnSubmit` from the workflow), `AnalyticsService` (acceptance and accuracy rates).
  The AI service itself (FastAPI) has **no** database access.

```sql
SELECT model_version,
       count(*) FILTER (WHERE accepted_category) AS accepted,
       count(*) FILTER (WHERE final_category_label = suggested_category) AS correct,
       count(*) FILTER (WHERE final_category_label IS NOT NULL) AS judged
  FROM ai_suggestions GROUP BY model_version;
```

## 3.14 `typeorm_migrations`

**Purpose.** TypeORM's bookkeeping table, named by `migrationsTableName:
'typeorm_migrations'`. Created automatically by the first `migration:run`.

| Column | Type | Null | Default | Description |
|--------|------|------|---------|-------------|
| `id` | `serial` | no | sequence | PK |
| `timestamp` | `bigint` | no | | The number in the migration file name |
| `name` | `varchar` | no | | Class name, e.g. `SearchIndexes1797638400000` |

`migration:run` compares the files in `migrations/` with these rows and runs the missing
ones in timestamp order (by default inside one transaction, so a failure leaves the schema unchanged); `migration:revert` runs the newest
one's `down()` and deletes its row. Application code never touches this table.

```sql
SELECT id, timestamp, name FROM typeorm_migrations ORDER BY timestamp;
```

# 4. Types, functions and triggers

## 4.1 Enum types

PostgreSQL enums make invalid values impossible and cost four bytes per value. TypeORM
maps each one with `type: 'enum', enum: X, enumName: 'x'` so it reuses the existing type
instead of inventing its own name.

```sql
CREATE TYPE "user_role"       AS ENUM ('ADMIN', 'EDITOR', 'WRITER', 'READER');
CREATE TYPE "article_status"  AS ENUM ('DRAFT', 'UNDER_REVIEW', 'CHANGES_REQUESTED',
                                       'APPROVED', 'PUBLISHED', 'REJECTED');
CREATE TYPE "review_decision" AS ENUM ('APPROVED', 'CHANGES_REQUESTED', 'REJECTED');
CREATE TYPE "comment_type"    AS ENUM ('PUBLIC', 'EDITORIAL');
CREATE TYPE "comment_state"   AS ENUM ('VISIBLE', 'HIDDEN', 'DELETED');
```

| Type | Used in | TypeScript enum |
|------|---------|-----------------|
| `user_role` | `users.role` | `Role` (`common/enums`) |
| `article_status` | `articles.status`, `article_versions.status_at_save` | `ArticleStatus` |
| `review_decision` | `article_reviews.decision` | `ReviewDecision` |
| `comment_type` | `comments.type` | `CommentType` |
| `comment_state` | `comments.state` | `CommentState` |

Values that change more often (`article_versions.reason`, `notifications.type`,
`activity_logs.action`, `entity_type`) are `varchar` instead; `reason` still gets a CHECK.

Other non-scalar types used: `citext` (email), `uuid`, `jsonb` (`metadata`,
`alternative_categories`), `text[]` (`tag_slugs`, `suggested_tags`, `accepted_tags`),
`tsvector` (search), `numeric(4,3)` (confidence), `timestamptz` everywhere for time.

## 4.2 Trigger functions

### `forbid_append_only_change()` — append-only enforcement

Attached to `article_versions` and `article_reviews`:

```sql
CREATE TRIGGER "trg_article_versions_append_only"
  BEFORE UPDATE OR DELETE ON "article_versions"
  FOR EACH ROW EXECUTE FUNCTION "forbid_append_only_change"();
CREATE TRIGGER "trg_article_reviews_append_only"
  BEFORE UPDATE OR DELETE ON "article_reviews"
  FOR EACH ROW EXECUTE FUNCTION "forbid_append_only_change"();
```

Current definition (from migration `1797724900000-FixAppendOnlyTrigger`):

```sql
CREATE OR REPLACE FUNCTION "forbid_append_only_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM "articles" WHERE "id" = OLD."article_id") THEN
    RETURN OLD; -- ON DELETE CASCADE from a hard-deleted article
  END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'article_versions' THEN
    IF OLD."category_id" IS NOT NULL AND NEW."category_id" IS NULL
       AND NOT EXISTS (SELECT 1 FROM "categories" WHERE "id" = OLD."category_id")
       AND (to_jsonb(NEW) - 'category_id') = (to_jsonb(OLD) - 'category_id') THEN
      RETURN NEW; -- ON DELETE SET NULL from a deleted category
    END IF;
  END IF;
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
```

How it works, line by line:

1. A `DELETE` is allowed only when the parent article no longer exists. That is exactly
   the situation of an `ON DELETE CASCADE` from a hard-deleted article (the cascade runs
   after the article row is gone). Any other delete fails.
2. An `UPDATE` of `article_versions` is allowed only if it is the `ON DELETE SET NULL`
   from a deleted category: the old `category_id` pointed to a category that no longer
   exists, the new one is `NULL`, and **every other column is unchanged** (the two rows
   are compared as JSON with `category_id` removed).
3. Everything else raises SQLSTATE `23001 restrict_violation` with a clear message such as
   `article_reviews is append-only: UPDATE is not allowed`.

Why the fix migration exists: the first version put `TG_TABLE_NAME = 'article_versions'`
and `OLD."category_id" ...` in the same `AND` chain. PL/pgSQL does not short-circuit
`AND`, so for an `article_reviews` row it evaluated `OLD.category_id`, which does not exist
on that table, and failed with `record "old" has no field "category_id"` instead of the
intended error. The table test is now an outer `IF`.

### `check_comment_parent()` — reply rules

```sql
CREATE FUNCTION "check_comment_parent"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  p RECORD;
BEGIN
  IF NEW."parent_id" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT "article_id", "parent_id", "type" INTO p FROM "comments" WHERE "id" = NEW."parent_id";
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key reports a missing parent
  END IF;
  IF p."parent_id" IS NOT NULL OR p."article_id" <> NEW."article_id" OR p."type" <> NEW."type" THEN
    RAISE EXCEPTION 'comments: a reply must answer a top-level comment of the same article and type'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "trg_comments_parent"
  BEFORE INSERT OR UPDATE OF "parent_id", "article_id", "type" ON "comments"
  FOR EACH ROW EXECUTE FUNCTION "check_comment_parent"();
```

It guarantees three things that a CHECK constraint cannot (they need the parent row):
replies are only one level deep, a reply belongs to the same article as its parent, and a
public comment can never be a reply inside an editorial thread (or the reverse). The
service checks the same rules first to return friendly errors; the trigger is the
safety net.

## 4.3 `updated_at` and `search_vector` maintenance — why there are no triggers

- **`updated_at`** is not maintained by a database trigger. Every mutable entity declares
  `@UpdateDateColumn`, and TypeORM sets the column to the current time in every
  `save()`/`update()` it issues. The column default `now()` covers inserts. Raw SQL
  updates that only touch counters (for example `like_count + 1`) intentionally leave
  `updated_at` alone, so liking an article does not make it look "edited".
- **`search_vector`** is a **stored generated column**, not a trigger-maintained column:

```sql
"search_vector" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', "title"), 'A')
 || setweight(to_tsvector('english', coalesce("excerpt", '')), 'B')
 || setweight(to_tsvector('english', "body_text"), 'C')
) STORED
```

  PostgreSQL recomputes it whenever `title`, `excerpt` or `body_text` change, inside the
  same statement. It can never be stale and no application code writes it (writing to it
  is an error, which is why the entity does not map it).

Summary of all triggers in the database:

| Trigger | Table | Timing / events | Function |
|---------|-------|-----------------|----------|
| `trg_article_versions_append_only` | `article_versions` | BEFORE UPDATE OR DELETE, per row | `forbid_append_only_change()` |
| `trg_article_reviews_append_only` | `article_reviews` | BEFORE UPDATE OR DELETE, per row | `forbid_append_only_change()` |
| `trg_comments_parent` | `comments` | BEFORE INSERT OR UPDATE OF parent_id, article_id, type | `check_comment_parent()` |

# 5. Relationships

## 5.1 Relationships in words

| Relationship | Kind | Implemented by |
|--------------|------|----------------|
| A user **writes** many articles; an article has one author | 1:N | `articles.author_id` |
| A user **publishes** many articles | 1:N (optional) | `articles.published_by` |
| A category **contains** many articles; an article has at most one category | 1:N | `articles.category_id` (nullable while drafting) |
| Articles **are tagged with** tags | M:N | `article_tags (article_id, tag_id)` |
| An article **has** many versions | 1:N | `article_versions.article_id`, numbered by `version_number` |
| A user **saves** many versions | 1:N | `article_versions.created_by` |
| An article **receives** many reviews; an editor **writes** many reviews | 1:N each | `article_reviews.article_id`, `reviewer_id` |
| An article **has** many comments; a user **writes** many comments | 1:N each | `comments.article_id`, `author_id` |
| A comment **has** many replies | 1:N (self, one level) | `comments.parent_id` |
| A user **receives** many notifications | 1:N | `notifications.recipient_id` |
| Users **like** articles | M:N | `article_likes (article_id, user_id)` |
| An article **is viewed** many times | 1:N | `article_views.article_id` |
| A user **performs** many logged actions | 1:N | `activity_logs.actor_id` |
| An article **gets** many AI suggestions | 1:N | `ai_suggestions.article_id` |

## 5.2 What happens on delete

| When this is deleted ... | ... these rows are | Rule |
|--------------------------|-------------------|------|
| an article (hard delete) | versions, reviews, tag links, comments, likes, views, notifications, AI suggestions are removed | CASCADE |
| a category | refused while any article uses it; versions keep their snapshot with `category_id = NULL` | RESTRICT / SET NULL |
| a tag | its `article_tags` links are removed; versions keep the slug text | CASCADE |
| a user | refused if they authored articles, versions, reviews, comments or AI requests; otherwise their notifications and likes go, and their views/log rows/moderation marks keep existing with `NULL` | RESTRICT / CASCADE / SET NULL |
| a top-level comment (hard delete) | its replies | CASCADE (self-FK) |

The RESTRICT rules protect editorial history: an account that wrote or reviewed content is
deactivated (`users.is_active = false`) rather than deleted.

## 5.3 Soft deletes

| Table | Soft-delete mechanism | Effect |
|-------|-----------------------|--------|
| `articles` | `deleted_at timestamptz` + TypeORM `@DeleteDateColumn`; `ArticlesService.remove` calls `repo.softDelete({ id })` and only allows it for drafts | Row stays for the audit trail; TypeORM `find()` adds `deleted_at IS NULL` automatically; raw SQL and every partial index include `deleted_at IS NULL` |
| `comments` | `state = 'DELETED'` | The row stays so replies keep their parent; the list hides deleted top-level comments that have no live replies |
| `users` | `is_active = false` | Login refused, refresh token cleared, history intact |

Hard deletes are used only where history does not matter (tag links, likes on unlike,
notifications cascading with their user, test cleanup).

# 6. Full-text search design

Search runs entirely inside PostgreSQL; there is no external search engine.

## 6.1 The document: a weighted `tsvector`

`to_tsvector('english', text)` splits text into words, drops stop words (*the*, *and*)
and reduces words to their stems (*publishing*, *published* → `publish`). `setweight`
labels each part so matches can be ranked by where they occur:

| Weight | Source | Meaning |
|--------|--------|---------|
| A | `title` | A match in the title counts most |
| B | `excerpt` (`coalesce` to `''` because it is nullable) | Summary |
| C | `body_text` | Plain-text body (derived from the sanitised HTML on every save) |

The three vectors are concatenated with `||` in the generated column shown in §4.3.
Indexing `body_text` rather than `body_html` keeps tags and attributes out of the index.

## 6.2 The index: GIN

```sql
CREATE INDEX "idx_articles_search" ON "articles" USING GIN ("search_vector");
```

A GIN (Generalised Inverted Index) maps each lexeme to the list of rows that contain it,
so `search_vector @@ query` looks up a few posting lists instead of scanning every
article.

## 6.3 The query: `websearch_to_tsquery`

`article-search.ts` builds every search with:

```ts
export const TS_QUERY = "websearch_to_tsquery('english', :q)";
// filter
clauses.push({ sql: `a.search_vector @@ ${TS_QUERY}`, params: { q } });
// relevance ordering
expression: `ts_rank_cd(a.search_vector, ${TS_QUERY})`
```

`websearch_to_tsquery` accepts what people type into a search box — `"exact phrase"`,
`-excluded`, `or` — and **never raises a syntax error** on odd input, unlike
`to_tsquery`. The value is always passed as a bound parameter (`:q` / `$2`), never
concatenated into SQL.

Ranking: `ts_rank_cd` (cover density) scores how many query terms appear, how close
together, and with which weights. The `relevance` sort orders by that score, then
`published_at DESC`, then `id DESC` as a stable tie-breaker so pagination never repeats or
skips a row. Other sorts are `latest` and `popular`, where popularity is the expression
`(a.view_count + 3 * a.like_count + 2 * a.comment_count)` over the denormalised counters.

## 6.4 Snippets: `ts_headline`

```ts
export const HEADLINE_OPTIONS = `StartSel=«, StopSel=», MaxWords=35, MinWords=15,
  ShortWord=3, HighlightAll=false`;
export const HEADLINE_SQL = `ts_headline('english',
    translate(a.body_text, '«»', '‹›'),
    websearch_to_tsquery('english', $2),
    '${HEADLINE_OPTIONS}')`;
```

`ts_headline` returns a 15–35 word fragment of the body with the matched words wrapped in
`«` and `»`. Any guillemets already in the text are first swapped for `‹ ›`, so the only
double guillemets left are markers. The frontend splits on the markers and renders
`<mark>` elements itself: no HTML from the database is injected into the page. Headlines
are computed only for the rows on the current page, because `ts_headline` is expensive.

## 6.5 A complete search query

```sql
SELECT a.id, a.title, a.slug,
       ts_rank_cd(a.search_vector, websearch_to_tsquery('english', $1)) AS sort_key
  FROM articles a
 WHERE a.status = 'PUBLISHED' AND a.deleted_at IS NULL
   AND a.search_vector @@ websearch_to_tsquery('english', $1)
 ORDER BY sort_key DESC, a.published_at DESC, a.id DESC
 LIMIT 12;
```

# 7. Transactions

Every operation that writes more than one row that must stay consistent runs in
`this.dataSource.transaction(async (manager) => { ... })`. TypeORM opens a `BEGIN`, passes
an `EntityManager` bound to that connection, and issues `COMMIT` when the callback
resolves or `ROLLBACK` if it throws. Helpers such as `ActivityLogService.record`,
`NotificationsPort.notify` and `VersionsService.snapshot` take that `manager` as an
argument so their writes join the caller's transaction.

| Operation (service method) | Tables written | Why it must be atomic |
|----------------------------|----------------|-----------------------|
| Register (`AuthService.register`) | `users`, `activity_logs` | No account without its audit entry |
| Change password / role / status (`UsersService`) | `users` (also clears `refresh_token_hash`), `activity_logs` | Role change and forced logout happen together |
| Create article (`ArticlesService.create`) | `articles`, `tags`, `article_tags`, `article_versions`, `activity_logs` | The article and its version 1 appear together |
| Save / autosave (`ArticlesService.update`) | `articles`, `article_tags`, `article_versions`, `activity_logs`; may reopen a `CHANGES_REQUESTED` article via `WorkflowService` | Content and its snapshot agree |
| Cover image (`writeCover`) | `articles`, `activity_logs` | Uses `pessimistic_write` lock |
| Delete draft (`ArticlesService.remove`) | `articles.deleted_at`, `activity_logs` | |
| Workflow transition (`WorkflowService.transition`): submit, start/decide review, publish | `articles` (guarded status update), `article_versions`, `article_reviews`, `ai_suggestions`, `notifications`, `activity_logs` | A decision without its review row or notification must be impossible |
| Start review (`ReviewsService.startReview`) | `activity_logs` (`REVIEW_STARTED`), `notifications` | |
| Restore version (`VersionRestoreService.restore`) | `articles`, `article_tags`, `article_versions`, `activity_logs` | |
| Comment create / delete / moderate (`CommentsService`) | `comments`, `articles.comment_count`, `notifications`, `activity_logs` | Counter matches the visible rows |
| Like / unlike (`LikesService`) | `article_likes`, `articles.like_count` | Counter matches the rows |
| Record view (`ViewsService.recordView`) | `article_views`, `articles.view_count` | De-dup check and insert are serialised |
| AI acceptance (`AiService.recordAcceptance`) | `ai_suggestions` (+ checks article/category) | |
| Category create / update / remove, tag rename / remove | `categories` or `tags`, `activity_logs` | "In use" check and delete in one step |
| Seed (`run-seed.ts`) | all tables | All-or-nothing demo data |

## 7.1 Concurrency techniques

**Guarded status update.** `WorkflowService` never reads-then-writes the status. It runs

```sql
UPDATE articles SET status = :to, ...
 WHERE id = :id AND status = :from AND deleted_at IS NULL;
```

and checks `result.affected`. If two editors approve and reject at the same moment, the
second statement matches zero rows (the status already changed) and the API returns
`409 Conflict`; its whole transaction rolls back, so no stray review or notification is
left behind.

**Advisory lock for view de-duplication.** Two requests from the same viewer could both
see "no view in the last 30 minutes" and both insert. `recordView` first takes

```sql
SELECT pg_advisory_xact_lock(hashtextextended('article-view:<article>:<identity>', 0));
```

which serialises only requests for the same article and viewer, and is released
automatically at commit.

**Single-statement counters.** Counters are changed with `SET x = x + 1` in SQL (never
read-modify-write in JavaScript), and `unlike` uses a CTE so the decrement happens only
when a like row was really deleted:

```sql
WITH removed AS (
  DELETE FROM article_likes WHERE article_id = $1 AND user_id = $2
  RETURNING article_id
)
UPDATE articles SET like_count = like_count - 1
 WHERE id = $1 AND EXISTS (SELECT 1 FROM removed);
```

**Row lock for cover uploads.** `findOne({ where: { id }, lock: { mode:
'pessimistic_write' } })` issues `SELECT ... FOR UPDATE` so two uploads cannot both delete
the "previous" file.

A note on saves: `ArticleSaveHook.afterSave` runs inside the save transaction. On create it
always writes version 1; on later saves it calls `snapshotIfChanged`, which writes a new
version only when title, excerpt, body, category or tags differ from the latest version,
so autosave does not flood the history.

# 8. Normalisation

## 8.1 First normal form (1NF)

Every column holds one atomic value and every table has a primary key.

- Tags are **not** stored as a comma-separated string on `articles`; each article-tag pair
  is a row in `article_tags`. Same for likes in `article_likes`.
- Each review is its own row in `article_reviews`, instead of "review1, review2" columns.

Arrays (`article_versions.tag_slugs`, `ai_suggestions.suggested_tags`) look like an
exception but are **historical snapshots** treated as one immutable value ("the tag set at
that moment"). They are never searched or joined element by element, and they must not
change when a tag is later renamed or deleted, which a foreign key would force.

## 8.2 Second normal form (2NF)

No non-key column depends on only part of a composite key. The composite-key tables are
`article_tags (article_id, tag_id)` — no non-key columns at all — and `article_likes
(article_id, user_id)`, whose only non-key column `created_at` describes the pair (when
*this user* liked *this article*). Tag names live in `tags`, not in `article_tags`;
user names live in `users`, not in `article_likes`.

## 8.3 Third normal form (3NF)

No non-key column depends on another non-key column.

- An article stores `author_id`, not the author's name or email; a name change is one
  update in `users`.
- An article stores `category_id`, not the category name or slug.
- `article_reviews` stores `reviewer_id`, not the reviewer's role.
- Notifications store `article_id` and a `link`, not a copy of the article.

## 8.4 Deliberate denormalisation

Some values are stored redundantly on purpose, each with a reason and a mechanism that
keeps it correct:

| Redundant value | Derivable from | Why it is stored | How it stays correct |
|-----------------|----------------|------------------|---------------------|
| `articles.view_count`, `like_count`, `comment_count` | `count(*)` of `article_views`, `article_likes`, visible public `comments` | The feed shows counts and sorts by popularity for every card; counting per row would be slow | Changed only in the same transaction as the child row, with `x = x ± 1`; CHECK `>= 0`; the seed recomputes them |
| `articles.body_text` | `body_html` | Search and AI need plain text; stripping HTML per query is expensive | Rebuilt by `buildArticleContent` on every save |
| `articles.search_vector` | `title`, `excerpt`, `body_text` | GIN index needs a stored column | Generated column, recomputed by PostgreSQL |
| `articles.reading_minutes` | word count of the body | Shown on every card | Recomputed on save |
| `articles.current_version` | `max(version_number)` | Cheap "latest version" check, safe numbering | Bumped in the same statement that inserts the version |
| `article_versions.*` content, `tag_slugs` | the article at that time | History must not change when the article does | Append-only trigger |
| `ai_suggestions.final_category_label` | the category's `ai_label` at submit time | Ground truth must survive category edits | Written once at submit |

# 9. Migration history

## 9.1 Migrations in order

| # | File | What it did |
|---|------|-------------|
| 1 | `1797120000000-InitUsersAndActivityLogs.ts` | `CREATE EXTENSION citext`; enum `user_role`; tables `users` (unique email) and `activity_logs` (FK actor SET NULL); indexes `idx_activity_created`, `idx_activity_actor` |
| 2 | `1797206400000-CategoriesTagsArticles.ts` | enum `article_status`; tables `categories`, `tags` (+ `idx_tags_slug_prefix`), `articles` (generated `search_vector`, counters, all CHECKs), `article_tags`; indexes `idx_articles_status_published`, `idx_articles_author`, `idx_articles_category`, GIN `idx_articles_search`, `idx_article_tags_tag` |
| 3 | `1797292800000-ArticleReviews.ts` | enum `review_decision`; table `article_reviews` with the feedback CHECK; `idx_reviews_article`; on `activity_logs`, `idx_activity_entity_action` for the review queue |
| 4 | `1797379200000-ArticleVersions.ts` | table `article_versions` with numbering, reason and restore CHECKs; function `forbid_append_only_change()`; triggers on `article_versions` and `article_reviews` |
| 5 | `1797465600000-CommentsNotificationsLikes.ts` | enums `comment_type`, `comment_state`; `comments` (+3 indexes, function and trigger `check_comment_parent`); `notifications` (+2 indexes); `article_likes` (+ `idx_article_likes_user`) |
| 6 | `1797552000000-AiSuggestions.ts` | `ai_suggestions` with confidence and JSON-array CHECKs; `idx_ai_suggestions_article` |
| 7 | `1797638400000-SearchIndexes.ts` | Replaces `idx_article_tags_tag` with `idx_article_tags_tag_article (tag_id, article_id)`; adds partial indexes `idx_articles_author_published`, `idx_articles_category_published` |
| 8 | `1797724800000-ArticleViews.ts` | `article_views` with one-identity CHECK; `idx_views_article_time`, `idx_views_viewed_at` |
| 9 | `1797724900000-FixAppendOnlyTrigger.ts` | `CREATE OR REPLACE` of `forbid_append_only_change()` with the table check as an outer `IF` (PL/pgSQL does not short-circuit `AND`) |
| 10 | `1797811200000-ActivityLogIndexes.ts` | `idx_activity_entity (entity_type, entity_id, created_at)` and `idx_activity_action (action, created_at)` for the admin activity log and analytics |

Each file's `down()` drops what its `up()` created in reverse order (tables, then types
and functions), so `migration:revert` can walk the schema back one step at a time. The
timestamps are one day apart (86 400 000 ms) except the fix, which was inserted 100 s after
migration 8 to keep the order.

## 9.2 Differences between docs, entities and migrations

Checked while writing this guide (the migrations are the truth):

| Item | `docs/03-database.md` / entities | Actual schema |
|------|----------------------------------|---------------|
| Index list in docs §4 | Lists `idx_article_tags_tag` and 11 indexes | That index was dropped in migration 7; the database also has `idx_tags_slug_prefix`, `idx_articles_author_published`, `idx_articles_category_published`, `idx_article_tags_tag_article`, `idx_comments_parent`, `idx_comments_public_recent`, `idx_notifications_recipient`, `idx_article_likes_user`, `idx_views_viewed_at`, `idx_ai_suggestions_article`, `idx_activity_entity_action`, `idx_activity_entity`, `idx_activity_action` |
| Append-only `activity_logs` | Docs say versions, reviews **and** activity logs are append-only | Triggers exist only on versions and reviews; `activity_logs` is append-only by convention (no update/delete code path) |
| Triggers and checks in docs | Docs do not mention `check_comment_parent`, `chk_comments_not_own_parent`, `chk_comments_moderation`, `chk_article_versions_*`, `chk_article_views_one_identity`, `chk_notifications_title`, `chk_ai_suggestions_alternatives` | All exist in the migrations |
| `refresh_token_hash` | (docs: "cleared on logout") | It is an HMAC-SHA-256 of the token, not bcrypt; one active session per user |
| Entity `@Index` decorators | Only some entities declare their indexes (`ActivityLog`, `ArticleReview`, `ArticleView`) | Irrelevant at runtime because `synchronize` is off; the migrations create all indexes |
| `ArticleReview` `@Index('idx_reviews_article', ['articleId','createdAt'])` | Ascending in the decorator | `created_at DESC` in the migration (equivalent for backward scans) |
| `article_likes` entity | No `@ManyToOne` relations declared | FKs exist in the database (CASCADE) |

# 10. Seed data, backup and restore

## 10.1 Seed data (`npm run seed`)

`backend/src/database/seeds/run-seed.ts` fills a migrated database with demo content. It
reads `DATABASE_URL` (or `DATABASE_URL_TEST` with `DB_TARGET=test`) and `SEED_PASSWORD`,
refuses a password that fails the app's password policy, hashes it once with bcrypt, and
then runs **everything in one transaction**:

| Step | Source file | What is created |
|------|-------------|-----------------|
| `seedUsers` | `seed-users.ts` | 9 users: 1 admin, 2 editors, 3 writers, 3 readers (all with `SEED_PASSWORD`) |
| `seedCategories` | `seed-content.ts` | 5 categories, each with an `ai_label` matching the classifier |
| `seedArticles` | `seed-content.ts` | 30 published articles (≥ 200 words each, with tags, versions, slugs) and 4 drafts, two of them with a second version |
| `seedWorkflow` | `seed-content.ts` | 6 articles spread over `UNDER_REVIEW`, `CHANGES_REQUESTED`, `APPROVED`, `REJECTED`, with their review rows |
| `seedEngagement` | `seed-engagement.ts` | Comments and replies, likes, notifications; counters recomputed from the rows |
| `seedAiSuggestions` | `seed-ai.ts` | AI suggestions, some accepted and some not |
| `seedViews` | `seed-views.ts` | Article views spread over the last 90 days; `view_count` synced |
| `seedWorkflowActivity` | `run-seed.ts` | Activity-log entries for the seeded workflow history |

The seed is **idempotent**: `seedUuid(key)` derives a stable UUID from a SHA-1 of
`sonder-seed:<key>`, so re-running updates the same rows instead of duplicating them.
Because it runs in one transaction, a failure leaves the database untouched. It prints the
counts and the seeded e-mail addresses, never the password.

## 10.2 Backup (`scripts/backup-db.ps1`)

1. Reads host, port, user, database and password from `DATABASE_URL` in `backend/.env`
   via `_db-common.ps1` (the URL is never printed).
2. Finds `pg_dump` in the PostgreSQL install folder and runs it with the password only in
   the child process's `PGPASSWORD`:

```text
pg_dump -h <host> -p <port> -U <user> -d <db> --format=custom --no-owner --no-privileges
        --file backups/sonder-<db>-<yyyyMMdd-HHmmss>.dump
```

3. `-Keep N` deletes all but the newest N dumps. `backups/` is git-ignored.

The custom format is compressed and lets `pg_restore` restore selectively. A nightly
backup can be scheduled with Windows Task Scheduler:

```text
schtasks /Create /SC DAILY /ST 02:00 /TN "Sonder DB backup" /TR "powershell
  -ExecutionPolicy Bypass -File \"<Project>\scripts\backup-db.ps1\" -Keep 14"
```

## 10.3 Restore (`scripts/restore-db.ps1`)

| Mode | Command | Effect |
|------|---------|--------|
| Check a dump | `restore-db.ps1 -ListOnly` | `pg_restore --list` on the newest dump: counts entries and table-data items, touches no database |
| Restore drill | `restore-db.ps1 -TargetDb sonder_restore_check -CreateDb` | Creates an empty database and restores into it |
| Real restore | `restore-db.ps1 -File backups/<file>.dump -Force` | `pg_restore --clean --if-exists` over the configured database (stop the API first) |

Safety rules built into the script: restoring over the `DATABASE_URL` database requires
`-Force`; the target name must match `^[A-Za-z_][A-Za-z0-9_]*$`; `--exit-on-error` stops at
the first failure; `--no-owner --no-privileges` makes the dump portable between roles.
Because the dump includes `typeorm_migrations`, a restored database knows which
migrations it already has; run `npm run migration:run` afterwards to bring an older backup
up to date.

# 11. Common queries cheat-sheet

All examples use positional parameters (`$1`), as the application does. They are
read-only unless marked.

## 11.1 Public feed (latest, by category, by tag)

```sql
-- Latest published (uses idx_articles_status_published)
SELECT a.id, a.title, a.slug, a.excerpt, a.cover_image_url, a.reading_minutes,
       a.published_at, a.view_count, a.like_count, a.comment_count,
       u.name AS author, c.name AS category
  FROM articles a
  JOIN users u ON u.id = a.author_id
  JOIN categories c ON c.id = a.category_id
 WHERE a.status = 'PUBLISHED' AND a.deleted_at IS NULL
 ORDER BY a.published_at DESC, a.id DESC
 LIMIT 12 OFFSET 0;

-- One category tab (uses idx_articles_category_published)
SELECT a.id, a.title FROM articles a
 WHERE a.category_id = $1 AND a.status = 'PUBLISHED' AND a.deleted_at IS NULL
 ORDER BY a.published_at DESC LIMIT 12;

-- Tag filter (uses idx_article_tags_tag_article)
SELECT a.id, a.title FROM articles a
 WHERE a.status = 'PUBLISHED' AND a.deleted_at IS NULL
   AND EXISTS (SELECT 1 FROM article_tags at JOIN tags t ON t.id = at.tag_id
                WHERE at.article_id = a.id AND t.slug = $1)
 ORDER BY a.published_at DESC LIMIT 12;

-- Popular
SELECT a.id, a.title, (a.view_count + 3 * a.like_count + 2 * a.comment_count) AS score
  FROM articles a
 WHERE a.status = 'PUBLISHED' AND a.deleted_at IS NULL
 ORDER BY score DESC, a.published_at DESC, a.id DESC LIMIT 12;
```

## 11.2 Search with snippet

```sql
SELECT a.title, a.slug,
       ts_rank_cd(a.search_vector, websearch_to_tsquery('english', $1)) AS rank,
       ts_headline('english', a.body_text, websearch_to_tsquery('english', $1),
                   'StartSel=«, StopSel=», MaxWords=35, MinWords=15') AS snippet
  FROM articles a
 WHERE a.status = 'PUBLISHED' AND a.deleted_at IS NULL
   AND a.search_vector @@ websearch_to_tsquery('english', $1)
 ORDER BY rank DESC, a.published_at DESC LIMIT 10;
```

## 11.3 Writer dashboard

```sql
-- My articles by status
SELECT status, count(*) FROM articles
 WHERE author_id = $1 AND deleted_at IS NULL GROUP BY status;

-- My articles, most recently edited (idx_articles_author)
SELECT id, title, status, current_version, updated_at FROM articles
 WHERE author_id = $1 AND deleted_at IS NULL
 ORDER BY updated_at DESC LIMIT 20;

-- Views of my articles per day, last 30 days
SELECT date_trunc('day', v.viewed_at)::date AS day, count(*) AS views
  FROM article_views v JOIN articles a ON a.id = v.article_id
 WHERE a.author_id = $1 AND v.viewed_at > now() - interval '30 days'
 GROUP BY 1 ORDER BY 1;
```

## 11.4 Editor dashboard

```sql
-- Review queue, oldest submission first
SELECT a.id, a.title, u.name AS author, a.submitted_at
  FROM articles a JOIN users u ON u.id = a.author_id
 WHERE a.status = 'UNDER_REVIEW' AND a.deleted_at IS NULL
 ORDER BY a.submitted_at ASC;

-- Who started reviewing an article (idx_activity_entity_action)
SELECT l.actor_id, l.created_at FROM activity_logs l
 WHERE l.entity_id = $1 AND l.action = 'REVIEW_STARTED'
 ORDER BY l.created_at DESC LIMIT 1;

-- Decisions in the last 30 days
SELECT decision, count(*) FROM article_reviews
 WHERE created_at > now() - interval '30 days' GROUP BY decision;
```

## 11.5 Admin dashboard

```sql
-- Users per role and active state
SELECT role, is_active, count(*) FROM users GROUP BY role, is_active ORDER BY role;

-- Platform views per week (idx_views_viewed_at)
SELECT date_trunc('week', viewed_at)::date AS week, count(*) AS views
  FROM article_views
 WHERE viewed_at > now() - interval '12 weeks'
 GROUP BY 1 ORDER BY 1;

-- AI category acceptance rate
SELECT round(100.0 * count(*) FILTER (WHERE accepted_category)
             / nullif(count(*) FILTER (WHERE accepted_category IS NOT NULL), 0), 1) AS pct
  FROM ai_suggestions;
```

## 11.6 Activity log

```sql
-- Newest entries with optional filters (idx_activity_created / _action / _actor)
SELECT l.id, l.created_at, u.name AS actor, l.action, l.entity_type, l.entity_id, l.metadata
  FROM activity_logs l LEFT JOIN users u ON u.id = l.actor_id
 WHERE ($1::varchar IS NULL OR l.action = $1)
   AND ($2::uuid IS NULL OR l.actor_id = $2)
 ORDER BY l.created_at DESC, l.id DESC
 LIMIT 50;

-- Full audit trail of one article (idx_activity_entity)
SELECT created_at, action, metadata FROM activity_logs
 WHERE entity_type = 'ARTICLE' AND entity_id = $1 ORDER BY created_at;

-- Distinct actions for the filter dropdown
SELECT DISTINCT action FROM activity_logs ORDER BY action;

-- Time from submission to decision, per article (reads metadata JSON)
SELECT entity_id,
       max(created_at) FILTER (WHERE action IN ('ARTICLE_APPROVED','ARTICLE_REJECTED',
                                                'ARTICLE_CHANGES_REQUESTED'))
     - min(created_at) FILTER (WHERE action = 'ARTICLE_SUBMITTED') AS time_in_review
  FROM activity_logs WHERE entity_type = 'ARTICLE'
 GROUP BY entity_id;
```

## 11.7 Schema inspection (psql)

```sql
\dt                                   -- list tables
\d+ articles                          -- columns, indexes, constraints, triggers
SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1;
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
 WHERE conrelid = 'articles'::regclass;
SELECT tgname, tgrelid::regclass FROM pg_trigger WHERE NOT tgisinternal;
SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY relname;
```
