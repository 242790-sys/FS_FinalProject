---
title: "Sonder — Complete Code Walkthrough"
subtitle: "How every file, module and database table fits together"
---

<style>
td code { overflow-wrap: anywhere; }
table { font-size: 8.5pt; } td { padding: 3px 5px; } td code { font-size: 8pt; }
</style>

# 1. The Big Picture

Sonder is an editorial publishing platform. Writers draft articles, editors review and publish
them, readers read, like and comment, and administrators manage users, taxonomy and the audit
log. A small machine-learning service suggests a category and tags for drafts and finds related
stories. This guide walks through **every tracked source file** and shows how the pieces are
wired together, from a click in the browser down to the rows written in PostgreSQL.

![Architecture](../report/diagrams/01-system-architecture.png)

## 1.1 Three processes, one database

| Process | Technology | Default port | Entry point | Talks to |
|----------|----------------------|-----------|-----------------------------|----------------------------|
| Web client (SPA) | React 19 + TypeScript, built by Vite | 5173 (dev server) | `frontend/src/main.tsx` | API over HTTP/JSON (`/api/v1`) |
| API | NestJS 11 + TypeORM 0.3 on Express | 3000 | `backend/src/main.ts` | PostgreSQL (TCP 5432), AI service (HTTP 8000) |
| AI service | Python FastAPI + scikit-learn | 8000 (uvicorn) | `ai-service/app/main.py` | nothing (stateless + in-memory index) |
| Database | PostgreSQL 16 | 5432 | migrations in `backend/src/database/migrations` | — |

Only the API ever touches the database. The browser never calls the AI service directly: every
AI feature goes *browser → API → AI service*, which lets the API enforce roles, store
suggestions in `ai_suggestions`, and fall back gracefully when the AI service is down.

## 1.2 Repository tree

```text
Project/
├── .github/workflows/ci.yml        CI: lint, build, unit + e2e tests for all three apps
├── docker-compose.yml              optional PostgreSQL 16 container
├── docs/                           product, architecture, database, API, workflow, AI, UI, security docs
│   └── postman/                    Postman collection + environment for the API
├── backend/                        NestJS API
│   ├── src/
│   │   ├── main.ts                 bootstrap (listen + AI reindex)
│   │   ├── app.setup.ts            HTTP middleware shared with e2e tests
│   │   ├── app.module.ts           root module: config, TypeORM, throttler, 17 feature modules, global guards
│   │   ├── config/                 typed configuration + Joi env validation + duration parser
│   │   ├── common/                 guards, decorators, pipes, filter, enums, utils shared by modules
│   │   ├── database/               DataSource, 10 migrations, seed scripts
│   │   └── modules/<feature>/      one folder per feature (controller, service, entity, dto)
│   ├── test/                       e2e specs (supertest against a real Postgres test DB)
│   └── scripts/load-test.mjs       simple load test
├── ai-service/
│   ├── app/                        FastAPI app (main, model, tags, similarity, text)
│   ├── training/                   corpus loading, training, evaluation, data download
│   ├── data/sample/<category>/     80 small labelled sample texts (5 categories × 16)
│   ├── models/metadata.json        trained-model metadata (the .joblib files are built)
│   ├── reports/                    evaluation.md + metrics.csv
│   └── tests/                      pytest suite
└── frontend/
    ├── index.html                  the single HTML page; <div id="root">
    ├── vite.config.ts              dev server, /api proxy, vitest config
    └── src/
        ├── main.tsx, App.tsx       mount + provider tree + data router
        ├── routes/                 AppRoutes, ProtectedRoute, navigation, landing
        ├── api/                    axios client + one module per backend resource
        ├── context/                Auth, Notification, Theme providers
        ├── hooks/, lib/            reusable hooks and pure helpers
        ├── components/             layout, ui, articles, editor, comments, reviews, ai, charts…
        ├── pages/                  public, writer, editor, admin, account screens
        ├── styles/                 tokens.css, global.css, table.css
        └── types/index.ts          TypeScript mirrors of the API DTOs
```

## 1.3 Entry points

**Frontend.** `frontend/index.html` loads `/src/main.tsx`. `main.tsx:4` imports
`styles/global.css` *first* (so component CSS imported later can override it), then
`createRoot(#root).render(<StrictMode><App/></StrictMode>)` (`main.tsx:10`). `App.tsx` creates a
React Router *data router* with a single splat route (`createBrowserRouter([{ path: '*', element: <Root/> }])`,
`App.tsx:27`) so that screens can use `useBlocker` (the editor's "leave without saving?" guard),
and `Root` nests the providers in this exact order:

```tsx
// frontend/src/App.tsx:8-19
<ThemeProvider>
  <ToastProvider>
    <AuthProvider>
      <NotificationProvider>
        <AppRoutes />
      </NotificationProvider>
    </AuthProvider>
  </ToastProvider>
</ThemeProvider>
```

The order matters: `NotificationProvider` needs the logged-in user from `AuthProvider`;
`AuthProvider` may show toasts; everything reads the theme.

**Backend.** `backend/src/main.ts` calls `NestFactory.create(AppModule)`, applies
`configureApp(app)` from `app.setup.ts`, installs an `unhandledRejection` logger, reads `port`
from the typed `ConfigService`, calls `app.listen(port)`, and finally calls
`AiIndexerService.scheduleStartupReindex()` (`main.ts:28`) — a non-blocking push of every
published article into the AI service's related-articles index.

**AI service.** `uvicorn app.main:app --port 8000` imports `ai-service/app/main.py`, whose
FastAPI `lifespan` loads the trained classifier from `MODEL_DIR` (default `models/`).

## 1.4 Environment variables (names only) and where they are read

Every backend variable is validated at boot by Joi (`backend/src/config/env.validation.ts`) and
then mapped to a typed object by `backend/src/config/configuration.ts`. Services never read
`process.env` directly (the only exceptions are the lazily-read throttle limits in
`common/throttle.ts`, the CLI DataSource and the seeds).

| Variable | Read in | Typed key / effect |
|------------------------------------|-----------------------------|------------------------------------|
| `NODE_ENV` | configuration.ts:55 | `nodeEnv`; `production` makes the refresh cookie `Secure`; `test` disables request logging and startup reindex |
| `PORT` | configuration.ts:56 | `port` (default 3000) |
| `DATABASE_URL` | configuration.ts:57, data-source.ts | TypeORM connection URL (required) |
| `DATABASE_URL_TEST` | data-source.ts (`DB_TARGET=test`), test/utils/test-app.ts | e2e database |
| `JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL` | configuration.ts:59-62 | HS256 access-token key, lifetime (default 15m) |
| `JWT_REFRESH_SECRET`, `JWT_REFRESH_TTL` | configuration.ts:63-64 | HMAC key for refresh-token hashes and IP hashes; refresh lifetime (default 7d) |
| `CORS_ORIGIN` | configuration.ts:67 | comma list → `corsOrigins` used by `enableCors` |
| `TRUST_PROXY` | configuration.ts:66 | Express `trust proxy` so `req.ip` is the client's |
| `UPLOAD_DIR`, `UPLOAD_MAX_BYTES` | configuration.ts:75-78 | where cover images are stored, max size (5 MiB) |
| `AI_SERVICE_URL`, `AI_TIMEOUT_MS`, `AI_SERVICE_TOKEN` | configuration.ts:79-82 | AiClient base URL, per-call timeout (3 s), shared secret header |
| `AI_LOW_CONFIDENCE` | configuration.ts:83 | threshold below which a suggestion is flagged `lowConfidence` (0.65) |
| `AI_REINDEX_ON_START` | configuration.ts:86 | full reindex after boot (default on except in tests) |
| `THROTTLE_GLOBAL_LIMIT` | configuration.ts:71 | requests/minute/IP for every route (100) |
| `THROTTLE_LOGIN_LIMIT`, `THROTTLE_REGISTER_LIMIT`, `THROTTLE_COMMENT_LIMIT`, `THROTTLE_VIEW_LIMIT` | common/throttle.ts | per-route limits (10, 5, 10, 30 per minute) |
| `ANALYTICS_CACHE_TTL_MS` | configuration.ts:73 | TTL of the dashboard aggregate cache (60 s) |
| `SEED_PASSWORD` | seeds/seed-users.ts | password given to every seeded account |
| `VITE_API_URL` | frontend/src/api/client.ts | axios `baseURL` (default `/api/v1`) |
| `AI_SERVICE_TOKEN` (AI side), `MODEL_DIR` | ai-service/app/main.py | expected `X-Internal-Token`; folder with model artefacts |

## 1.5 Ports and the Vite proxy

In development the browser only ever talks to `http://localhost:5173`. `vite.config.ts:8-15`
proxies every path beginning with `/api` to `http://localhost:3000` with `changeOrigin: true`.
Because the SPA and the API therefore share an origin, the `refresh_token` cookie
(`SameSite=Strict`, `Path=/api/v1/auth`) is a first-party cookie and is sent automatically on
`POST /api/v1/auth/refresh`. `CORS_ORIGIN` is still set to `http://localhost:5173` for setups
where the SPA calls the API on another origin. The same `vite.config.ts` also configures Vitest
(`environment: 'jsdom'`, `setupFiles: ./src/test/setup.ts`, `css: false`).

The API serves everything under the global prefix `api/v1` (`app.setup.ts:8`), so a controller
declared as `@Controller('articles')` with `@Get(':id')` answers `GET /api/v1/articles/:id`.

# 2. Backend in Depth (NestJS)

## 2.1 What happens to every request, in order

A NestJS application is a tree of *modules*. Each module declares *controllers* (HTTP routes)
and *providers* (injectable services). When a request reaches the API, it passes through the
following layers, in exactly this order:

| # | Layer | Where it is registered | What it does |
|---|----------------------|------------------------------------|-----------------------------------------|
| 1 | Express `trust proxy` | `app.setup.ts:15-20` | if `TRUST_PROXY` is set, `req.ip` becomes the real client IP |
| 2 | Global prefix | `app.setup.ts:21` | everything lives under `/api/v1` |
| 3 | `requestContext` middleware | `app.setup.ts:22`, `common/middleware/request-context.ts` | assigns/echoes `X-Request-Id`, logs method, path, status and duration (never bodies, tokens or cookies) |
| 4 | `helmet()` | `app.setup.ts:23` | secure HTTP headers (CSP, `X-Content-Type-Options`, …) |
| 5 | `cookieParser()` | `app.setup.ts:24` | fills `req.cookies` (needed for `refresh_token` and `sid_v`) |
| 6 | CORS | `app.setup.ts:25-28` | `origin: CORS_ORIGIN`, `credentials: true` |
| 7 | `ThrottlerGuard` (global, 1st) | `app.module.ts:84` | 100 requests/min/IP by default; route overrides via `@Throttle()` |
| 8 | `JwtAuthGuard` (global, 2nd) | `app.module.ts:85`, `common/guards/jwt-auth.guard.ts` | requires a valid Bearer token unless the route is `@Public()`; `@OptionalAuth()` attaches the user if a token is valid |
| 9 | `RolesGuard` (global, 3rd) | `app.module.ts:86`, `common/guards/roles.guard.ts` | compares `req.user.role` with the route's `@Roles(...)` |
| 10 | Route guards / interceptors | per route | `CommentThrottleGuard`, `ImageUploadInterceptor` |
| 11 | `ValidationPipe` (global) | `app.module.ts:87`, `common/pipes/validation.ts` | whitelist + forbid unknown fields + transform + class-validator; errors become `400 VALIDATION_ERROR` with `details[]` |
| 12 | Param pipes | per param | `uuidParam('Article')` turns a malformed id into `404 NOT_FOUND` |
| 13 | Controller → service | module code | business logic, TypeORM queries, transactions |
| 14 | `ClassSerializerInterceptor` (global) | `app.module.ts:89` | applies `@Exclude()` (e.g. `User.passwordHash`, `refreshTokenHash`) when entities are returned |
| 15 | `AllExceptionsFilter` (global) | `app.module.ts:88`, `common/filters/all-exceptions.filter.ts` | every thrown error becomes one JSON shape: `{ statusCode, error, message, details?, path, timestamp }` |

`configureApp()` is a separate function precisely so that `main.ts` **and** the e2e harness
(`test/utils/test-app.ts`) apply the identical HTTP setup. Guards, pipes, filters and
interceptors are registered as `APP_*` providers inside `AppModule` (not with
`app.useGlobalGuards`) so that they participate in dependency injection — e.g. `JwtAuthGuard`
receives a `Reflector`, and `AllExceptionsFilter` can be unit-tested.

## 2.2 `main.ts`, step by step

```ts
// backend/src/main.ts:10-29
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);
  const logger = new Logger('Bootstrap');
  process.on('unhandledRejection', (reason) => { logger.error('Unhandled promise rejection', ...); });
  const port = app.get<ConfigService<AppConfig, true>>(ConfigService).get('port', { infer: true });
  await app.listen(port);
  logger.log(`Sonder API listening on http://localhost:${port}/${API_PREFIX}`);
  app.get(AiIndexerService).scheduleStartupReindex();
}
```

1. `NestFactory.create(AppModule)` builds the whole dependency graph. While doing so,
   `ConfigModule.forRoot` validates `process.env` with Joi — a missing `DATABASE_URL` or a
   `JWT_ACCESS_SECRET` shorter than 32 characters stops the process before it listens.
2. `TypeOrmModule.forRootAsync` opens the PostgreSQL pool (`retryAttempts: 3`).
3. `configureApp` installs the middleware listed above.
4. The process logs (rather than crashes on) unhandled promise rejections.
5. After `listen`, `AiIndexerService.scheduleStartupReindex()` pushes every published article
   to the AI service in the background, retrying at 0 s, 5 s, 15 s and 45 s
   (`ai-indexer.service.ts`, `STARTUP_DELAYS_MS`). The timer is `unref()`-ed so it never keeps
   the process alive, and `onApplicationShutdown` cancels it.

## 2.3 `app.module.ts`: modules and global providers

`AppModule` (`app.module.ts:31-92`) imports:

* `ConfigModule.forRoot({ isGlobal: true, cache: true, load: [configuration], validationSchema: envValidationSchema, validationOptions: { allowUnknown: true, abortEarly: false } })` —
  global, so any provider can inject `ConfigService<AppConfig, true>` and call
  `config.get('auth', { infer: true })` with full typing.
* `TypeOrmModule.forRootAsync` — `type: 'postgres'`, `url` from config, `autoLoadEntities: true`
  (every entity registered with `TypeOrmModule.forFeature` in a feature module is picked up),
  **`synchronize: false`** and `migrationsRun: false` (the schema is owned by migrations — AGENTS
  rule 5), `logging: ['error']`.
* `ThrottlerModule.forRootAsync` — one throttler named `default` with `ttl: 60 000 ms` and
  `limit: THROTTLE_GLOBAL_LIMIT`.
* 17 feature modules: `ActivityLogsModule, UsersModule, AuthModule, HealthModule,
  CategoriesModule, TagsModule, UploadsModule, ArticlesModule, WorkflowModule, ReviewsModule,
  SearchModule, ArticleVersionsModule, NotificationsModule, CommentsModule, LikesModule,
  AiModule, AnalyticsModule`.

and registers six global providers (comment in the code: *"Order matters: rate limit, then
authenticate, then authorise"*): `APP_GUARD ThrottlerGuard`, `APP_GUARD JwtAuthGuard`,
`APP_GUARD RolesGuard`, `APP_PIPE createValidationPipe`, `APP_FILTER AllExceptionsFilter`,
`APP_INTERCEPTOR ClassSerializerInterceptor`.

## 2.4 Configuration (`src/config/`)

| File | Purpose | Used by |
|------------|--------------------------------------------|--------------------------------------------|
| `env.validation.ts` | Joi schema for every env var (types, defaults, `min(32)` for JWT secrets, `uri({scheme:['postgres','postgresql']})` for DB URLs) | `AppModule` (`ConfigModule.forRoot`) |
| `configuration.ts` | factory returning the typed `AppConfig` object; parses `TRUST_PROXY`, splits `CORS_ORIGIN`, converts durations; exports `DEFAULT_LOW_CONFIDENCE = 0.65` | `AppModule`, every service that injects `ConfigService<AppConfig, true>` |
| `duration.ts` | `parseDurationMs("15m" / "7d" / "3600s" / "3600")` and `DURATION_PATTERN` | `configuration.ts`, `env.validation.ts` |

Services read configuration only through `ConfigService`, which gives one place to see every
setting and makes tests able to override values by setting `process.env` before the module is
compiled (exactly what `test/utils/test-app.ts` does).

## 2.5 TypeORM data source and migrations (`src/database/`)

| File | Purpose |
|--------------------------|--------------------------------------------------------------------------|
| `load-env.ts` | `loadEnv()` loads `backend/.env` with dotenv for code that runs outside Nest (CLI, seeds, e2e); `requireEnv(key)` throws a clear error if a variable is missing |
| `data-source-options.ts` | `buildDataSourceOptions(url)`: `entities: **/*.entity.{ts,js}`, `migrations: migrations/*.{ts,js}`, `migrationsTableName: 'typeorm_migrations'`, `synchronize: false` |
| `data-source.ts` | the `DataSource` used by the TypeORM CLI (`npm run migration:run`); `DB_TARGET=test` switches it to `DATABASE_URL_TEST` |

At runtime the Nest app does **not** use `data-source.ts`: it builds its own connection through
`TypeOrmModule.forRootAsync` with `autoLoadEntities`. The CLI, the seeds and the e2e harness use
`buildDataSourceOptions`, so all three see the same entities and migrations.

The ten migrations, in timestamp order:

| Migration | Creates |
|--------------------------------------|--------------------------------------------------------------|
| `1797120000000-InitUsersAndActivityLogs` | extension `citext`; enum `user_role`; tables `users`, `activity_logs`; indexes `idx_activity_created`, `idx_activity_actor` |
| `1797206400000-CategoriesTagsArticles` | enum `article_status`; tables `categories`, `tags`, `articles`, `article_tags`; CHECKs on counters (`>= 0`); the **generated column** `search_vector` (weighted A title / B excerpt / C body) with GIN index `idx_articles_search`; `idx_articles_status_published`, `idx_articles_author`, `idx_articles_category`, `idx_tags_slug_prefix`, `idx_article_tags_tag` |
| `1797292800000-ArticleReviews` | enum `review_decision`; table `article_reviews`; `idx_reviews_article`, `idx_activity_entity_action` |
| `1797379200000-ArticleVersions` | table `article_versions`; trigger function `forbid_append_only_change()` and triggers `trg_article_versions_append_only`, `trg_article_reviews_append_only` |
| `1797465600000-CommentsNotificationsLikes` | enums `comment_type`, `comment_state`; tables `comments`, `notifications`, `article_likes`; trigger `trg_comments_parent` (`check_comment_parent()`); indexes for comments, unread notifications, likes |
| `1797552000000-AiSuggestions` | table `ai_suggestions` with CHECKs; `idx_ai_suggestions_article` |
| `1797638400000-SearchIndexes` | composite indexes for author/category feeds and tag lookups |
| `1797724800000-ArticleViews` | table `article_views` (CHECK: `viewer_id` and `visitor_key` not both set); `idx_views_article_time`, `idx_views_viewed_at` |
| `1797724900000-FixAppendOnlyTrigger` | `CREATE OR REPLACE` of `forbid_append_only_change()` (cleaner handling of the category `SET NULL` cascade) |
| `1797811200000-ActivityLogIndexes` | `idx_activity_action`, `idx_activity_entity` |

The append-only trigger is the database-level enforcement of AGENTS rule 4: any `UPDATE` or
`DELETE` on `article_versions` / `article_reviews` raises `restrict_violation`, except the two
cascades the schema itself performs:

```sql
-- backend/src/database/migrations/1797379200000-ArticleVersions.ts:58-72 (abridged)
CREATE FUNCTION "forbid_append_only_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM "articles" WHERE "id" = OLD."article_id") THEN
    RETURN OLD; -- ON DELETE CASCADE from a hard-deleted article
  END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'article_versions'
     AND OLD."category_id" IS NOT NULL AND NEW."category_id" IS NULL ... THEN
    RETURN NEW; -- ON DELETE SET NULL from a deleted category
  END IF;
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END $$;
```

## 2.6 Seeds (`src/database/seeds/`)

`npm run seed` runs `run-seed.ts:main()` (`run-seed.ts:798`). It loads the env, checks that
`SEED_PASSWORD` itself satisfies the password policy, hashes it once with bcrypt, and then runs
**one transaction** that calls, in order: `seedUsers` (accounts for every role, data in
`seed-users.ts`), `seedCategories`, `seedArticles` (published articles and drafts from
`seed-content.ts`, each with versions via `seedVersions`), `seedWorkflow` (articles parked in
UNDER_REVIEW / CHANGES_REQUESTED / APPROVED / REJECTED with real `article_reviews`),
`seedEngagement` (likes and comments from `seed-engagement.ts`), `seedAiSuggestions`
(`seed-ai.ts`), `seedViews` (`seed-views.ts`, backdated `article_views` for the charts) and
`seedWorkflowActivity` (matching `activity_logs`). Because the inserts are upserts by slug /
email, the seed is idempotent. `seed-content.spec.ts` and `seed-views.spec.ts` unit-test the
seed data itself (e.g. every seeded body passes the 200-word submit rule).

## 2.7 `common/` — the shared toolkit

| File | Exports | Used by |
|----------------------|---------------------------------------|---------------------------------------|
| `decorators/public.decorator.ts` | `IS_PUBLIC_KEY`, `@Public()` | `JwtAuthGuard`; public routes in auth, articles, categories, tags, search, users, uploads, health, ai (related), comments (list) |
| `decorators/optional-auth.decorator.ts` | `OPTIONAL_AUTH_KEY`, `@OptionalAuth()` (= public + "read the user if a valid token is present") | `JwtAuthGuard`; `GET /articles/slug/:slug` (for `likedByMe`), `POST /articles/:id/view` |
| `decorators/roles.decorator.ts` | `ROLES_KEY`, `@Roles(...roles)` | `RolesGuard`; nearly every staff controller |
| `decorators/current-user.decorator.ts` | `@CurrentUser()` → `req.user` (`{ id, role }`) | every controller that needs the caller |
| `guards/jwt-auth.guard.ts` | `JwtAuthGuard extends AuthGuard('jwt')` | global (AppModule) |
| `guards/roles.guard.ts` | `RolesGuard` | global (AppModule); unit-tested in `roles.guard.spec.ts` |
| `pipes/validation.ts` | `createValidationPipe()`, `flattenValidationErrors()` | global (AppModule) |
| `pipes/uuid-param.pipe.ts` | `uuidParam(resource)` | every `:id` param |
| `filters/all-exceptions.filter.ts` | `AllExceptionsFilter`, `ErrorResponseBody` | global; spec in `all-exceptions.filter.spec.ts` |
| `exceptions/app.exception.ts` | `AppException(status, code, message, details?)`, `ValidationFailedException` | every service |
| `interfaces/auth-user.interface.ts` | `AuthUser { id, role }`, `JwtPayload { sub, role }` | guards, strategy, services |
| `middleware/request-context.ts` | `requestContext({ log })` | `app.setup.ts` |
| `dto/pagination-query.dto.ts` | `PaginationQueryDto` (`page` ≥ 1, `limit` 1–50, default 10, getter `skip`) | extended by most list query DTOs |
| `dto/paginated-response.dto.ts` | `PaginatedResponse<T>`, `paginate(data,total,page,limit)` | every list endpoint → `{ data, meta: { page, limit, total, totalPages } }` |
| `enums/*.ts` | `Role`, `ArticleStatus`, `ReviewDecision`, `CommentType`, `CommentState` — each mirrors a Postgres enum | entities, DTOs, rules |
| `security/password.ts` | `BCRYPT_ROUNDS = 12`, `hashPassword`, `verifyPassword`, `TIMING_DUMMY_HASH` | `AuthService`, `UsersService`, seeds |
| `validation/password-policy.ts` | `checkPasswordPolicy`, `@IsStrongPassword()` (≥ 8 chars, ≤ 72 bytes, a letter and a digit) | `RegisterDto`, `ChangePasswordDto`, seeds |
| `throttle.ts` | `LOGIN_THROTTLE` (10/min), `REGISTER_THROTTLE` (5/min), `commentLimit()` (10/min/user), `VIEW_THROTTLE` (30/min/IP) | `AuthController`, `CommentThrottleGuard`, `ViewsController` |
| `utils/html.ts` | `sanitizeArticleHtml`, `htmlToText`, `countWords`, `readingMinutes` (225 wpm), `deriveExcerpt`, `isOwnUploadUrl`, `UPLOAD_PUBLIC_PREFIX`, `UPLOAD_FILE_PATTERN` | `article-content.ts`, `transitions.ts`, `UploadsService` |
| `utils/slugify.ts` | `slugify(input, maxLength)` | categories, tags, workflow slug |

### JwtAuthGuard

```ts
// backend/src/common/guards/jwt-auth.guard.ts:17-33
override canActivate(context: ExecutionContext) {
  const targets = [context.getHandler(), context.getClass()];
  const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets);
  if (!isPublic) return super.canActivate(context);          // passport-jwt runs JwtStrategy
  const optional = this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH_KEY, targets);
  const auth = context.switchToHttp().getRequest<Request>().headers.authorization;
  if (!optional || !auth?.startsWith('Bearer ')) return true; // plain public route
  return this.tryAuthenticate(context);                       // public, but attach user if valid
}
```

`handleRequest` (`jwt-auth.guard.ts:48-69`) translates passport's failure into the API's own
error codes: an expired token becomes `401 TOKEN_EXPIRED`, anything else `401 UNAUTHORIZED`. The
frontend's axios interceptor reacts to that 401 by calling `/auth/refresh` (§5.3).

### RolesGuard

```ts
// backend/src/common/guards/roles.guard.ts:19-44
canActivate(context: ExecutionContext): boolean {
  const required = this.reflector.getAllAndOverride<Role[] | undefined>(
    ROLES_KEY, [context.getHandler(), context.getClass()]);
  if (!required || required.length === 0) return true;
  const user = context.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
  if (!user) throw new AppException(401, 'UNAUTHORIZED', 'Please log in to continue.');
  if (!required.includes(user.role)) throw new AppException(403, 'FORBIDDEN',
      "Your role doesn't have access to this. Ask an administrator if you need it.");
  return true;
}
```

`getAllAndOverride` means a method-level `@Roles` replaces a controller-level one. `RolesGuard`
is only the *coarse* check; ownership ("only the author may edit") and status rules are checked
inside services, because they need the database row.

### AllExceptionsFilter

`toBody()` (`all-exceptions.filter.ts:114-227`) handles, in order: `ThrottlerException` → 429
`TOO_MANY_REQUESTS`; any `HttpException` (including our `AppException`) → its status, using
`response.error` as the code if it looks like `SCREAMING_SNAKE`, hiding 5xx messages unless an
`AppException` wrote them on purpose (e.g. `503 AI_UNAVAILABLE`), replacing Nest's
`"Cannot GET /x"` and body-parser's JSON errors with friendly text (`MALFORMED_JSON`); a
`QueryFailedError` with Postgres code `23505` (unique violation) → `409 CONFLICT`; Express
errors with a 4xx `status`; and finally everything else → generic `500 INTERNAL_ERROR`, logged
with the request id and stack but **never** returned to the client.

### ValidationPipe

```ts
// backend/src/common/pipes/validation.ts:31-40
return new ValidationPipe({
  whitelist: true, forbidNonWhitelisted: true, transform: true, stopAtFirstError: true,
  exceptionFactory: (errors) => new ValidationFailedException(flattenValidationErrors(errors)),
});
```

`forbidNonWhitelisted` is what makes AGENTS rule 1 enforceable at the edge: no DTO declares a
`status` property, so a client that sends `{"status":"PUBLISHED"}` to `PATCH /articles/:id` gets
`400 VALIDATION_ERROR` with `details: [{ field: 'status', message: '"status" is not an accepted field.' }]`.
`transform: true` converts query strings to numbers/booleans/arrays via the `@Transform` /
`@Type` decorators in each DTO.

### HTML sanitising

`sanitizeArticleHtml` (`common/utils/html.ts:57`) runs `sanitize-html` with an allow-list:
`h2 h3 h4 p br hr ul ol li blockquote pre code a img strong em b i`; `a` keeps only
`href rel title` and always gets `rel="noopener noreferrer nofollow"`; `img` keeps `src alt title`
and is **removed entirely** unless `src` is one of our own uploads
(`/api/v1/uploads/<uuid>.(jpg|png|webp)`, checked by `isOwnUploadUrl`). `htmlToText` turns the
sanitised HTML into the plain text stored in `articles.body_text` (search, AI, word count).

## 2.8 Module `auth`

**Files.** `auth.module.ts` (imports `TypeOrmModule.forFeature([User])`, `PassportModule`,
`JwtModule.registerAsync` with HS256 + `expiresIn: accessTtlSeconds`, `UsersModule`,
`ActivityLogsModule`; provides `AuthService`, `JwtStrategy`), `auth.controller.ts`,
`auth.service.ts`, `refresh-token.ts`, `strategies/jwt.strategy.ts`, `dto/login.dto.ts`,
`dto/register.dto.ts`, `dto/auth-response.dto.ts`, `auth.service.spec.ts`.

| Method & path | Guards / roles | DTO | Service | Tables | Side effects | Response |
|--------|-----------|----------------------|----|----------------------|-------------------------|---------|
| `POST /auth/register` | `@Public`, `@Throttle(5/min)` | `RegisterDto {name, email, password, role?: READER\|WRITER}` | `register()` | `users` INSERT | `activity_logs USER_REGISTERED` (same transaction) | `201 UserDto` |
| `POST /auth/login` | `@Public`, `@Throttle(10/min)` | `LoginDto {email, password}` | `login()` | `users` SELECT, UPDATE `refresh_token_hash`, `last_login_at` | `USER_LOGIN` or `USER_LOGIN_FAILED {reason}`; sets `refresh_token` cookie | `200 {accessToken, user}` |
| `POST /auth/refresh` | `@Public` | — (cookie) | `refresh()` | `users` guarded UPDATE | rotates cookie; clears it on failure | `200 {accessToken, user}` |
| `POST /auth/logout` | authenticated | — | `logout()` | `users.refresh_token_hash = NULL` | clears cookie | `204` |
| `GET /auth/me` | authenticated | — | `me()` | `users` SELECT | — | `UserDto` |

**Register.** The email is trimmed + lower-cased (also by the DTO's `@Transform`), the password
is bcrypt-hashed (cost 12) *before* the transaction, then one transaction checks
`repo.exists({ where: { email } })`, inserts the user (role defaults to `READER`; only `READER`
and `WRITER` may be self-chosen, `SELF_REGISTER_ROLES` in `register.dto.ts:14`) and records
`USER_REGISTERED` with a hashed IP. A race that slips past `exists` is caught as Postgres
`23505` and mapped to `409 EMAIL_TAKEN` (`auth.service.ts:265-271`, `emailTaken()`).

**Login** (`auth.service.ts:127-175`): `findOne` with the `WITH_SECRETS` select (because
`password_hash` and `refresh_token_hash` are `select: false` on the entity). An unknown email
still runs `verifyPassword(dto.password, TIMING_DUMMY_HASH)` so response time does not reveal
whether the address exists, and logs a failure with **no** user id (people sometimes type a
password into the email box). Wrong password → `401 INVALID_CREDENTIALS`; deactivated →
`403 ACCOUNT_DEACTIVATED`. On success a refresh token is generated and only its HMAC is stored.

**Refresh-token format and rotation.**

```ts
// backend/src/modules/auth/refresh-token.ts:19-27
export function generateRefreshToken(userId: string, ttlMs: number, now = Date.now()) {
  const expiresAt = now + ttlMs;
  const token = `${userId}.${expiresAt}.${randomBytes(32).toString('base64url')}`;
  return { token, expiresAt: new Date(expiresAt) };
}
// stored value: createHmac('sha256', JWT_REFRESH_SECRET).update(token).digest('hex')
```

```ts
// backend/src/modules/auth/auth.service.ts:178-216 (abridged)
async refresh(rawToken: unknown): Promise<AuthSession> {
  const parsed = parseRefreshToken(rawToken);                 // regex: <uuid>.<13 digits>.<43 b64url>
  if (!parsed || parsed.expiresAt <= Date.now()) throw INVALID_REFRESH();
  const user = await this.users.findOne({ where: { id: parsed.userId }, select: WITH_SECRETS });
  const presentedHash = this.hash(parsed.raw);
  if (!user || !user.refreshTokenHash || !hashesMatch(presentedHash, user.refreshTokenHash))
    throw INVALID_REFRESH();                                  // timingSafeEqual
  if (!user.isActive) { await this.users.update({ id: user.id }, { refreshTokenHash: null });
                        throw ACCOUNT_DEACTIVATED(); }
  const { token, expiresAt } = generateRefreshToken(user.id, refreshTtlMs);
  // Guarded update: if another request already rotated this token, this one loses.
  const result = await this.users.update(
    { id: user.id, refreshTokenHash: user.refreshTokenHash },
    { refreshTokenHash: this.hash(token) });
  if (!result.affected) throw INVALID_REFRESH();
  return { accessToken: await this.signAccessToken(user), user: toUserDto(user),
           refreshToken: token, refreshExpiresAt: expiresAt };
}
```

Each refresh therefore *rotates* the token; an old token replayed after rotation no longer
matches the single stored hash. Only **one** refresh token per user exists (a new login on a
second device replaces the first device's token). The controller puts the token into the
cookie (`auth.controller.ts:86-101`): `httpOnly`, `secure` in production, `sameSite: 'strict'`,
`path: '/api/v1/auth'`, `expires` = token expiry. The body only ever contains the
**access token** and the `UserDto`.

**JwtStrategy** (`strategies/jwt.strategy.ts`): passport-jwt extracts the Bearer token, verifies
HS256 and expiry, then `validate(payload)` calls `UsersService.getAuthState(payload.sub)`. That
re-reads `role` and `is_active` (through `AuthStateCache`, TTL 30 s), so a role change or a
deactivation takes effect within 30 s even though the token still says the old role. The
object returned — `{ id: payload.sub, role: state.role }` — becomes `req.user`.

## 2.9 Module `users`

**Files.** `users.module.ts` (exports `UsersService`, `AuthStateCache`), `users.controller.ts`,
`admin-users.controller.ts`, `users.service.ts`, `auth-state.cache.ts` (+ spec),
`entities/user.entity.ts`, DTOs `user.dto.ts`, `update-me.dto.ts`, `change-password.dto.ts`,
`admin-users-query.dto.ts`, `update-role.dto.ts`, `update-status.dto.ts`.

| Method & path | Roles | DTO | Service method | DB | Side effects |
|-------------|-----|-------------------------|-------|-----------------------------|--------------------|
| `PATCH /users/me` | any logged-in | `UpdateMeDto {name?, bio?}` | `updateMe` | `users` UPDATE | — |
| `PATCH /users/me/password` | any | `ChangePasswordDto {currentPassword, newPassword}` | `changePassword` | `users.password_hash` | `USER_PASSWORD_CHANGED` (same tx) |
| `GET /users/:id/profile` | `@Public` | — | `getPublicProfile` | `users`, `COUNT(*) articles WHERE status='PUBLISHED'` | — |
| `GET /admin/users` | ADMIN | `AdminUsersQueryDto {page, limit, search?, role?, isActive?}` | `adminList` | `users` ILIKE with escaped wildcards | — |
| `PATCH /admin/users/:id/role` | ADMIN | `UpdateRoleDto {role}` | `changeRole` | `users` row lock (`pessimistic_write`), UPDATE role + clear refresh hash | `USER_ROLE_CHANGED {from,to}`; cache invalidated |
| `PATCH /admin/users/:id/status` | ADMIN | `UpdateStatusDto {isActive}` | `changeStatus` | same, clears refresh hash on deactivate | `USER_DEACTIVATED` / `USER_REACTIVATED` |

Admins cannot change their own role or status (`403 CANNOT_CHANGE_OWN_ROLE` /
`CANNOT_CHANGE_OWN_STATUS`, `users.service.ts:177, 220`). After the transaction commits,
`authStateCache.invalidate(targetId)` makes the change visible to `JwtStrategy` immediately on
this process; clearing `refresh_token_hash` forces the user to log in again. `toUserDto`
(`dto/user.dto.ts:29`) is the *only* user shape the API returns; it never contains hashes.

## 2.10 Module `activity-logs` (audit trail)

**Files.** `activity-logs.module.ts` (exports `ActivityLogService`), `activity-logs.controller.ts`,
`activity-logs.service.ts`, `activity-log.constants.ts` (`ActivityAction`, `EntityType`),
`entities/activity-log.entity.ts`, `dto/activity-log-query.dto.ts`, `dto/activity-log.dto.ts`.

`ActivityLogService.record(input, manager?)` is the single write path. When a service passes its
transaction's `EntityManager`, the log row commits or rolls back with the business change; the
service is imported by almost every module (auth, users, articles, workflow, reviews, versions,
categories, tags, comments, ai). `hashIp(ip)` stores an HMAC-SHA256 of the IP keyed with a key
derived from `JWT_REFRESH_SECRET` and the label `sonder:activity-logs:ip:v1` — raw IPs are never
stored. There are **no** update/delete methods or endpoints.

| Method & path | Roles | DTO | Behaviour |
|-------------------|---|---------------------------------------|---------------------------------------|
| `GET /admin/activity-logs` | ADMIN | `ActivityLogQueryDto {page, limit, actor?, action?[] (repeat or comma list, max 30), entityType?, entityId?, from?, to?}` | QueryBuilder with `leftJoin('log.actor')`, newest first; a bare `to` date means "end of that day"; then `entityTitles()` runs **one query per entity type on the page** (≤ 5) to show article titles / user names; if the entity is gone it falls back to the `title`/`name` stored in `metadata` |
| `GET /admin/activity-logs/actions` | ADMIN | — | `SELECT DISTINCT action FROM activity_logs ORDER BY action` for the filter dropdown |

Action codes written across the code base: `USER_REGISTERED, USER_LOGIN, USER_LOGIN_FAILED,
USER_ROLE_CHANGED, USER_DEACTIVATED, USER_REACTIVATED, USER_PASSWORD_CHANGED, ARTICLE_CREATED,
ARTICLE_UPDATED, ARTICLE_DELETED, ARTICLE_COVER_UPDATED, ARTICLE_SUBMITTED, ARTICLE_APPROVED,
ARTICLE_CHANGES_REQUESTED, ARTICLE_REJECTED, ARTICLE_PUBLISHED, ARTICLE_REOPENED,
ARTICLE_VERSION_RESTORED, REVIEW_STARTED, CATEGORY_CREATED/UPDATED/DELETED, TAG_RENAMED,
TAG_DELETED, COMMENT_HIDDEN, COMMENT_RESTORED, COMMENT_DELETED, AI_SUGGESTION_ACCEPTED`.

## 2.11 Module `health`

`HealthModule` imports `AiModule` for `AiClient`. `GET /health` is `@Public()` and
`@SkipThrottle()`; it runs `SELECT 1` and `AiClient.health({ quiet: true })` in parallel and
always answers `200 { status: 'ok', db: 'up'|'down', ai: 'up'|'down' }` — the API reports the AI
service as down instead of failing (NFR-09).

## 2.12 Module `categories`

`categories.controller.ts`, `categories.service.ts`, `entities/category.entity.ts`
(`categories`: `id, name, slug, description, ai_label, created_at, updated_at`),
`dto/category.dto.ts`. Exports `CategoriesService` (and the entity is used by `ArticlesService`
and `AiService`).

| Method & path | Roles | Behaviour |
|-----------------------|---------|--------------------------------------------------------------------|
| `GET /categories` | `@Public` | `listWithCounts()` — every category with its count of published, non-deleted articles |
| `POST /categories` | ADMIN | `create()` — `slugify(name, 70)`, uniqueness check on name/slug (`409`), INSERT, `CATEGORY_CREATED` |
| `PATCH /categories/:id` | ADMIN | `update()` — row lock, re-slug if renamed, `CATEGORY_UPDATED` |
| `DELETE /categories/:id` | ADMIN | `remove()` — row lock; if *any* article (any status) uses it → `409 CATEGORY_IN_USE "… is used by N articles"`; else DELETE + `CATEGORY_DELETED {name, slug}` |

`ai_label` maps a Sonder category to the label the AI model predicts (e.g. category "Technology"
↔ model label `tech`). `AiService.categoryMap()` uses it to turn a model label into a real
category id the writer can apply.

## 2.13 Module `tags`

`tags.controller.ts`, `tags.service.ts`, `tag-normalize.ts` (+ spec), `entities/tag.entity.ts`
(`tags`: `id, name, slug, created_at`), `dto/tag.dto.ts`. Exports `TagsService`.

`normalizeTag(raw)` collapses whitespace, strips a leading `#`, caps the name at 40 chars and
derives a slug (≤ 50); `normalizeTagList` de-duplicates by slug and enforces
`MAX_TAGS_PER_ARTICLE = 5` (`400 TOO_MANY_TAGS`).

| Method & path | Roles | Behaviour / SQL |
|-------------------------|---------|-------------------------------------------------------------------|
| `GET /tags?q=` | `@Public` | prefix search on slug (`LIKE 'x%'`) or name (`ILIKE`), with LIKE wildcards escaped, ordered by published-article count, top 20 — feeds the editor's `TagInput` |
| `GET /tags/popular?limit=` | `@Public` | tags with ≥ 1 published article, by count — the right-rail "Popular tags" |
| `PATCH /tags/:id` | ADMIN | `rename()` — name and slug follow; `409` if the slug is taken; `TAG_RENAMED` |
| `DELETE /tags/:id` | ADMIN | `remove()` — DELETE (the `article_tags` FK cascades) + `TAG_DELETED` |

`replaceArticleTags(articleId, tags, manager)` is the method **other modules** call inside their
transactions (articles create/update, version restore): `resolve()` inserts missing tags with
`INSERT … ON CONFLICT DO NOTHING` (`.orIgnore()`), re-reads them by slug, then
`DELETE FROM article_tags WHERE article_id = $1` and
`INSERT INTO article_tags SELECT $1, unnest($2::uuid[])`.

## 2.14 Module `uploads` (cover images)

`uploads.module.ts` (provides and exports `UploadsService`, `ImageUploadInterceptor`),
`uploads.controller.ts`, `uploads.service.ts`, `image-upload.interceptor.ts`, `image-type.ts`
(+ specs).

> **Repository note.** `backend/.gitignore` line 7 contains the pattern `uploads/`, which also
> matches the *source* folder `backend/src/modules/uploads/`. Those files exist on disk and are
> imported by `app.module.ts` and `articles.module.ts`, but `git ls-files` does not list them,
> so a fresh clone (and CI) would not contain them. Anchoring the ignore rule
> (`/uploads/`) and committing the folder fixes this.

The upload pipeline for `POST /articles/:id/cover` (multipart field `file`):

1. `ImageUploadInterceptor` runs Multer with `memoryStorage()` and
   `limits: { fileSize: UPLOAD_MAX_BYTES, files: 1, fields: 5, parts: 6 }`. Too large →
   `413 FILE_TOO_LARGE`; wrong shape → `400 INVALID_UPLOAD`; no file → `400 FILE_REQUIRED`.
2. `ArticlesService.setCover` first checks author + editable status (nothing is written to disk
   for someone who may not edit).
3. `UploadsService.saveImage(buffer)` detects the type from **magic bytes** (`detectImageKind`:
   JPEG `FF D8 FF`, PNG signature, WebP `RIFF….WEBP`; SVG/GIF/EXE → `415 UNSUPPORTED_FILE_TYPE`),
   re-encodes with `sharp` (`.rotate()` then `.resize({ width: 1600, withoutEnlargement: true })`,
   which also strips EXIF/GPS), and writes `<randomUUID>.<ext>` with flag `wx`.
4. `writeCover` stores `/api/v1/uploads/<uuid>.<ext>` in `articles.cover_image_url` inside a
   transaction with `ARTICLE_COVER_UPDATED`; if that fails the new file is deleted; on success
   the previous file is deleted (`removeByUrl`).

`GET /uploads/:file` (`@Public`, `@SkipThrottle`) only serves names matching
`UPLOAD_FILE_PATTERN` (a UUID + allowed extension — no path traversal possible), with
`Content-Type` from the extension, `X-Content-Type-Options: nosniff`,
`Cross-Origin-Resource-Policy: cross-origin` and a one-year immutable cache.

## 2.15 Module `articles`

**Files.** `articles.module.ts` (imports ActivityLogs, Categories, Tags, Uploads, Workflow,
Versions, Likes; provides `ArticlesService`, `ArticleSaveHook`; exports `ArticlesService`),
`articles.controller.ts`, `me-articles.controller.ts`, `articles.service.ts`,
`article-rules.ts` (+ spec), `article-content.ts`, `article-save.hook.ts`,
`article-search.ts` (+ spec), `entities/article.entity.ts`, `dto/article-input.dto.ts`,
`dto/article-query.dto.ts`, `dto/article.dto.ts`.

**The entity** (`entities/article.entity.ts`) maps table `articles`: `id, author_id → users
(RESTRICT), category_id → categories (RESTRICT, nullable), title (150), slug (180, unique, set on
publish), excerpt (300), body_html, body_text, cover_image_url, status (enum article_status,
default DRAFT), reading_minutes, current_version, view_count, like_count, comment_count,
submitted_at, approved_at, published_at, published_by, deleted_at (soft delete),
created_at, updated_at`, plus `@ManyToMany(() => Tag) @JoinTable({ name: 'article_tags' })`.
`search_vector` exists in the table but is deliberately **not** mapped (it is generated by
Postgres and only referenced by name in SQL). `@DeleteDateColumn` means every TypeORM `find`
automatically adds `deleted_at IS NULL`.

| Method & path | Roles | DTO | Service | Notes |
|-------------|----------|----------------------------------|----------|---------------------------------|
| `GET /articles` | `@Public` | `PublicArticlesQueryDto {page, limit, q?, category?, tags? (csv, ≤ 5), tagMode? any\|all, author?, from?, to?, sort? newest\|oldest\|popular\|relevance}` | `listPublished` | the public feed **and** full-text search |
| `GET /articles/slug/:slug` | `@OptionalAuth` | — | `findPublishedBySlug` | adds `likedByMe` when logged in |
| `GET /articles/:id` | WRITER, EDITOR, ADMIN | — | `findForStaff` | `canViewUnpublished`: author; admin; editor for non-drafts; else 404 |
| `POST /articles` | WRITER, ADMIN | `CreateArticleDto {title, excerpt?, bodyHtml?, categoryId?, tags?}` | `create` | T1: new DRAFT |
| `PATCH /articles/:id` | WRITER, ADMIN | `UpdateArticleDto` (all optional) | `update` | author-only, DRAFT or CHANGES_REQUESTED |
| `DELETE /articles/:id` | WRITER, ADMIN | — | `remove` | soft delete; author only while DRAFT; admin always |
| `POST /articles/:id/cover` | WRITER, ADMIN | multipart `file` | `setCover` | see §2.14 |
| `DELETE /articles/:id/cover` | WRITER, ADMIN | — | `removeCover` | |
| `GET /me/articles?status=` | WRITER, ADMIN | `MyArticlesQueryDto {page, limit, status?[]}` | `listMine` | writer dashboard ("My stories") |

**Create (T1).** `normalizeTagList`, then `buildArticleContent(bodyHtml)` (`article-content.ts`:
sanitise → `htmlToText` → `readingMinutes`), then one transaction: validate the category exists,
INSERT the article as `DRAFT`, `replaceTags`, `ArticleSaveHook.afterSave(reason 'CREATE')`
(which writes **version 1**), and `ARTICLE_CREATED`.

**Update.** Excerpt of the core (`articles.service.ts:134-219`):

```ts
await this.dataSource.transaction(async (manager) => {
  const article = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
  this.assertAuthor(actor, article);            // 404 for strangers, 403 NOT_ARTICLE_AUTHOR for staff
  assertAuthorCanEdit(article.status);          // 409 ARTICLE_LOCKED unless DRAFT / CHANGES_REQUESTED
  ...build `patch` from the provided fields...
  const result = await repo.createQueryBuilder().update(Article).set(patch)
    .where('id = :id AND status = :from AND deleted_at IS NULL', { id, from }).execute();
  if (!result.affected) throw new AppException(409, 'CONFLICT', 'This article changed while you were saving…');
  const to = await this.workflow.reopenOnEditWithin(manager, article, actor);   // T6
  const tagSlugs = tags ? await this.replaceTags(id, tags, manager) : await this.currentTagSlugs(id, manager);
  const saved = await repo.findOneOrFail({ where: { id } });
  await this.afterSave(manager, saved, actor, 'SAVE', tagSlugs);              // version if changed
  await this.activityLogs.record({ action: ARTICLE_UPDATED, metadata: { fields: changed, ...(to !== from ? { from, to } : {}) } }, manager);
});
```

Note how the status write for T6 (CHANGES_REQUESTED → DRAFT) is *not* done here: the service
calls `WorkflowService.reopenOnEditWithin`, keeping AGENTS rule 1 ("status changes only in
WorkflowService") true.

**Version snapshot hook.** `ArticleSaveHook.afterSave` (`article-save.hook.ts:30-45`) is the
bridge from articles to versions: `CREATE` → `VersionsService.snapshot(manager, article, 'SAVE')`
(always version 1); `SAVE` → `snapshotIfChanged()`, which compares title / excerpt / body /
category / sorted tag slugs with the latest version (`version-rules.ts: contentChanged`) and
writes a new version only when something differs — so the editor's autosave does not create a
version every 30 seconds unless content actually changed.

**Rules** (`article-rules.ts`, all pure and unit-tested): `AUTHOR_EDITABLE_STATUSES = [DRAFT,
CHANGES_REQUESTED]`; `canDelete` (admin always, author only DRAFT); `canViewUnpublished`;
`articleLocked(status)` produces a status-specific human message
(`"This article is in review. You can't edit it until the editor is done."`).

**Search** — see §2.21; `listPublished` is the search engine.

Response shapes (`dto/article.dto.ts`): `ArticleSummaryDto` (id, title, slug, excerpt or derived
excerpt, coverImageUrl, status, readingMinutes, counters, dates, `author {id, name, avatarUrl}`,
`category {id, name, slug}`, `tags [{id, name, slug}]`), `ArticleDetailDto` (+ `bodyHtml`,
`currentVersion`, …), `PublicArticleDetailDto` (+ `likedByMe`), `ArticleListItemDto`
(+ `headline` when searching), `ArticleSearchResponse` (`meta.query`).

## 2.16 Module `workflow` — the state machine

![Workflow](../report/diagrams/10-workflow-state.png)

**Files.** `workflow.module.ts`, `workflow.service.ts` (+ spec), `transitions.ts` (+ spec),
`slug.ts` (+ spec), `ports/versions.port.ts`, `ports/notifications.port.ts`,
`ports/ai-suggest.port.ts`. The module has **no controller**: it is used by `ReviewsService`
(HTTP workflow endpoints), `ArticlesService` (T6 on save) and `VersionRestoreService`.

The whole state machine is one table (`transitions.ts:17-55`):

| Action | From | To | Roles | Extra rule |
|---------------|---------------|---------------|-----------|---------------------------------------------|
| `SUBMIT` | DRAFT | UNDER_REVIEW | WRITER, ADMIN | `authorOnly`; title, ≥ 200 words, category, ≤ 5 tags |
| `APPROVE` | UNDER_REVIEW | APPROVED | EDITOR, ADMIN | `notAuthor` |
| `REQUEST_CHANGES` | UNDER_REVIEW | CHANGES_REQUESTED | EDITOR, ADMIN | `notAuthor`, `feedback` required |
| `REJECT` | UNDER_REVIEW | REJECTED | EDITOR, ADMIN | `notAuthor`, `feedback` required |
| `REOPEN_ON_EDIT` | CHANGES_REQUESTED | DRAFT | WRITER, ADMIN | `authorOnly` (triggered by a save, not an endpoint) |
| `PUBLISH` | APPROVED | PUBLISHED | EDITOR, ADMIN | — |

`assertTransitionAllowed(action, actor, article, payload)` checks in this order: role (a WRITER
poking someone else's article gets **404**, never revealing it exists); author-only (admin →
`403 NOT_ARTICLE_AUTHOR`); not-author (`403 CANNOT_REVIEW_OWN_ARTICLE`); from-status
(`409 INVALID_TRANSITION` with a sentence such as *"This article is a draft. Submit it for
review before approving."*); feedback (`400 FEEDBACK_REQUIRED`). `submitProblems()` returns one
`{field, message}` per problem and `articleIncomplete()` wraps them as
`422 ARTICLE_INCOMPLETE`, which the editor screen shows next to the right fields.

**Ports.** Workflow side effects go through three abstract classes so that the module does not
depend on concrete feature modules (and tests can swap in `Noop*` versions):

| Port | Bound to (`workflow.module.ts:32-37`) | Called |
|----------------------------------|---------------------------|--------------------------------------|
| `VersionsPort.snapshot(manager, article, reason, actorId)` | `VersionsPortAdapter` → `VersionsService.snapshot` | on SUBMIT and PUBLISH, inside the transaction |
| `NotificationsPort.notify(manager, input)` | `NotificationsService` | on SUBMIT (all active EDITORs), APPROVE/REQUEST_CHANGES/REJECT/PUBLISH (the author) |
| `AiSuggestPort.classifyOnSubmit / recordOnSubmit / onPublished` | `AiSuggestPortAdapter` | classify *before* the tx; record *inside*; index *after* commit |

**`transition()`** (`workflow.service.ts:109-169`):

```ts
const article = await this.dataSource.getRepository(Article).findOne({ where: { id: articleId } });
if (!article) throw articleNotFound();
assertTransitionAllowed(action, actor, article, payload);
...
let classification: SubmitClassification | null = null;
if (action === 'SUBMIT') {
  const tagCount = await this.countTags(articleId, this.dataSource.manager);
  const problems = submitProblems({ ...article, tagCount });
  if (problems.length) throw articleIncomplete(problems);
  classification = await this.classifySafely(article);      // network call OUTSIDE the tx; null on failure
}
await this.dataSource.transaction(async (manager) => {
  await this.apply(manager, article, action, actor, payload, classification);
  if (action === 'APPROVE' && payload.publish) {             // T8: approve + publish in one tx
    const approved = { ...article, status: ArticleStatus.APPROVED };
    assertTransitionAllowed('PUBLISH', actor, approved);
    await this.apply(manager, approved, 'PUBLISH', actor, {}, null);
  }
});
if (action === 'PUBLISH' || (action === 'APPROVE' && payload.publish)) this.notifyPublished(articleId);
```

**`apply()`** does a *guarded update* and then the side effects for that action:

```ts
// workflow.service.ts:344-362
const result = await manager.createQueryBuilder().update(Article)
  .set({ ...extra, status: to, updatedAt: () => 'now()' })
  .where('id = :id AND status = :from AND deleted_at IS NULL', { id, from })
  .execute();
if (result.affected) return;
// zero rows → someone else moved it first → 409 INVALID_TRANSITION naming the current status
```

`extra` adds `submitted_at = now()` (SUBMIT), `approved_at = now()` (APPROVE), and for PUBLISH
`slug`, `published_at = now()`, `published_by = actor`. The slug comes from `allocateSlug()`,
which takes `pg_advisory_xact_lock(hashtext('sonder:article-slug'))` so that two simultaneous
publishes of "Hello World" get `hello-world` and `hello-world-2` (`slug.ts: uniqueSlug`).

Side effects per action, all with the same `manager` (so they commit or roll back together):

| Action | `article_versions` | `article_reviews` | `notifications` | `activity_logs` | `ai_suggestions` |
|-----------|-------|----------------------|----------------------|--------------------|------------------|
| SUBMIT | snapshot reason SUBMIT | — | `NEW_SUBMISSION` → every active EDITOR except actor, link `/editor/review/:id` | `ARTICLE_SUBMITTED {from,to,title}` | `recordOnSubmit` (final label + submit-time classification) |
| APPROVE / REQUEST_CHANGES / REJECT | — | INSERT `{article, reviewer, version_number = current_version, decision, feedback}` | `APPROVED` / `CHANGES_REQUESTED` / `REJECTED` → author, link `/write/:id` | `ARTICLE_APPROVED` … with `reviewId`, `decision`, `versionNumber` | — |
| PUBLISH | snapshot reason PUBLISH | — | `PUBLISHED` → author, link `/article/:slug` | `ARTICLE_PUBLISHED {slug}` | after commit: `onPublished` → AI reindex |
| REOPEN_ON_EDIT | (the save hook versions) | — | — | `ARTICLE_REOPENED` | — |

## 2.17 Module `reviews`

**Files.** `reviews.module.ts`, `article-workflow.controller.ts`, `reviews.controller.ts`,
`reviews.service.ts`, `entities/article-review.entity.ts` (`article_reviews`: `id, article_id →
articles CASCADE, reviewer_id → users RESTRICT, version_number, decision (enum review_decision),
feedback, created_at`; index `idx_reviews_article`), `dto/review-decision.dto.ts`
(`{decision: APPROVED|CHANGES_REQUESTED|REJECTED, feedback?, publish?}`), `dto/review.dto.ts`.

| Method & path | Roles | Service → | Result |
|-----------------|-----------|------------------------------------|------------------------------------|
| `POST /articles/:id/submit` | WRITER, ADMIN | `submit` → `workflow.transition(id,'SUBMIT')` | `ArticleDetailDto` |
| `POST /articles/:id/review/start` | EDITOR, ADMIN | `startReview` | `ReviewStartDto {articleId, reviewingBy, startedAt, authorNotified}` |
| `POST /articles/:id/review` | EDITOR, ADMIN | `decide` → `DECISION_ACTION[decision]` (`APPROVE`/`REQUEST_CHANGES`/`REJECT`) with `{feedback, publish}` | `ArticleDetailDto` |
| `GET /articles/:id/reviews` | WRITER, EDITOR, ADMIN | `history` | `ReviewDto[]` newest first (author, editors, admins; else 404) |
| `POST /articles/:id/publish` | EDITOR, ADMIN | `publish` → `transition('PUBLISH')` | `ArticleDetailDto` |
| `GET /reviews/queue` | EDITOR, ADMIN | `queue` | UNDER_REVIEW, **not the caller's own**, oldest submission first, + `reviewingBy` |
| `GET /reviews/publish-queue` | EDITOR, ADMIN | `publishQueue` | APPROVED, oldest approval first, + `approvedBy` |

`startReview` (`reviews.service.ts:83-145`) changes **no status**. In a transaction with a row
lock it re-uses the APPROVE checks (editor, not author, UNDER_REVIEW), looks up
`REVIEW_STARTED` log entries since `submitted_at` (the current "round"), and if this editor has
not started already, writes `REVIEW_STARTED {reviewer_id}`; the **first** editor of a round also
sends the author a `REVIEW_STARTED` notification ("An editor is reviewing …"). The queue's
"Reviewing: Name" column is derived from those same log entries (`currentReviewers`).

## 2.18 Modules `versions` and `article-versions`

Split in two to avoid a module cycle: **`VersionsModule`** (`VersionsService`,
`VersionsPortAdapter`; no controller; imported by Articles and Workflow) and
**`ArticleVersionsModule`** (`VersionsController`, `VersionRestoreService`; needs Workflow and
Tags). Entity `article_versions`: `id, article_id, version_number (≥ 1, unique per article),
title, excerpt, body_html, category_id → categories SET NULL, tag_slugs text[], status_at_save,
reason (SAVE|SUBMIT|PUBLISH|RESTORE), restored_from, created_by → users, created_at`.

The snapshot is a **single SQL statement** that bumps the counter and copies the row:

```sql
-- backend/src/modules/versions/versions.service.ts:27-41
WITH bumped AS (
  UPDATE articles SET current_version = current_version + 1
   WHERE id = $1 AND deleted_at IS NULL
   RETURNING id, current_version, title, excerpt, body_html, category_id, status )
INSERT INTO article_versions (article_id, version_number, title, excerpt, body_html,
    category_id, tag_slugs, status_at_save, reason, restored_from, created_by)
SELECT b.id, b.current_version, b.title, b.excerpt, b.body_html, b.category_id,
       coalesce((SELECT array_agg(t.slug ORDER BY t.slug) FROM article_tags atg
                 JOIN tags t ON t.id = atg.tag_id WHERE atg.article_id = b.id), '{}'::text[]),
       b.status, $2::varchar, $3::integer, $4::uuid
  FROM bumped b
RETURNING version_number
```

Because the `UPDATE` takes the article's row lock, two concurrent snapshots can never get the
same number, and `articles.current_version` always equals the newest `version_number`.

| Method & path | Roles | Service | Notes |
|-------------------------|-------------|-------------------|-------------------------------------------|
| `GET /articles/:id/versions` | WRITER, EDITOR, ADMIN | `VersionsService.list` | `canViewVersions` (author / staff); newest first with creator |
| `GET /articles/:id/versions/:n` | WRITER, EDITOR, ADMIN | `get` | full snapshot (body, tags, category) for diffing |
| `POST /articles/:id/versions/:n/restore` | WRITER, ADMIN | `VersionRestoreService.restore` | one tx: row lock, `assertCanRestore` (author, editable status), guarded UPDATE of title/excerpt/body/category (category re-checked — it may have been deleted), `TagsService.replaceArticleTags`, `reopenOnEditWithin` (T6), snapshot reason `RESTORE` with `restored_from = n`, `ARTICLE_VERSION_RESTORED`. History is never rewritten — a restore *adds* a version. |

## 2.19 Module `notifications`

**Files.** `notifications.module.ts` (exports `NotificationsService`),
`notifications.controller.ts`, `notifications.service.ts` (+ spec),
`notification-recipients.ts` (+ spec), `entities/notification.entity.ts` (`notifications`:
`id, recipient_id → users CASCADE, type varchar(40), title varchar(140) (CHECK not blank),
link, article_id → articles, read_at, created_at`; indexes `idx_notifications_recipient`,
partial `idx_notifications_unread`), `dto/notification.dto.ts`, `dto/notifications-query.dto.ts`.

`NotificationsService` **extends `NotificationsPort`**, so it *is* the port implementation
injected into `WorkflowService`, `ReviewsService` and `CommentsService`. `notify(manager, input)`:

1. if `input.role` is set, `SELECT id FROM users WHERE role = $1 AND is_active` (e.g. every editor);
2. `resolveRecipients()` (pure): explicit recipients first, then role users, minus `excludeIds`
   and the **actor** (nobody is notified about their own action), de-duplicated;
3. `clampTitle()` to ≤ 140 characters with "…";
4. one multi-row `INSERT INTO notifications` **with the caller's manager** — if the insert fails,
   the whole transition rolls back.

| Method & path | Roles | Behaviour |
|-------------------------------|-----------|----------------------------------------------------------|
| `GET /notifications?page&limit&unread` | any logged-in | own rows, newest first |
| `GET /notifications/unread-count` | any | `{ count }` — polled by the bell (§5.4) |
| `PATCH /notifications/:id/read` | any | `UPDATE … SET read_at = now() WHERE id AND recipient_id = me AND read_at IS NULL`; someone else's id → 404 |
| `PATCH /notifications/read-all` | any | `{ updated: n }` |

Notification types: `NEW_SUBMISSION, REVIEW_STARTED, CHANGES_REQUESTED, APPROVED, REJECTED,
PUBLISHED` (workflow) and `NEW_COMMENT, COMMENT_REPLY` (comments). `link` is a **frontend
route** (`/editor/review/:id`, `/write/:id`, `/article/:slug#comment-…`) so clicking a
notification navigates inside the SPA.

## 2.20 Modules `comments` and `likes`

**Comments files.** `comments.module.ts`, `comments.controller.ts` (three controllers in one
file: `articles/:id/comments|feedback`, `comments/:id`, `moderation/comments`),
`comments.service.ts`, `comment-rules.ts` (+ spec), `comment-throttle.guard.ts`,
`entities/comment.entity.ts` (`comments`: `id, article_id, author_id, parent_id (self FK),
type PUBLIC|EDITORIAL, body, state VISIBLE|HIDDEN|DELETED, moderated_by, moderated_at,
created_at, updated_at`; DB trigger `trg_comments_parent` re-checks that a parent belongs to the
same article/type and is top level), `dto/comment-input.dto.ts`, `dto/comment.dto.ts`.

| Method & path | Roles / guards | Behaviour |
|------------------------|-------------------------|---------------------------------------------------|
| `GET /articles/:id/comments` | `@Public` | published article only; top-level PUBLIC comments (a deleted parent is still listed as a placeholder if it has live replies), each with its replies |
| `POST /articles/:id/comments` | logged-in + `CommentThrottleGuard` | `createPublic` |
| `GET /articles/:id/feedback` | logged-in | EDITORIAL thread; `canUseFeedback` (author, editors, admins) else 404 |
| `POST /articles/:id/feedback` | logged-in + throttle | `createFeedback` |
| `DELETE /comments/:id` | logged-in | own comment, or any for editors/admins; soft-delete (`state = DELETED`), count adjusted, `COMMENT_DELETED` |
| `PATCH /comments/:id/moderate` | EDITOR, ADMIN | `{state: HIDDEN\|VISIBLE}`; `COMMENT_HIDDEN` / `COMMENT_RESTORED`; count adjusted |
| `GET /moderation/comments?state=` | EDITOR, ADMIN | PUBLIC comments for the moderation queue |

`CommentThrottleGuard` exists because the global `ThrottlerGuard` runs *before* authentication
and can only key by IP; this route-level guard runs after `JwtAuthGuard` and keys by user id
(`comment-create:<userId>`, 10/min) in the throttler's shared storage.

`createPublic` (`comments.service.ts:135-181`) in one transaction: article must be PUBLISHED
(else `409 COMMENTS_CLOSED`); `checkParent` (`parentProblem`: replies are one level deep, same
thread, parent visible); INSERT the comment; a **guarded counter bump**
`UPDATE articles SET comment_count = comment_count + 1 WHERE id = $1 AND status = 'PUBLISHED' AND deleted_at IS NULL RETURNING id`
(if the article was unpublished meanwhile, nothing commits); then `notifyThread`: the parent
comment's author gets `COMMENT_REPLY`, the article author gets `NEW_COMMENT` (never the actor).
`commentCountDelta(type, from, to)` keeps `articles.comment_count` = number of VISIBLE PUBLIC
comments through every hide/restore/delete. For feedback, when the **author** writes, the
recipients are `editorsOf(article)` — reviewers in `article_reviews`, editors with a
`REVIEW_STARTED` log, and staff already in the thread.

**Likes** (`likes.module.ts`, `likes.controller.ts`, `likes.service.ts`,
`entities/article-like.entity.ts` — `article_likes` with composite PK `(article_id, user_id)`):
`POST /articles/:id/like` and `DELETE /articles/:id/like` (logged-in, `204`). Both are
idempotent and keep `like_count` exact:

```sql
-- like (likes.service.ts)
INSERT INTO article_likes (article_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING article_id;
-- only if a row came back:
UPDATE articles SET like_count = like_count + 1 WHERE id = $1;
-- unlike: one statement, decrements only if a row was really deleted
WITH removed AS (DELETE FROM article_likes WHERE article_id = $1 AND user_id = $2 RETURNING article_id)
UPDATE articles SET like_count = like_count - 1 WHERE id = $1 AND EXISTS (SELECT 1 FROM removed);
```

Raw SQL is used so `articles.updated_at` is not touched by engagement. `isLiked()` is exported
for `ArticlesService.findPublishedBySlug` (`likedByMe`).

## 2.21 Search (`articles/article-search.ts` + module `search`)

There is no separate `/search` endpoint for results: **`GET /articles?q=…`** is the search.
`article-search.ts` contains only fixed SQL fragments and bound parameters — user input is
never concatenated.

* `normalizeSearchText` strips control characters (a NUL byte would make Postgres reject the
  parameter), collapses whitespace, caps at 200 characters.
* `buildArticleFilters` always adds `a.status = 'PUBLISHED'` and `a.deleted_at IS NULL`, then:
  `q` → `a.search_vector @@ websearch_to_tsquery('english', :q)` (never throws on odd input);
  `category` → sub-select by slug; `tags` → `EXISTS` (any) or a `count(*) = :tagCount`
  sub-query (all); `author`; `from` / `to` on `published_at` (a bare date `to` is inclusive).
* `SORT_SPECS` is the allow-list of ORDER BY clauses: `newest`, `oldest`, `popular`
  (`view_count + 3*like_count + 2*comment_count`), `relevance`
  (`ts_rank_cd(a.search_vector, query)`); each ends with `published_at, id` for stable paging.
  `relevance` without `q` silently falls back to `newest`.

`ArticlesService.listPublished` (`articles.service.ts:337-386`) runs: a `COUNT` with the
filters; a page of **ids only** in the chosen order; then, in parallel, the full rows
(`find({ where: { id: In(ids) }, relations: author, category, tags })`) and — when searching —
one `ts_headline` query that returns a snippet with `«` `»` around matches (`HEADLINE_SQL`;
existing guillemets are translated first so the only `«»` in the output are markers;
`normalizeHeadline` drops unbalanced markers). The frontend's `Highlight` component splits on
those markers instead of injecting HTML.

**SearchModule** (`search.controller.ts`, `search.service.ts` + spec, `dto/search.dto.ts`):

| Method & path | Behaviour |
|-------------------------------|---------------------------------------------------------------------|
| `GET /search/facets` (`@Public`) | the same filters as `/articles`, then three grouped queries in parallel: counts by category, top 15 tags, top 10 authors — the numbers next to each filter option |
| `GET /authors?q=` (`@Public`) | author autocomplete: active users with ≥ 1 published article whose name (any word) starts with `q` |

## 2.22 Module `ai` (backend side)

**Files.** `ai.module.ts` (imports only `TypeOrmModule.forFeature([AiSuggestion, Article,
Category])` and `ActivityLogsModule` — no feature modules, so Workflow and Health can import it
without cycles), `ai.controller.ts`, `ai.client.ts` (+ spec), `ai.service.ts` (+ spec),
`related.service.ts` (+ spec), `ai-indexer.service.ts`, `ai-suggest.adapter.ts`, `ai-rules.ts`
(+ spec), `entities/ai-suggestion.entity.ts`, `dto/update-suggestion.dto.ts`.

Entity `ai_suggestions`: `id, article_id → articles CASCADE, requested_by → users, model_version,
suggested_category, category_confidence numeric, alternative_categories jsonb, suggested_tags
text[], accepted_category boolean null, accepted_tags text[] null, final_category_label,
created_at`.

| Method & path | Roles | Service | Behaviour |
|---------------------|--------------|-------------------|----------------------------------------------|
| `POST /articles/:id/ai/suggest` | WRITER, ADMIN | `AiService.suggest` | author only, editable status, needs a title or text (`422 AI_NEEDS_CONTENT`); `AiClient.classify` → on any `AiServiceError` → `503 AI_UNAVAILABLE` ("Keep writing; …"); INSERT `ai_suggestions`; returns the suggestion mapped to real categories (`lowConfidence` if top confidence < 0.65) plus AI-related published articles |
| `PATCH /ai/suggestions/:id` | WRITER, ADMIN | `recordAcceptance` | `{acceptedCategory: boolean, acceptedTags: string[]}`; tags outside the suggestion are ignored (`acceptedSubset`); logs `AI_SUGGESTION_ACCEPTED` only if something was used. **Never changes the article** — applying is a separate normal save from the editor. |
| `GET /articles/:id/ai/latest` | WRITER, EDITOR, ADMIN | `latestFor` | latest suggestion as context for the reviewer (`AiContextNote`) |
| `GET /admin/ai/metrics` | ADMIN | `metrics` | one grouped SQL over `ai_suggestions` (acceptance rate, tag acceptance, agreement of `final_category_label` with the suggestion, average confidence) + model version from `/health` |
| `GET /articles/:id/related` | `@Public` | `RelatedService.forPublished` | AI first; on failure or empty → tag/category fallback; returns `{items, source: 'ai'\|'fallback'}` |

**AiClient** (`ai.client.ts:173-220`) is a thin `fetch` wrapper: base URL from
`AI_SERVICE_URL`, header `X-Internal-Token`, `AbortSignal.timeout(AI_TIMEOUT_MS)` (3 s), **no
retries**, inputs clipped to 300/100 000 characters, every failure an `AiServiceError` with a
`kind` (`timeout`, `unreachable`, `http`, `bad_response`, `not_configured`) — and logs never
contain article text. Responses are defensively parsed (`toScore`, `isRecord`) and converted
from snake_case (`model_version`, `article_id`) to camelCase.

**AiSuggestPortAdapter** connects the AI to the workflow without letting it decide anything:
`classifyOnSubmit` (failure → `null`), `recordOnSubmit` (inside the submit transaction: writes
`final_category_label` = the `ai_label` of the category the writer actually chose onto the
latest earlier suggestion, then stores the submit-time classification), `onPublished` →
`AiIndexerService.reindexOneInBackground`. **AiIndexerService** builds documents
(`id, title, body_text, tag slugs` of every PUBLISHED article) and calls `/reindex` in batches of
200 with a 30 s background timeout.

The related-articles fallback ranks published candidates by number of shared tags, then same
category, then newest (`rankFallback`, `ai-rules.ts:293`), limited to `RELATED_LIMIT = 4`.

## 2.23 Module `analytics`

**Files.** `analytics.module.ts`, `analytics.controller.ts`, `analytics.service.ts`,
`analytics-range.ts` (+ spec), `ttl-cache.ts` (+ spec), `views.controller.ts`,
`views.service.ts`, `view-tracking.ts` (+ spec), `entities/article-view.entity.ts`
(`article_views`: `id bigserial, article_id, viewer_id → users SET NULL, visitor_key
(HMAC), viewed_at`), DTOs.

**View tracking — `POST /articles/:id/view`** (`@OptionalAuth`, `@Throttle(30/min/IP)`,
always `204`). The controller identifies the viewer: a logged-in user by id; an anonymous
visitor by an httpOnly `sid_v` cookie (random token, `SameSite=Lax`, path `/api/v1/articles`,
1 year) — only an HMAC of that token (`visitor_key`) is ever stored. `ViewsService.recordView`
in one transaction: article must be PUBLISHED (404); bots (`isBotUserAgent`) → `BOT`; the author
→ `OWN_ARTICLE`; then `pg_advisory_xact_lock(hashtextextended('article-view:<id>:<identity>'))`
so two parallel requests cannot both pass the dedupe; if the same identity has a view in the
last **30 minutes** → `DUPLICATE`; else `INSERT INTO article_views` and
`UPDATE articles SET view_count = view_count + 1`.

**Dashboards** (`range` = `7d` | `30d` | `90d`, resolved to UTC day boundaries with a
"previous period" for comparison, `analytics-range.ts`):

| Method & path | Roles | Data |
|---------------------------|------------|--------------------------------------------------------------|
| `GET /analytics/writer?range=` | WRITER, ADMIN | totals (views, comments, likes, published) for the current and previous period via CTEs with per-article `LATERAL` counts; views per day (`generate_series` of days LEFT JOIN counts); per-article table; most popular article. Per user — **not cached**. |
| `GET /analytics/editor?range=` | EDITOR, ADMIN | pending reviews, awaiting publish, average hours in review (`decided_at - submitted_at`), decisions per week (approved / changes / rejected), recent workflow activity from `activity_logs`; shared part cached in a `TtlCache` (60 s); plus `myDecisions` for the caller |
| `GET /analytics/admin?range=` | ADMIN | users by role (`unnest(enum_range(NULL::user_role))` so zero roles still appear), articles by status, registrations / published / comments / views per ISO week, top categories, totals; cached 60 s |

## 2.24 Module dependency graph

```text
AppModule
├── ActivityLogsModule ◄─────────────── (imported by almost everything)
├── UsersModule ──► ActivityLogs                      exports UsersService, AuthStateCache
├── AuthModule ──► Users, ActivityLogs, Jwt, Passport
├── HealthModule ──► AiModule (AiClient)
├── CategoriesModule ──► ActivityLogs
├── TagsModule ──► ActivityLogs                        exports TagsService
├── UploadsModule                                       exports UploadsService
├── AiModule ──► ActivityLogs                           exports AiClient, AiIndexerService, AiSuggestPortAdapter
├── NotificationsModule                                 exports NotificationsService
├── VersionsModule                                      exports VersionsService, VersionsPortAdapter
├── WorkflowModule ──► ActivityLogs, Versions, Notifications, Ai
│      binds VersionsPort→VersionsPortAdapter, NotificationsPort→NotificationsService,
│            AiSuggestPort→AiSuggestPortAdapter;   exports WorkflowService + the 3 ports
├── LikesModule                                         exports LikesService
├── ArticlesModule ──► ActivityLogs, Categories, Tags, Uploads, Workflow, Versions, Likes
├── ReviewsModule ──► Workflow, ActivityLogs
├── ArticleVersionsModule ──► Versions, Workflow, Tags, ActivityLogs
├── CommentsModule ──► Workflow (NotificationsPort), ActivityLogs
├── SearchModule (Article entity only)
└── AnalyticsModule (raw SQL over articles, article_views, comments, likes, reviews, logs, users)
```

The arrows never form a cycle: lower-level modules (`Versions`, `Notifications`, `Ai`) depend
only on entities and `ActivityLogs`; `Workflow` sits above them; feature modules with HTTP
endpoints sit above `Workflow`.

## 2.25 Tests

**Unit tests** (`npm test`, Jest config in `backend/package.json`, `rootDir: src`,
`testRegex: .*\.spec\.ts$`) live next to the code and test pure functions and services with
mocks: `transitions.spec.ts` (every rule and role combination), `workflow.service.spec.ts`,
`slug.spec.ts`, `article-rules.spec.ts`, `article-search.spec.ts`, `version-rules.spec.ts`,
`versions.service.spec.ts`, `comment-rules.spec.ts`, `notification-recipients.spec.ts`,
`notifications.service.spec.ts`, `ai-rules.spec.ts`, `ai.client.spec.ts`, `ai.service.spec.ts`,
`related.service.spec.ts`, `analytics-range.spec.ts`, `ttl-cache.spec.ts`,
`view-tracking.spec.ts`, `search.service.spec.ts`, `tag-normalize.spec.ts`,
`auth-state.cache.spec.ts`, `auth.service.spec.ts`, `roles.guard.spec.ts`,
`all-exceptions.filter.spec.ts`, `html.spec.ts`, `slugify.spec.ts`, `password-policy.spec.ts`,
seed specs, `image-type.spec.ts`, `uploads.service.spec.ts`.

**End-to-end tests** (`npm run test:e2e`, `test/jest-e2e.json`, `--runInBand`, 60 s timeout)
boot the **real** `AppModule` against a real PostgreSQL test database through
`test/utils/test-app.ts:createTestApp()`:

1. `loadEnv()`, require `DATABASE_URL_TEST`, then overwrite `process.env` — `NODE_ENV=test`,
   `DATABASE_URL=<test url>`, very high throttle limits, uploads in a temp directory,
   `AI_SERVICE_URL=http://127.0.0.1:9` (a port that refuses immediately, so AI is "down" unless a
   suite starts its own fake AI server), `AI_REINDEX_ON_START=false`;
2. run all migrations, then `TRUNCATE … RESTART IDENTITY CASCADE` every table;
3. *dynamically* import `AppModule` (so `ConfigModule` validates the test env), optionally
   `overrideProvider(...)` (e.g. a fake `NotificationsPort`), apply `configureApp`, `init()`;
4. return `{ app, dataSource, http: () => supertest(app.getHttpServer()) }`.
   `insertUser()` creates users directly with bcrypt cost 4 for speed.

Suites: `auth`, `users-admin`, `articles`, `categories-tags`, `uploads`, `workflow`,
`versions`, `comments`, `notifications`, `search`, `ai`, `analytics`, `activity-logs`,
`throttle`.

## 2.26 Complete endpoint catalogue

Generated from the controller decorators (`@Controller`, `@Get/@Post/…`, `@Roles`, `@Public`, `@OptionalAuth`, `@HttpCode`, `@Throttle`, `@UseGuards`, `@UseInterceptors`). All paths are under `/api/v1`. "Access" is what `JwtAuthGuard` + `RolesGuard` check; ownership and status rules are applied afterwards in the service. "Calls" is the service method the controller handler delegates to (the handler itself is a one-line method in the module's controller).

| Method | Path | Access | Extra | Body / query DTO | Calls |
|----|--------------------------|---------------|--------------|------------------|-----------------------|
| GET | `/admin/activity-logs` | ADMIN |  | `ActivityLogQueryDto` | `activityLogs.list` |
| GET | `/admin/activity-logs/actions` | ADMIN |  |  | `activityLogs.actions` |
| GET | `/admin/ai/metrics` | ADMIN |  |  | `ai.metrics` |
| GET | `/admin/users` | ADMIN |  | `AdminUsersQueryDto` | `usersService.adminList` |
| PATCH | `/admin/users/:id/role` | ADMIN |  | `UpdateRoleDto` | `usersService.changeRole` |
| PATCH | `/admin/users/:id/status` | ADMIN |  | `UpdateStatusDto` | `usersService.changeStatus` |
| PATCH | `/ai/suggestions/:id` | WRITER, ADMIN |  | `UpdateSuggestionDto` | `ai.recordAcceptance` |
| GET | `/analytics/admin` | ADMIN |  | `AnalyticsQueryDto` | `analytics.admin` |
| GET | `/analytics/editor` | EDITOR, ADMIN |  | `AnalyticsQueryDto` | `analytics.editor` |
| GET | `/analytics/writer` | WRITER, ADMIN |  | `AnalyticsQueryDto` | `analytics.writer` |
| GET | `/articles` | public |  | `PublicArticlesQueryDto` | `articles.listPublished` |
| POST | `/articles` | WRITER, ADMIN |  | `CreateArticleDto` | `articles.create` |
| GET | `/articles/:id` | WRITER, EDITOR, ADMIN |  |  | `articles.findForStaff` |
| PATCH | `/articles/:id` | WRITER, ADMIN |  | `UpdateArticleDto` | `articles.update` |
| DELETE | `/articles/:id` | WRITER, ADMIN | NO_CONTENT |  | `articles.remove` |
| GET | `/articles/:id/ai/latest` | WRITER, EDITOR, ADMIN |  |  | `ai.latestFor` |
| POST | `/articles/:id/ai/suggest` | WRITER, ADMIN |  |  | `ai.suggest` |
| GET | `/articles/:id/comments` | public |  | `PaginationQueryDto` | `comments.listPublic` |
| POST | `/articles/:id/comments` | any logged-in | UseGuards | `CreateCommentDto` | `comments.createPublic` |
| POST | `/articles/:id/cover` | WRITER, ADMIN | UseInterceptors |  | `articles.setCover` |
| DELETE | `/articles/:id/cover` | WRITER, ADMIN |  |  | `articles.removeCover` |
| GET | `/articles/:id/feedback` | any logged-in |  |  | `comments.listFeedback` |
| POST | `/articles/:id/feedback` | any logged-in | UseGuards | `CreateCommentDto` | `comments.createFeedback` |
| POST | `/articles/:id/like` | any logged-in | NO_CONTENT |  | `likes.like` |
| DELETE | `/articles/:id/like` | any logged-in | NO_CONTENT |  | `likes.unlike` |
| POST | `/articles/:id/publish` | EDITOR, ADMIN |  |  | `reviews.publish` |
| GET | `/articles/:id/related` | public |  |  | `related.forPublished` |
| POST | `/articles/:id/review` | EDITOR, ADMIN |  | `ReviewDecisionDto` | `reviews.decide` |
| POST | `/articles/:id/review/start` | EDITOR, ADMIN |  |  | `reviews.startReview` |
| GET | `/articles/:id/reviews` | WRITER, EDITOR, ADMIN |  |  | `reviews.history` |
| POST | `/articles/:id/submit` | WRITER, ADMIN |  |  | `reviews.submit` |
| GET | `/articles/:id/versions` | WRITER, EDITOR, ADMIN |  |  | `versions.list` |
| GET | `/articles/:id/versions/:n` | WRITER, EDITOR, ADMIN |  |  | `versions.get` |
| POST | `/articles/:id/versions/:n/restore` | WRITER, ADMIN |  |  | `restorer.restore` |
| POST | `/articles/:id/view` | optional auth | Throttle NO_CONTENT |  | `views.recordView, config.get` |
| GET | `/articles/slug/:slug` | optional auth |  |  | `articles.findPublishedBySlug` |
| POST | `/auth/login` | public | Throttle | `LoginDto` | `authService.login` |
| POST | `/auth/logout` | any logged-in | NO_CONTENT |  | `authService.logout` |
| GET | `/auth/me` | any logged-in |  |  | `authService.me` |
| POST | `/auth/refresh` | public |  |  | `authService.refresh` |
| POST | `/auth/register` | public | Throttle | `RegisterDto` | `authService.register` |
| GET | `/authors` | public |  | `AuthorsQueryDto` | `search.authors` |
| GET | `/categories` | public |  |  | `categories.listWithCounts` |
| POST | `/categories` | ADMIN |  | `CreateCategoryDto` | `categories.create` |
| PATCH | `/categories/:id` | ADMIN |  | `UpdateCategoryDto` | `categories.update` |
| DELETE | `/categories/:id` | ADMIN | NO_CONTENT |  | `categories.remove` |
| DELETE | `/comments/:id` | any logged-in | NO_CONTENT |  | `comments.remove` |
| PATCH | `/comments/:id/moderate` | EDITOR, ADMIN |  | `ModerateCommentDto` | `comments.moderate` |
| GET | `/health` | public | SkipThrottle |  |  |
| GET | `/me/articles` | WRITER, ADMIN |  | `MyArticlesQueryDto` | `articles.listMine` |
| GET | `/moderation/comments` | EDITOR, ADMIN |  | `ModerationQueryDto` | `comments.listForModeration` |
| GET | `/notifications` | any logged-in |  | `NotificationsQueryDto` | `notifications.list` |
| PATCH | `/notifications/:id/read` | any logged-in |  |  | `notifications.markRead` |
| PATCH | `/notifications/read-all` | any logged-in |  |  | `notifications.markAllRead` |
| GET | `/notifications/unread-count` | any logged-in |  |  | `notifications.unreadCount` |
| GET | `/reviews/publish-queue` | EDITOR, ADMIN |  | `PaginationQueryDto` | `reviews.publishQueue` |
| GET | `/reviews/queue` | EDITOR, ADMIN |  | `PaginationQueryDto` | `reviews.queue` |
| GET | `/search/facets` | public |  | `SearchFacetsQueryDto` | `search.facets` |
| GET | `/tags` | public |  | `TagSearchQueryDto` | `tags.search` |
| PATCH | `/tags/:id` | ADMIN |  | `RenameTagDto` | `tags.rename` |
| DELETE | `/tags/:id` | ADMIN | NO_CONTENT |  | `tags.remove` |
| GET | `/tags/popular` | public |  | `PopularTagsQueryDto` | `tags.popular` |
| GET | `/uploads/:file` | public | SkipThrottle |  | `uploads.pathFor` |
| GET | `/users/:id/profile` | public |  |  | `usersService.getPublicProfile` |
| PATCH | `/users/me` | any logged-in |  | `UpdateMeDto` | `usersService.updateMe` |
| PATCH | `/users/me/password` | any logged-in | NO_CONTENT | `ChangePasswordDto` | `usersService.changePassword` |

66 endpoints in total.

## 2.27 DTO validation rules

Every request body and query string is a class whose properties carry `class-validator` decorators. With `whitelist` + `forbidNonWhitelisted`, a property that is **not** listed here is rejected with `400 VALIDATION_ERROR`. The table lists each input DTO, its fields and the decorators that guard them (messages omitted).

| DTO (file) | Field | Rules |
|-------------------------------------|-------------|--------------------------------------------------|
| `PaginationQueryDto`<br>(common/dto/pagination-query.dto.ts) | `page` | `IsOptional, Type, IsInt, Min(1)` |
|  | `limit` | `IsOptional, Type, IsInt, Min(1), Max(MAX_PAGE_LIMIT)` |
| `ActivityLogQueryDto` extends `PaginationQueryDto`<br>(activity-logs/dto/activity-log-query.dto.ts) | `actor` | `IsOptional, IsUUID('all')` |
|  | `action` | `IsOptional, IsArray, ArrayMaxSize(30), IsString(each), MaxLength(each)(50, { each: true }), Matches(each)(/^[A-Z_]+$/)` |
|  | `entityType` | `IsOptional, IsString, MaxLength(30), Matches(/^[A-Z_]+$/)` |
|  | `entityId` | `IsOptional, IsUUID('all')` |
|  | `from` | `IsOptional, IsISO8601({})` |
|  | `to` | `IsOptional, IsISO8601({})` |
| `UpdateSuggestionDto`<br>(ai/dto/update-suggestion.dto.ts) | `acceptedCategory` | `IsBoolean` |
|  | `acceptedTags` | `IsArray, ArrayMaxSize(20), IsString(each), MaxLength(each)(60)` |
| `AnalyticsQueryDto`<br>(analytics/dto/analytics-query.dto.ts) | `range` | `IsOptional, IsIn(ANALYTICS_RANGES)` |
| `CreateArticleDto`<br>(articles/dto/article-input.dto.ts) | `title` | `IsString, IsNotEmpty, MaxLength(150)` |
|  | `excerpt` | `IsOptional, IsString, MaxLength(300)` |
|  | `bodyHtml` | `IsOptional, IsString, MaxLength(BODY_HTML_MAX)` |
|  | `categoryId` | `IsOptional, IsUUID('all')` |
|  | `tags` | `IsOptional, IsArray, ArrayMaxSize(50), IsString(each), MaxLength(each)(TAG_NAME_MAX)` |
| `UpdateArticleDto`<br>(articles/dto/article-input.dto.ts) | `title` | `IsOptional, IsString, IsNotEmpty, MaxLength(150)` |
|  | `excerpt` | `IsOptional, IsString, MaxLength(300)` |
|  | `bodyHtml` | `IsOptional, IsString, MaxLength(BODY_HTML_MAX)` |
|  | `categoryId` | `IsOptional, IsUUID('all')` |
|  | `tags` | `IsOptional, IsArray, ArrayMaxSize(50), IsString(each), MaxLength(each)(TAG_NAME_MAX)` |
| `ArticleFilterQueryDto` extends `PaginationQueryDto`<br>(articles/dto/article-query.dto.ts) | `q` | `IsOptional, IsString, MaxLength(SEARCH_MAX_LENGTH)` |
|  | `category` | `IsOptional, IsString, MaxLength(80), Matches(SLUG)` |
|  | `tags` | `IsOptional, IsArray, ArrayMaxSize(MAX_FILTER_TAGS), MaxLength(each)(80, { each: true }), Matches(each)(SLUG)` |
|  | `tagMode` | `IsOptional, IsIn(TAG_MODES)` |
|  | `author` | `IsOptional, IsUUID('all')` |
|  | `from` | `IsOptional, IsISO8601({ strict: true })` |
|  | `to` | `IsOptional, IsISO8601({ strict: true })` |
|  | `sort` | `IsOptional, IsIn(ARTICLE_SORTS)` |
| `MyArticlesQueryDto` extends `PaginationQueryDto`<br>(articles/dto/article-query.dto.ts) | `status` | `IsOptional, IsArray, IsEnum(each)(ArticleStatus)` |
| `LoginDto`<br>(auth/dto/login.dto.ts) | `email` | `IsString, IsNotEmpty, MaxLength(254)` |
|  | `password` | `IsString, IsNotEmpty, MaxLength(200)` |
| `RegisterDto`<br>(auth/dto/register.dto.ts) | `name` | `IsString, IsNotEmpty, MaxLength(80)` |
|  | `email` | `IsEmail, MaxLength(254)` |
|  | `password` | `IsStrongPassword` |
|  | `role` | `IsOptional, IsIn(SELF_REGISTER_ROLES)` |
| `CreateCategoryDto`<br>(categories/dto/category.dto.ts) | `name` | `IsString, IsNotEmpty, MaxLength(60)` |
|  | `description` | `IsOptional, IsString, MaxLength(300)` |
|  | `aiLabel` | `IsOptional, IsString, MaxLength(60), Matches(/^[a-z0-9_-]+$/)` |
| `UpdateCategoryDto`<br>(categories/dto/category.dto.ts) | `name` | `IsOptional, IsString, IsNotEmpty, MaxLength(60)` |
|  | `description` | `IsOptional, IsString, MaxLength(300)` |
|  | `aiLabel` | `IsOptional, IsString, MaxLength(60), Matches(/^[a-z0-9_-]+$/)` |
| `CreateCommentDto`<br>(comments/dto/comment-input.dto.ts) | `body` | `IsString, MinLength(1), MaxLength(COMMENT_BODY_MAX)` |
|  | `parentId` | `IsOptional, IsUUID('all')` |
| `ModerateCommentDto`<br>(comments/dto/comment-input.dto.ts) | `state` | `IsIn(MODERATION_STATES)` |
| `ModerationQueryDto` extends `PaginationQueryDto`<br>(comments/dto/comment-input.dto.ts) | `state` | `IsOptional, IsIn(Object.values(CommentState)` |
| `NotificationsQueryDto` extends `PaginationQueryDto`<br>(notifications/dto/notifications-query.dto.ts) | `unread` | `IsOptional, IsBoolean` |
| `ReviewDecisionDto`<br>(reviews/dto/review-decision.dto.ts) | `decision` | `IsEnum(ReviewDecision)` |
|  | `feedback` | `IsOptional, IsString, MaxLength(FEEDBACK_MAX)` |
|  | `publish` | `IsOptional, IsBoolean` |
| `AuthorsQueryDto`<br>(search/dto/search.dto.ts) | `q` | `IsOptional, IsString, MaxLength(80)` |
| `TagSearchQueryDto`<br>(tags/dto/tag.dto.ts) | `q` | `IsOptional, IsString, MaxLength(TAG_NAME_MAX)` |
| `PopularTagsQueryDto`<br>(tags/dto/tag.dto.ts) | `limit` | `IsOptional, Type, IsInt, Min(1), Max(50)` |
| `RenameTagDto`<br>(tags/dto/tag.dto.ts) | `name` | `IsString, IsNotEmpty, MaxLength(TAG_NAME_MAX)` |
| `AdminUsersQueryDto` extends `PaginationQueryDto`<br>(users/dto/admin-users-query.dto.ts) | `search` | `IsOptional, IsString, MaxLength(100)` |
|  | `role` | `IsOptional, IsEnum(Role)` |
|  | `isActive` | `IsOptional, IsBoolean` |
| `ChangePasswordDto`<br>(users/dto/change-password.dto.ts) | `currentPassword` | `IsString, IsNotEmpty` |
|  | `newPassword` | `IsStrongPassword` |
| `UpdateMeDto`<br>(users/dto/update-me.dto.ts) | `name` | `IsOptional, IsString, IsNotEmpty, MaxLength(80)` |
|  | `bio` | `IsOptional, IsString, MaxLength(300)` |
| `UpdateRoleDto`<br>(users/dto/update-role.dto.ts) | `role` | `IsEnum(Role)` |
| `UpdateStatusDto`<br>(users/dto/update-status.dto.ts) | `isActive` | `IsBoolean` |


# 3. Database ↔ Code Mapping

![ERD](../report/diagrams/03-erd.png)

## 3.1 How TypeORM connects tables to code

* Each table has **one entity class** (`*.entity.ts`) decorated with `@Entity('table_name')`.
  Column names are snake_case in SQL and camelCase in TypeScript via
  `@Column({ name: 'author_id' })`.
* A module makes an entity injectable with `TypeOrmModule.forFeature([Entity])`; services then
  receive `@InjectRepository(Entity) Repository<Entity>` **or** the `DataSource` for
  transactions and raw SQL.
* All three styles are used, on purpose:
  * **Repository API** (`repo.findOne`, `repo.update`) for simple CRUD (users, categories);
  * **QueryBuilder** for dynamic filters (activity logs, article search, guarded updates);
  * **raw SQL** (`manager.query`) where SQL features matter: CTEs (version snapshot),
    `ON CONFLICT` (likes, tags), advisory locks (slug, views), `generate_series` (analytics),
    `ts_headline` (search).
* **Transactions**: `this.dataSource.transaction(async (manager) => …)`. Every helper that
  writes inside a business operation takes that `manager` as a parameter (`activityLogs.record(…,
  manager)`, `notifications.notify(manager, …)`, `versions.snapshot(manager, …)`,
  `tags.replaceArticleTags(…, manager)`), which is how "all side effects in one transaction"
  (AGENTS rule 1) is implemented.
* Schema changes go through migrations only (`synchronize: false`); the entity files describe
  the shape for TypeScript, the migrations are the authoritative DDL (enums, CHECKs, triggers,
  partial and GIN indexes, generated columns are only in migrations).

## 3.2 Table → entity → services → endpoints

| Table | Entity file | Written by (service) | Read by (service) | Main endpoints |
|-------|-----------------|-------------------------|-------------------------|-------------------------|
| `users` | `users/entities/user.entity.ts` | `AuthService` (register, login, refresh, logout), `UsersService` (me, password, role, status), seeds | almost every service via relations (`author`, `reviewer`, `actor`), `JwtStrategy` via `getAuthState`, `SearchService.authors`, analytics | `/auth/*`, `/users/*`, `/admin/users/*` |
| `activity_logs` | `activity-logs/entities/activity-log.entity.ts` | `ActivityLogService.record` (called by 10 modules) | `ActivityLogService.list`, `ReviewsService` (REVIEW_STARTED rounds), `CommentsService.editorsOf`, `AnalyticsService.editor` | `/admin/activity-logs` |
| `categories` | `categories/entities/category.entity.ts` | `CategoriesService` | `ArticlesService` (validate id), `AiService.categoryMap` (`ai_label`), `SearchService.facets`, analytics | `/categories` |
| `tags` | `tags/entities/tag.entity.ts` | `TagsService` (`resolve`, `rename`, `remove`) | `ArticleSearch` (filters), `SearchService.facets`, `VersionsService` (slug array), `RelatedService` fallback | `/tags`, `/tags/popular` |
| `article_tags` | join table of `Article.tags` | `TagsService.replaceArticleTags` | everything that loads `relations: ['tags']` | (indirect) |
| `articles` | `articles/entities/article.entity.ts` | `ArticlesService` (content), `WorkflowService` (**status**, timestamps, slug), `VersionsService` (`current_version`), `LikesService`/`CommentsService`/`ViewsService` (counters), `VersionRestoreService` | every module | `/articles*`, `/me/articles`, `/reviews/*` |
| `article_reviews` | `reviews/entities/article-review.entity.ts` | `WorkflowService.apply` (append-only) | `ReviewsService.history`, `CommentsService.editorsOf`, `AnalyticsService.editor` | `/articles/:id/reviews`, `/articles/:id/review` |
| `article_versions` | `versions/entities/article-version.entity.ts` | `VersionsService.snapshot` (append-only; `SNAPSHOT_SQL`) | `VersionsService.list/get`, `snapshotIfChanged`, `VersionRestoreService` | `/articles/:id/versions*` |
| `comments` | `comments/entities/comment.entity.ts` | `CommentsService` | `CommentsService`, analytics | `/articles/:id/comments`, `/articles/:id/feedback`, `/comments/:id*`, `/moderation/comments` |
| `notifications` | `notifications/entities/notification.entity.ts` | `NotificationsService.notify` (from workflow, reviews, comments) | `NotificationsService` | `/notifications*` |
| `article_likes` | `likes/entities/article-like.entity.ts` | `LikesService` | `LikesService.isLiked`, analytics | `/articles/:id/like` |
| `ai_suggestions` | `ai/entities/ai-suggestion.entity.ts` | `AiService.suggest`, `recordAcceptance`, `AiSuggestPortAdapter.recordOnSubmit`, seeds | `AiService.latestFor`, `metrics` | `/articles/:id/ai/*`, `/ai/suggestions/:id`, `/admin/ai/metrics` |
| `article_views` | `analytics/entities/article-view.entity.ts` | `ViewsService.recordView` | `AnalyticsService` (writer/admin) | `/articles/:id/view`, `/analytics/*` |
| `typeorm_migrations` | (TypeORM internal) | migration runner | migration runner | — |

## 3.3 Who may change which column

| Column(s) | Only writer | Enforced by |
|----------------------------------------|--------------------|----------------------------------------|
| `articles.status`, `submitted_at`, `approved_at`, `published_at`, `published_by`, `slug` | `WorkflowService` | no DTO has these fields + `forbidNonWhitelisted`; guarded `WHERE status = :from` |
| `articles.current_version` | `VersionsService` (`SNAPSHOT_SQL`) | single statement bump + insert |
| `articles.view_count` / `like_count` / `comment_count` | Views / Likes / Comments services | raw SQL increments; CHECK `>= 0` |
| `article_versions.*`, `article_reviews.*` | INSERT only | trigger `forbid_append_only_change` |
| `activity_logs.*` | INSERT only | no update/delete code path or endpoint |
| `users.role`, `users.is_active` | `UsersService` (admin endpoints) | `@Roles(ADMIN)`, no self-change, row lock |
| `users.password_hash`, `refresh_token_hash` | `AuthService`, `UsersService` | `select: false` + `@Exclude()` — never serialised |

## 3.4 Enums: SQL ↔ TypeScript

| Postgres enum (migration) | TypeScript enum (`common/enums`) | Values |
|--------------------|-------------------------|-------------------------------------------------------|
| `user_role` | `Role` | `ADMIN, EDITOR, WRITER, READER` |
| `article_status` | `ArticleStatus` | `DRAFT, UNDER_REVIEW, CHANGES_REQUESTED, APPROVED, PUBLISHED, REJECTED` |
| `review_decision` | `ReviewDecision` | `APPROVED, CHANGES_REQUESTED, REJECTED` |
| `comment_type` | `CommentType` | `PUBLIC, EDITORIAL` |
| `comment_state` | `CommentState` | `VISIBLE, HIDDEN, DELETED` |

The frontend repeats these values as string-literal unions in `frontend/src/types/index.ts`, so
a value can be checked by the compiler on both sides.

## 3.5 Indexes and the queries they serve

| Index | Serves |
|-------------------------------------------------------|---------------------------------------------|
| `idx_articles_search` (GIN on `search_vector`) | `@@ websearch_to_tsquery` in `/articles?q=` and facets |
| `idx_articles_status_published (status, published_at DESC)` | public feed, newest/oldest sort |
| `idx_articles_author`, `idx_articles_category` (+ composite variants from `SearchIndexes`) | `/me/articles`, author/category filters, writer analytics |
| `idx_tags_slug_prefix` (`text_pattern_ops`) | tag autocomplete `LIKE 'x%'` |
| `idx_article_tags_tag` | tag filters, related fallback |
| `idx_reviews_article` | review history, editor analytics |
| `idx_comments_article…` | comment thread per article |
| `idx_notifications_unread` (partial `WHERE read_at IS NULL`) | the bell's unread count |
| `idx_views_article_time (article_id, viewed_at)` | view dedupe lookup and analytics LATERAL counts |
| `idx_activity_created`, `_actor`, `_action`, `_entity`, `_entity_action` | admin activity-log filters, REVIEW_STARTED lookups |
| unique `articles.slug`, `categories.slug/name`, `tags.slug`, `users.email` (citext), `(article_id, version_number)`, likes PK | integrity; violations become `409` via the filter |

## 3.6 Column-level mapping (entity property ↔ column)

Generated from the `@Column`, `@PrimaryGeneratedColumn`, `@CreateDateColumn`, `@UpdateDateColumn`, `@DeleteDateColumn`, `@ManyToOne`/`@JoinColumn` and `@ManyToMany` decorators of each entity. Constraints that exist only in SQL (CHECKs, triggers, partial and GIN indexes, the generated `search_vector`) are listed in §2.5 and §3.5.

### `activity_logs` ← `ActivityLog` (modules/activity-logs/entities/activity-log.entity.ts)

| Property | Column | Decorator / options |
|-------------|--------------|--------------------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('increment', { type: 'bigint' })` |
| `actorId` | `actor_id` | `@Column({ name: 'actor_id', type: 'uuid', nullable: true })` |
| `actor` | `actor_id` | `@ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true }) @JoinColumn({ name: 'actor_id' })` |
| `action` | `action` | `@Column({ type: 'varchar', length: 50 })` |
| `entityType` | `entity_type` | `@Column({ name: 'entity_type', type: 'varchar', length: 30 })` |
| `entityId` | `entity_id` | `@Column({ name: 'entity_id', type: 'uuid', nullable: true })` |
| `metadata` | `metadata` | `@Column({ type: 'jsonb', default: () => "'{}'::jsonb" })` |
| `ipHash` | `ip_hash` | `@Column({ name: 'ip_hash', type: 'varchar', length: 64, nullable: true })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |

### `ai_suggestions` ← `AiSuggestion` (modules/ai/entities/ai-suggestion.entity.ts)

| Property | Column | Decorator / options |
|--------------------|---------------------|------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('uuid')` |
| `articleId` | `article_id` | `@Column({ name: 'article_id', type: 'uuid' })` |
| `article` | `article_id` | `@ManyToOne(() => Article, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'article_id' })` |
| `requestedBy` | `requested_by` | `@Column({ name: 'requested_by', type: 'uuid' })` |
| `modelVersion` | `model_version` | `@Column({ name: 'model_version', type: 'varchar', length: 40 })` |
| `suggestedCategory` | `suggested_category` | `@Column({ name: 'suggested_category', type: 'varchar', length: 60 })` |
| `categoryConfidence` | `category_confidence` | `@Column({ name: 'category_confidence', type: 'numeric', precision: 4, scale: 3, transformer: numericTransformer, })` |
| `alternativeCategories` | `alternative_categories` | `@Column({ name: 'alternative_categories', type: 'jsonb', default: [] })` |
| `suggestedTags` | `suggested_tags` | `@Column({ name: 'suggested_tags', type: 'text', array: true, default: [] })` |
| `acceptedCategory` | `accepted_category` | `@Column({ name: 'accepted_category', type: 'boolean', nullable: true })` |
| `acceptedTags` | `accepted_tags` | `@Column({ name: 'accepted_tags', type: 'text', array: true, nullable: true, })` |
| `finalCategoryLabel` | `final_category_label` | `@Column({ name: 'final_category_label', type: 'varchar', length: 60, nullable: true, })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |

### `article_views` ← `ArticleView` (modules/analytics/entities/article-view.entity.ts)

| Property | Column | Decorator / options |
|-------------|--------------|--------------------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('increment', { type: 'bigint' })` |
| `articleId` | `article_id` | `@Column({ name: 'article_id', type: 'uuid' })` |
| `article` | `article_id` | `@ManyToOne(() => Article, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'article_id' })` |
| `viewerId` | `viewer_id` | `@Column({ name: 'viewer_id', type: 'uuid', nullable: true })` |
| `viewer` | `viewer_id` | `@ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true }) @JoinColumn({ name: 'viewer_id' })` |
| `visitorKey` | `visitor_key` | `@Column({ name: 'visitor_key', type: 'varchar', length: 64, nullable: true })` |
| `viewedAt` | `viewed_at` | `@Column({ name: 'viewed_at', type: 'timestamptz', default: () => 'now()' })` |

### `articles` ← `Article` (modules/articles/entities/article.entity.ts)

| Property | Column | Decorator / options |
|----------------|-----------------|--------------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('uuid')` |
| `authorId` | `author_id` | `@Column({ name: 'author_id', type: 'uuid' })` |
| `author` | `author_id` | `@ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'author_id' })` |
| `categoryId` | `category_id` | `@Column({ name: 'category_id', type: 'uuid', nullable: true })` |
| `category` | `category_id` | `@ManyToOne(() => Category, { onDelete: 'RESTRICT', nullable: true }) @JoinColumn({ name: 'category_id' })` |
| `tags` | `(relation)` | `@ManyToMany(() => Tag) @JoinTable({ name: 'article_tags', joinColumn: { name: 'article_id', referencedColumnName: 'id…` |
| `title` | `title` | `@Column({ type: 'varchar', length: 150 })` |
| `slug` | `slug` | `@Column({ type: 'varchar', length: 180, nullable: true, unique: true })` |
| `excerpt` | `excerpt` | `@Column({ type: 'varchar', length: 300, nullable: true })` |
| `bodyHtml` | `body_html` | `@Column({ name: 'body_html', type: 'text', default: '' })` |
| `bodyText` | `body_text` | `@Column({ name: 'body_text', type: 'text', default: '' })` |
| `coverImageUrl` | `cover_image_url` | `@Column({ name: 'cover_image_url', type: 'varchar', length: 255, nullable: true, })` |
| `status` | `status` | `@Column({ type: 'enum', enum: ArticleStatus, enumName: 'article_status', default: ArticleStatus.DRAFT, })` |
| `readingMinutes` | `reading_minutes` | `@Column({ name: 'reading_minutes', type: 'smallint', default: 0 })` |
| `currentVersion` | `current_version` | `@Column({ name: 'current_version', type: 'integer', default: 0 })` |
| `viewCount` | `view_count` | `@Column({ name: 'view_count', type: 'integer', default: 0 })` |
| `likeCount` | `like_count` | `@Column({ name: 'like_count', type: 'integer', default: 0 })` |
| `commentCount` | `comment_count` | `@Column({ name: 'comment_count', type: 'integer', default: 0 })` |
| `submittedAt` | `submitted_at` | `@Column({ name: 'submitted_at', type: 'timestamptz', nullable: true })` |
| `approvedAt` | `approved_at` | `@Column({ name: 'approved_at', type: 'timestamptz', nullable: true })` |
| `publishedAt` | `published_at` | `@Column({ name: 'published_at', type: 'timestamptz', nullable: true })` |
| `publishedBy` | `published_by` | `@Column({ name: 'published_by', type: 'uuid', nullable: true })` |
| `deletedAt` | `deleted_at` | `@DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |
| `updatedAt` | `updated_at` | `@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })` |

### `categories` ← `Category` (modules/categories/entities/category.entity.ts)

| Property | Column | Decorator / options |
|--------------|--------------|-------------------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('uuid')` |
| `name` | `name` | `@Column({ type: 'varchar', length: 60, unique: true })` |
| `slug` | `slug` | `@Column({ type: 'varchar', length: 70, unique: true })` |
| `description` | `description` | `@Column({ type: 'varchar', length: 300, nullable: true })` |
| `aiLabel` | `ai_label` | `@Column({ name: 'ai_label', type: 'varchar', length: 60, nullable: true })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |
| `updatedAt` | `updated_at` | `@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })` |

### `comments` ← `Comment` (modules/comments/entities/comment.entity.ts)

| Property | Column | Decorator / options |
|-------------|--------------|------------------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('uuid')` |
| `articleId` | `article_id` | `@Column({ name: 'article_id', type: 'uuid' })` |
| `article` | `article_id` | `@ManyToOne(() => Article, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'article_id' })` |
| `authorId` | `author_id` | `@Column({ name: 'author_id', type: 'uuid' })` |
| `author` | `author_id` | `@ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'author_id' })` |
| `parentId` | `parent_id` | `@Column({ name: 'parent_id', type: 'uuid', nullable: true })` |
| `type` | `type` | `@Column({ type: 'enum', enum: CommentType, enumName: 'comment_type', default: CommentType.PUBLIC, })` |
| `body` | `body` | `@Column({ type: 'varchar', length: 2000 })` |
| `state` | `state` | `@Column({ type: 'enum', enum: CommentState, enumName: 'comment_state', default: CommentState.VISIBLE, })` |
| `moderatedBy` | `moderated_by` | `@Column({ name: 'moderated_by', type: 'uuid', nullable: true })` |
| `moderator` | `moderated_by` | `@ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true }) @JoinColumn({ name: 'moderated_by' })` |
| `moderatedAt` | `moderated_at` | `@Column({ name: 'moderated_at', type: 'timestamptz', nullable: true })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |
| `updatedAt` | `updated_at` | `@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })` |

### `article_likes` ← `ArticleLike` (modules/likes/entities/article-like.entity.ts)

| Property | Column | Decorator / options |
|-------------|--------------|--------------------------------------------------------------------------|
| `articleId` | `article_id` | `@PrimaryColumn({ name: 'article_id', type: 'uuid' })` |
| `userId` | `user_id` | `@PrimaryColumn({ name: 'user_id', type: 'uuid' })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |

### `notifications` ← `Notification` (modules/notifications/entities/notification.entity.ts)

| Property | Column | Decorator / options |
|-------------|--------------|------------------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('uuid')` |
| `recipientId` | `recipient_id` | `@Column({ name: 'recipient_id', type: 'uuid' })` |
| `recipient` | `recipient_id` | `@ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'recipient_id' })` |
| `type` | `type` | `@Column({ type: 'varchar', length: 40 })` |
| `title` | `title` | `@Column({ type: 'varchar', length: 140 })` |
| `link` | `link` | `@Column({ type: 'varchar', length: 255, nullable: true })` |
| `articleId` | `article_id` | `@Column({ name: 'article_id', type: 'uuid', nullable: true })` |
| `article` | `article_id` | `@ManyToOne(() => Article, { onDelete: 'CASCADE', nullable: true }) @JoinColumn({ name: 'article_id' })` |
| `readAt` | `read_at` | `@Column({ name: 'read_at', type: 'timestamptz', nullable: true })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |

### `article_reviews` ← `ArticleReview` (modules/reviews/entities/article-review.entity.ts)

| Property | Column | Decorator / options |
|---------------|----------------|---------------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('uuid')` |
| `articleId` | `article_id` | `@Column({ name: 'article_id', type: 'uuid' })` |
| `article` | `article_id` | `@ManyToOne(() => Article, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'article_id' })` |
| `reviewerId` | `reviewer_id` | `@Column({ name: 'reviewer_id', type: 'uuid' })` |
| `reviewer` | `reviewer_id` | `@ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'reviewer_id' })` |
| `versionNumber` | `version_number` | `@Column({ name: 'version_number', type: 'integer' })` |
| `decision` | `decision` | `@Column({ type: 'enum', enum: ReviewDecision, enumName: 'review_decision', })` |
| `feedback` | `feedback` | `@Column({ type: 'text', nullable: true })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |

### `tags` ← `Tag` (modules/tags/entities/tag.entity.ts)

| Property | Column | Decorator / options |
|-------------|--------------|--------------------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('uuid')` |
| `name` | `name` | `@Column({ type: 'varchar', length: 40 })` |
| `slug` | `slug` | `@Column({ type: 'varchar', length: 50, unique: true })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |

### `users` ← `User` (modules/users/entities/user.entity.ts)

| Property | Column | Decorator / options |
|-----------------|-------------------|-----------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('uuid')` |
| `name` | `name` | `@Column({ type: 'varchar', length: 80 })` |
| `email` | `email` | `@Column({ type: 'citext', unique: true })` |
| `passwordHash` | `password_hash` | `@Column({ name: 'password_hash', type: 'varchar', length: 100, select: false, })` **@Exclude** |
| `role` | `role` | `@Column({ type: 'enum', enum: Role, enumName: 'user_role', default: Role.READER, })` |
| `bio` | `bio` | `@Column({ type: 'varchar', length: 300, nullable: true })` |
| `avatarUrl` | `avatar_url` | `@Column({ name: 'avatar_url', type: 'varchar', length: 255, nullable: true })` |
| `isActive` | `is_active` | `@Column({ name: 'is_active', type: 'boolean', default: true })` |
| `refreshTokenHash` | `refresh_token_hash` | `@Column({ name: 'refresh_token_hash', type: 'varchar', length: 100, nullable: true, select: false, })` **@Exclude** |
| `lastLoginAt` | `last_login_at` | `@Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |
| `updatedAt` | `updated_at` | `@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })` |

### `article_versions` ← `ArticleVersion` (modules/versions/entities/article-version.entity.ts)

| Property | Column | Decorator / options |
|---------------|----------------|---------------------------------------------------------------------|
| `id` | `id` | `@PrimaryGeneratedColumn('uuid')` |
| `articleId` | `article_id` | `@Column({ name: 'article_id', type: 'uuid' })` |
| `article` | `article_id` | `@ManyToOne(() => Article, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'article_id' })` |
| `versionNumber` | `version_number` | `@Column({ name: 'version_number', type: 'integer' })` |
| `title` | `title` | `@Column({ type: 'varchar', length: 150 })` |
| `excerpt` | `excerpt` | `@Column({ type: 'varchar', length: 300, nullable: true })` |
| `bodyHtml` | `body_html` | `@Column({ name: 'body_html', type: 'text', default: '' })` |
| `categoryId` | `category_id` | `@Column({ name: 'category_id', type: 'uuid', nullable: true })` |
| `category` | `category_id` | `@ManyToOne(() => Category, { onDelete: 'SET NULL', nullable: true }) @JoinColumn({ name: 'category_id' })` |
| `tagSlugs` | `tag_slugs` | `@Column({ name: 'tag_slugs', type: 'text', array: true, default: '{}' })` |
| `statusAtSave` | `status_at_save` | `@Column({ name: 'status_at_save', type: 'enum', enum: ArticleStatus, enumName: 'article_status', })` |
| `reason` | `reason` | `@Column({ type: 'varchar', length: 40 })` |
| `restoredFrom` | `restored_from` | `@Column({ name: 'restored_from', type: 'integer', nullable: true })` |
| `createdBy` | `created_by` | `@Column({ name: 'created_by', type: 'uuid' })` |
| `creator` | `created_by` | `@ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'created_by' })` |
| `createdAt` | `created_at` | `@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })` |


# 4. The AI Service (FastAPI + scikit-learn)

![AI flow](../report/diagrams/09-ai-flow.png)

## 4.1 Role and boundaries

`ai-service/` is a separate Python process on port **8000**. It has **no database access** and
no knowledge of users, roles or statuses; it only receives text and returns suggestions. The
backend is its only client. Everything it returns is advice: the writer must click to apply a
category or tag (AGENTS rule 3), and no review or publish path depends on it being up.

| File | Purpose | Imported by |
|--------------------------|------------------------------------------|--------------------------------|
| `app/main.py` | FastAPI app, Pydantic schemas, token check, lifespan, 4 endpoints | `uvicorn app.main:app`, `tests/conftest.py` |
| `app/model.py` | `CategoryModel` (wraps the joblib pipeline), `load_model`, `load_tag_df`, `ModelNotFoundError` | `main.py`, `training/train.py` (file-name constants) |
| `app/text.py` | `combine(title, text)` (title repeated once for weight), `tag_terms` (uni-/bi-grams that never cross punctuation or stop words) | `model.py`, `similarity.py`, `tags.py` |
| `app/tags.py` | `TagExtractor` (TF-IDF tag suggestion), `slugify`, `lemma`, `display`, `is_valid_term` | `main.py`, tests |
| `app/similarity.py` | `SimilarityIndex` (in-memory TF-IDF cosine index of published articles), `IndexedArticle` | `main.py`, tests |
| `training/corpus.py` | dataset loading (`load_folder`, `load_default`), `split()` (stratified 80/20, seed 42), paths | `train.py`, `evaluate.py`, tests |
| `training/download_data.py` | downloads the BBC News dataset **only** with `--accept-licence`; size-capped zip extraction into `data/bbc/` | run by hand |
| `training/train.py` | grid search, calibration, threshold choice, writes `models/*` | run by hand; `tests/conftest.py` |
| `training/evaluate.py` | baselines comparison, confusion matrix, writes `reports/evaluation.md`, `metrics.csv`, `confusion_matrix.png` | run by hand |
| `models/metadata.json` | model version, dataset, params, CV score, test accuracy, calibration, threshold (tracked) | `model.py` |
| `models/classifier.joblib`, `tag_df.joblib` | trained artefacts — **git-ignored**; produced by `train.py` | `model.py` |
| `data/sample/` | 80 small tracked sample articles (16 per label) so tests and a first run work without the BBC data | `corpus.py`, tests |

## 4.2 Startup and the token check

```python
# ai-service/app/main.py:120-137
@asynccontextmanager
async def lifespan(app: FastAPI):
    model_dir = Path(os.environ.get("MODEL_DIR", DEFAULT_MODEL_DIR))
    app.state.model = load_model(model_dir)      # raises ModelNotFoundError: "run training/train.py"
    n, df = load_tag_df(model_dir)
    app.state.tags = TagExtractor(n, df)
    app.state.index = SimilarityIndex()           # empty until the API calls /reindex
    if not os.environ.get("AI_SERVICE_TOKEN"):
        log.warning("AI_SERVICE_TOKEN is not set: every protected endpoint will answer 401.")
    yield

def require_token(x_internal_token: Annotated[str | None, Header()] = None) -> None:
    expected = os.environ.get("AI_SERVICE_TOKEN", "")
    given = x_internal_token or ""
    if not expected or not hmac.compare_digest(given.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing or invalid internal token")
```

`_load_dotenv` (`main.py:30`) reads `ai-service/.env` without overriding real environment
variables. `require_token` is attached as a dependency (`protected = [Depends(require_token)]`)
to every endpoint except `/health`; `hmac.compare_digest` is constant-time; an **unset** token
refuses everything (fail closed). FastAPI resolves dependencies before parsing the body, so an
unauthenticated caller cannot even probe validation errors (tested by
`test_auth_checked_before_body_validation`). `/docs`, `/redoc` and `/openapi.json` are disabled
when `AI_ENV=production`.

## 4.3 Endpoints (the contract with `AiClient`)

| Endpoint | Request | Response | Backend caller |
|----------|------------------------------|------------------------------|------------------------------|
| `GET /health` (public) | — | `{status: "ok", model_version, recommended_threshold}` | `AiClient.health` ← `HealthController`, `AiService.metrics` |
| `POST /classify` | `{title ≤ 300, text ≤ 100 000}` (at least one non-blank) | `{model_version, category: {label, confidence}, alternatives: [3 × {label, confidence}], tags: [≤ 5]}` | `AiClient.classify` ← `AiService.suggest`, `AiSuggestPortAdapter.classifyOnSubmit` |
| `POST /related` | `{title, text, article_id?, k 1–20 (default 4)}` | `{items: [{article_id, score}]}` | `AiClient.related` ← `RelatedService.forPublished`, `AiService.suggest` |
| `POST /reindex` | `{articles: [{id, title, text, tags[≤ 50]}] (≤ 20 000), full: bool}` | `{indexed: n}` | `AiClient.reindex` ← `AiIndexerService` (startup full, after publish upsert) |

Pydantic enforces every limit (`Field(max_length=…)`, `ge/le`) and returns FastAPI's `422` on
violation; the backend's `AiClient` treats any non-2xx as an `AiServiceError('http')`.

## 4.4 Category classifier

**Model.** A scikit-learn `Pipeline([("tfidf", TfidfVectorizer(sublinear_tf=True,
stop_words="english", ngram_range)), ("clf", LogisticRegression(max_iter=2000, C))])`
(`train.py:70-75`), wrapped in `CalibratedClassifierCV(method="sigmoid", cv=5,
ensemble=False)` so that `predict_proba` gives *calibrated* confidences.

**Prediction** (`model.py: CategoryModel.predict`): `combine(title, text)` → `predict_proba` →
all labels sorted by probability (they sum to 1). `/classify` returns the top label as
`category`, the next three as `alternatives`, both rounded to 4 decimals.

**Labels.** The model predicts the five BBC labels `business, entertainment, politics, sport,
tech`. Sonder's categories carry an `ai_label` column; `AiService` maps the predicted label to
the category with that `ai_label` (and marks the suggestion `lowConfidence` when the top
confidence is below `AI_LOW_CONFIDENCE`, default 0.65).

**Training** (`train.py: train()`):

1. `corpus.split()` — stratified 80/20 split with `random_state=42`;
2. `GridSearchCV` over `C ∈ {1, 10, 100}` and `ngram_range ∈ {(1,1), (1,2)}`, 5-fold
   stratified CV, scoring macro-F1;
3. `confidence_analysis` — out-of-fold probabilities on the *training* split before and after
   calibration, the expected calibration error (ECE, 10 bins), and a threshold table on a
   0.30–0.90 grid; `choose_threshold` picks the **smallest** threshold whose kept suggestions are
   ≥ 99 % accurate (fallback 0.45);
4. refit the best pipeline with calibration on the whole training split; score once on the
   held-out test split;
5. write `classifier.joblib`, `tag_df.joblib` (term document frequencies for tag IDF) and
   `metadata.json`.

Current trained model (`models/metadata.json`): version `tfidf-lr-cal-2026.12`, BBC News
2 225 documents (1 780 train / 445 test), best params `C = 10`, unigrams; CV macro-F1 0.9841;
**test accuracy 0.9888, macro-F1 0.9884**; ECE out-of-fold 0.1125 → 0.0118 after calibration;
recommended threshold **0.65** — the same number used as the backend default.

**Evaluation** (`evaluate.py`) re-uses the same split and compares the chosen model with a
majority-class baseline, Multinomial Naive Bayes and a Linear SVM on identical TF-IDF features,
saves the confusion matrix and the most indicative terms per class, and writes
`reports/evaluation.md` + `metrics.csv`.

## 4.5 Tag suggestion (`app/tags.py`)

`TagExtractor.suggest(title, text)` returns up to five display-cased tags:

1. `tag_terms` builds unigrams and **adjacent** bigrams, never across punctuation or stop words;
2. singular/plural forms are merged with a small `lemma()` ("robots" → "robot");
3. noise filters (`is_valid_term`): numbers, month names, terms < 3 characters and a list of
   generic/reporting words ("says", "told", "year", "people" …) are dropped; a bigram must occur
   twice, be in the title, or already be a tag;
4. score = `(1 + ln tf) × idf`, where `idf = ln((1+N)/(1+df)) + 1` uses the training corpus
   *plus* the published platform articles; × 1.5 if the term is in the title, × 1.3 for bigrams;
5. terms that match an **existing platform tag** (`set_platform`, refreshed on every
   `/reindex`) come first so the vocabulary converges; then de-duplication rules stop
   overlapping tags ("machine learning" excludes "learning models").

## 4.6 Related articles (`app/similarity.py`)

`SimilarityIndex` holds `IndexedArticle(id, title, text, tags)` for every published article.
Each `update()` (upsert, or replace when `full=True`) rebuilds a unigram TF-IDF matrix
(L2-normalised rows) and swaps it in under a lock, so readers always see a consistent snapshot.
`related()` vectorises the query, computes cosine scores with one sparse matrix product,
sorts, skips the article itself (`exclude_id`) and stops at `MIN_SCORE = 0.10` or `k` results.
The index lives **in memory**: after an AI restart it is empty until the API re-sends
documents — which is exactly why the backend runs `scheduleStartupReindex()` with retries, and
why `RelatedService` has a database fallback.

## 4.7 How the backend uses it, and every fallback

| Situation | Backend behaviour | User sees |
|-------------------------|--------------------------------------|--------------------------------------|
| Writer clicks **Suggest** and AI is up | `AiService.suggest` stores an `ai_suggestions` row and returns category (mapped to a real category), alternatives, tags, related | `AiPanel` with Apply buttons and a confidence note |
| AI down / timeout (3 s) / bad token / bad JSON | `AiServiceError` → `503 AI_UNAVAILABLE` | "Suggestions aren't available right now. Keep writing; …" — editing continues |
| Writer **submits** and AI is down | `classifyOnSubmit` returns `null`; submit proceeds | nothing — submit never depends on AI |
| Reader opens an article, AI up | `/related` ids, filtered to still-published articles | "Related" list, `source: 'ai'` |
| AI down or index empty | `fallbackIds`: shared tags → same category → newest | "Related" list, `source: 'fallback'` |
| Article published | after commit, `reindexOneInBackground` (errors only logged) | — |
| API restarts | `scheduleStartupReindex` full reindex with retries 0/5/15/45 s | — |
| `/health` | AI reported as `down`, API still `200` | admin can see the status |

## 4.8 Tests (`pytest`, `ai-service/tests/`)

`conftest.py` trains a small model on the bundled sample corpus into a temporary folder
(session fixture), so tests never touch `models/` or need the BBC data; `client` starts a
`TestClient` with `MODEL_DIR` and `AI_SERVICE_TOKEN` set, which runs the lifespan with a fresh
empty index per test.

* `test_api.py` (18 tests): `/health` is public; every protected endpoint needs the token; auth
  before validation; unset token refuses all; classify shape, probabilities sum to 1,
  honest low confidence on nonsense input, input limits; related excludes self, honours `k` and
  `MIN_SCORE`; reindex upsert vs full; string ids round-trip; reindexed tags preferred; missing
  model → clear error; docs disabled in production.
* `test_similarity_and_training.py`: concurrency safety of the index under parallel
  update/read, metadata contents, stratified reproducible split, threshold choice, ECE table,
  saved model is calibrated.
* `test_tags.py`: term filters, lemma/slug/display, cap of 5, preference for existing tags,
  reporting verbs, bigram rules, the demo article (`demo_article.py`), plural merging.

# 5. The Frontend (React 19 + Vite)

## 5.1 Boot sequence

```text
index.html  ─►  src/main.tsx  ─►  src/App.tsx  ─►  Root providers  ─►  routes/AppRoutes.tsx
```

1. `main.tsx` imports `styles/global.css` **first** (so component CSS imported later can
   override it), then `createRoot(#root).render(<StrictMode><App/></StrictMode>)`.
2. `App.tsx` creates a **data router** — `createBrowserRouter([{ path: '*', element: <Root/> }])`
   — instead of `<BrowserRouter>`, because the editor's "leave without saving?" prompt needs
   `useBlocker`, which only works with a data router. The routes themselves stay declarative in
   `<AppRoutes>` under that single splat route.
3. `Root` nests the providers in this order (outer first):
   `ThemeProvider → ToastProvider → AuthProvider → NotificationProvider → AppRoutes`.
   The order matters: `NotificationProvider` calls `useAuth()` (it polls only for a logged-in
   user), and `AuthProvider` calls `useNavigate()` (so it must be inside the router).

## 5.2 Routing, guards and lazy loading

![Navigation](../report/diagrams/07-frontend-navigation.png)

`routes/AppRoutes.tsx` declares every screen. `/login` and `/register` are wrapped in
`GuestOnlyRoute`; everything else is inside `<AppShell/>` (top bar + left rail + centre
`<Outlet/>` + right rail).

| Path | Page component | Guard |
|----------------------------------------------|-----------------------------------------|--------------|
| `/` | `pages/public/HomePage` | public |
| `/search` | `public/SearchPage` | public |
| `/article/:slug` | `public/ArticlePage` | public |
| `/category/:slug`, `/tag/:slug` | `public/TopicPages` (`CategoryPage`, `TagPage`) | public |
| `/author/:id` | `public/AuthorPage` | public |
| `/notifications`, `/settings/profile`, `/library` (placeholder) | `account/NotificationsPage`\*, `account/ProfileSettingsPage`\* | logged-in |
| `/me/stories`, `/me/stats`\*, `/write/:id?`\* | `writer/MyStoriesPage`, `WriterStatsPage`, `ArticleEditorPage` | WRITER, ADMIN |
| `/write/:id/versions`\* | `writer/VersionHistoryPage` | WRITER, EDITOR, ADMIN |
| `/editor/queue`, `/editor/review/:id`\*, `/editor/publish`\*, `/editor/moderation`\*, `/editor/stats`\* | `editor/*` | EDITOR, ADMIN |
| `/admin`\*, `/admin/users`\*, `/admin/activity`\*, `/admin/taxonomy`\*, `/admin/ai`\*, `/admin/settings` (placeholder) | `admin/*` | ADMIN |
| `*` | `public/NotFoundPage` | — |

\* = loaded with `React.lazy(() => import(...))`: TipTap (editor) and Recharts (dashboards) are
large, so readers never download them; `AppShell` wraps the `<Outlet/>` in `<Suspense
fallback={<PageLoader/>}>`. `write/:id?` is **one** route with an optional segment so that the
URL change `/write → /write/<id>` after the first save keeps the editor mounted.

```tsx
// frontend/src/routes/ProtectedRoute.tsx:13-20
export function ProtectedRoute({ roles, children }: { roles?: Role[]; children?: ReactNode }) {
  const { status, user } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <PageLoader />;     // wait for the silent refresh
  if (!user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  if (roles && !roles.includes(user.role)) return <ForbiddenPage />;
  return children ?? <Outlet />;
}
```

The comment above it says it plainly: *the server still enforces every permission; this only
decides what to render*. `GuestOnlyRoute` sends a signed-in user to `landingFor(role, next)`.
`routes/landing.ts` defines `ROLE_LANDING` (READER `/`, WRITER `/me/stories`, EDITOR
`/editor/queue`, ADMIN `/admin`) and `safeNext()`, which accepts only same-origin,
path-absolute `?next=` values (no `//host`, no `/\host`, no control characters, not the auth
pages) — preventing an open redirect. `routes/navigation.ts` builds the left-rail groups
(`reader`, `writer` "Writing", `editor` "Editorial", `admin` "Admin") from the user's role; it
is consumed by `LeftRail`, `MobileDrawer` and `AvatarMenu`.

## 5.3 The API layer (`src/api/`)

Rule from AGENTS.md: *components never call axios directly*; every HTTP call goes through a
typed function in `src/api/`.

**`tokenStore.ts`** keeps the access token in a module variable — **memory only**, never
`localStorage`, so an XSS bug cannot read a stored token, and a reload restores the session from
the httpOnly cookie.

**`client.ts`** creates the single axios instance: `baseURL = VITE_API_URL || '/api/v1'`
(the relative URL goes through the Vite proxy in development, so cookies are same-origin),
`withCredentials: true`, JSON headers. It adds two interceptors and the refresh logic:

```ts
// frontend/src/api/client.ts:42-61 — single-flight refresh
export function refreshSession(): Promise<LoginResponse> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const res = await api.post('/auth/refresh', undefined, { skipAuthRefresh: true });
      setAccessToken(res.data.accessToken);
      const user = res.data.user ?? (await api.get('/auth/me', { skipAuthRefresh: true })).data;
      handlers.onRefreshed?.(user);
      return { accessToken: res.data.accessToken, user };
    })().finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}
```

```ts
// frontend/src/api/client.ts:85-116 — attach token, retry once after a 401
api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token && !config.headers.has('Authorization')) config.headers.set('Authorization', `Bearer ${token}`);
  return config;
});
api.interceptors.response.use((r) => r, async (error: AxiosError) => {
  const original = error.config;
  if (error.response?.status !== 401 || !original || original.skipAuthRefresh || original._retried) throw error;
  original._retried = true;
  let token: string;
  try { token = await refreshForRetry(); } catch { throw error; }   // onSessionExpired already fired
  original.headers.set('Authorization', `Bearer ${token}`);
  return api.request(original);
});
```

Why single-flight matters: the backend **rotates** the refresh token on every use. If three
requests fail with 401 at the same time and each called `/auth/refresh`, the second and third
would present an already-rotated token and be rejected — logging the user out. Sharing one
promise means one refresh, and all three requests are retried with the new token.
`refreshForRetry` additionally calls `onSessionExpired` **once** when the refresh fails.
`skipAuthRefresh` is set on `/auth/login`, `/auth/register`, `/auth/logout`, `/auth/refresh`
so those can never loop.

**`errors.ts`** turns any thrown axios error into UI text: `getStatus`, `getErrorCode`
(the server's `error` field, e.g. `ARTICLE_LOCKED`), `getErrorMessage(err, fallback)` (network
failure → "Couldn't reach Sonder…", else the server's human `message`, 429 → rate-limit text,
else the fallback) and `getFieldErrors(err)` (maps `details[]` to `{ field: message }` for
forms).

Each remaining file is a list of thin functions, one per endpoint:

| File | Functions → endpoints |
|--------------------|--------------------------------------------------------------------------------|
| `auth.ts` | `login` → `POST /auth/login`; `register` → `POST /auth/register`; `logout` → `POST /auth/logout`; `me` → `GET /auth/me` |
| `users.ts` | `updateProfile` → `PATCH /users/me`; `changePassword` → `PATCH /users/me/password`; `getUserProfile` → `GET /users/:id/profile` |
| `articles.ts` | `listArticles` → `GET /articles`; `getArticleBySlug` → `GET /articles/slug/:slug`; `getArticle` → `GET /articles/:id`; `listMyArticles` → `GET /me/articles`; `createArticle` → `POST /articles`; `updateArticle` → `PATCH /articles/:id`; `deleteArticle` → `DELETE /articles/:id`; `uploadCover` → `POST /articles/:id/cover` (multipart); `likeArticle` / `unlikeArticle` → `POST/DELETE /articles/:id/like`; helpers `clean`, `articleListParams` |
| `reviews.ts` | `submitArticle` → `POST /articles/:id/submit`; `getReviewQueue` → `GET /reviews/queue`; `startReview` → `POST /articles/:id/review/start`; `reviewArticle` → `POST /articles/:id/review`; `listReviews` → `GET /articles/:id/reviews`; `getPublishQueue` → `GET /reviews/publish-queue`; `publishArticle` → `POST /articles/:id/publish` |
| `versions.ts` | `listVersions`, `getVersion`, `restoreVersion` → `/articles/:id/versions[/:n[/restore]]` |
| `comments.ts` | `listComments`, `postComment`, `listFeedback`, `postFeedback`, `deleteComment`, `moderateComment`, `listModerationComments` |
| `notifications.ts` | `listNotifications`, `getUnreadCount`, `markNotificationRead`, `markAllNotificationsRead` |
| `ai.ts` | `suggestForArticle` → `POST /articles/:id/ai/suggest`; `recordSuggestionUse` → `PATCH /ai/suggestions/:id`; `getLatestSuggestion` → `GET /articles/:id/ai/latest`; `getRelatedArticles` → `GET /articles/:id/related`; `getAiMetrics` (+ `toAiMetrics` mapper) → `GET /admin/ai/metrics` |
| `search.ts` | `searchArticles` → `GET /articles?q…`; `getSearchFacets` → `GET /search/facets`; `searchAuthors` → `GET /authors` |
| `categories.ts` | `listCategories`, `createCategory`, `updateCategory`, `deleteCategory` |
| `tags.ts` | `searchTags` → `GET /tags?q`; `listPopularTags`; `renameTag`; `deleteTag` |
| `analytics.ts` | `recordArticleView` → `POST /articles/:id/view`; `getWriterAnalytics`, `getEditorAnalytics`, `getAdminAnalytics` |
| `admin.ts` | `listUsers`, `changeUserRole`, `changeUserStatus`, `listActivityLogs`, `listActivityActions` |

All ids are passed through `encodeURIComponent`; list functions accept an `AbortSignal` so a
page can cancel a stale request when filters change.

## 5.4 Contexts

| Context (value file / provider) | State | Consumed by |
|----------------------------|------------------------------------|------------------------------------|
| `context/auth.ts` + `AuthProvider.tsx` | `user`, `status: 'loading'\|'authenticated'\|'anonymous'`, `login`, `register`, `logout`, `updateUser` | `ProtectedRoute`, `GuestOnlyRoute`, `TopBar`, `AvatarMenu`, `LeftRail`, `NotificationProvider`, `LikeButton`, `CommentsSection`, pages |
| `context/notifications.ts` + `NotificationProvider.tsx` | `unreadCount`, `refresh`, `markRead`, `markAllRead` | `NotificationBell`, `NotificationsPage` |
| `context/theme.ts` + `ThemeProvider.tsx` | `theme: 'light'\|'dark'`, `setTheme`, `toggleTheme` | `AvatarMenu` theme switch, chart theme |
| `components/ui/toast-context.ts` + `Toast.tsx` | `showToast` | pages after actions ("Submitted for review") |

**AuthProvider** (`AuthProvider.tsx`): on mount it registers `setSessionHandlers({ onRefreshed,
onSessionExpired })` with the API client, then calls `refreshSession()` once — this is the
**silent login** on page load. While it runs, `status` is `'loading'` and guards show a loader.
`onSessionExpired` clears the user and navigates to `/login?next=<current>&reason=expired`
(unless already on an auth page). `register()` calls the API and then `login()`, so a new
account lands signed in.

**NotificationProvider** polls `GET /notifications/unread-count` every 30 s **only while the tab
is visible** (`visibilitychange` stops/starts the timer; window focus triggers an immediate
fetch). The count is tagged with the user id it belongs to, so a stale count never shows after
switching accounts; an in-flight flag prevents overlapping polls.

**ThemeProvider** follows the OS `prefers-color-scheme` until the user picks a theme, stores the
choice in `localStorage` (theme only — never tokens) and sets `<html data-theme>`, which
`styles/tokens.css` uses to switch the CSS custom properties.

## 5.5 Hooks, lib and styles

| Hooks | Purpose |
|----------------------------|------------------------------------------------------------------------|
| `useDebounce(value, 300)` | delays search-as-you-type (tag input, author filter, search field) |
| `useFocusTrap` | keeps keyboard focus inside dialogs and the mobile drawer (`ConfirmDialog`, `FeedbackDialog`, `MobileDrawer`) |
| `useMediaQuery` | `AppShell` switches to the drawer layout on narrow screens |
| `useNow(30 s)` | re-renders relative times ("3 min ago") |
| `useRange` / `useRangeData` | analytics range kept in the URL (`?range=30d`) and the fetch with abort + retry, for all three dashboards |
| `useSlashShortcut` | `/` focuses the search field unless the user is typing |

`src/lib/` holds **pure** functions (all unit-tested) so components stay thin: `articles.ts`
(status labels and help, `isEditable`, `mediaUrl`, `countWords`, `normalizeTag`,
`validateCover` — 5 MB, JPG/PNG/WebP), `search.ts` (URL ↔ `SearchState`
`parseSearchParams`/`toSearchParams`, `toArticleQuery`, `toFacetQuery`, active filter chips,
`parseHighlight` for `«»` markers), `ai.ts` (`suggestBlocker`, `acceptancePayload`, percent
text), `reviews.ts` (`waitingTime`, `sortProblems`, `noDecisionReason`), `versions.ts`
(`diffWords` from the `diff` package, `restoreCheck`), `comments.ts`, `notifications.ts`
(`safeNotificationLink` — only internal paths), `activity.ts` (human phrases for every
activity action, filters ↔ URL), `analytics.ts` (number/period formatting, sort helpers),
`format.ts`, `validation.ts` (client-side mirrors of the email and password rules).

`src/types/index.ts` is the shared TypeScript model of every API DTO (`UserDto`,
`ArticleDetail`, `ArticleSummary`, `Paginated<T>`, `ApiErrorBody`, `AiSuggestion`, analytics
DTOs, enums as string unions).

`styles/tokens.css` defines every colour, spacing, type and radius token for light and dark
themes (DESIGN.md: green rails, neutral centre, pale green only for selection/focus/primary);
`global.css` holds resets, typography and layout primitives; `table.css` the shared table
style. Each component imports its own `*.css` next to it and uses only `var(--token)` values.

## 5.6 Layout components

* `AppShell` — grid of `TopBar`, `LeftRail` (role navigation from `navigation.ts`), centre
  `<Suspense><Outlet/></Suspense>`, and `RightRail`. On small screens the left rail becomes
  `MobileDrawer`. It provides `RightRailTargetContext` with the right rail's DOM node.
* `RightRailContent` — a page renders `<RightRailContent>…</RightRailContent>` and it is
  **portalled** (`createPortal`) into the right rail; that is how the editor puts the AI panel
  and the article page puts "Related stories" into the green side rail.
* `TopBar` — logo, `SearchField` (navigates to `/search?q=`), `NotificationBell`, `AvatarMenu`.
* `NotificationBell` — shows `unreadCount` from context, opens a panel that loads the latest
  notifications (`listNotifications`), marks one read and navigates to its `safeNotificationLink`.

## 5.7 Pages and the components they use

**Public.** `HomePage` (`ArticleFeed` → `listArticles`, `FeedItem`; right rail `PopularTags` →
`listPopularTags`); `ArticlePage` (`getArticleBySlug`, `ArticleBody` renders the
server-sanitised HTML, `CoverImage`, `LikeButton`, `CommentsSection`, `RelatedStories` →
`getRelatedArticles`, and a once-per-mount `recordArticleView`); `SearchPage`
(`SearchFilters`, `AuthorFilter`, `Highlight`, `Pagination`; URL is the state);
`TopicPages` (category/tag feeds via `listArticles`), `AuthorPage` (`getUserProfile` + feed);
`LoginPage`, `RegisterPage` (`useAuth().login/register`, `getFieldErrors`, client validation
from `lib/validation`); `ForbiddenPage`, `NotFoundPage`, `PlaceholderPage`.

**Writer.** `MyStoriesPage` (tabs by status → `listMyArticles`, `StatusBadge`, delete with
`ConfirmDialog`); `ArticleEditorPage` (the largest file, see trace 6.2: `RichTextEditor` on
TipTap `StarterKit` + `Link` + `Image` + `Placeholder`, `TagInput` → `searchTags`,
cover upload, autosave, `LeaveGuard`, `AiSuggestionPanel`, `FeedbackThread`, `ReviewTimeline`,
submit dialog); `VersionHistoryPage` (`listVersions`, `getVersion`, `VersionDiff`,
`restoreVersion`); `WriterStatsPage` (`getWriterAnalytics`, `LineChart`, `StatFigure`,
`RangeSwitch`, sortable table).

**Editor.** `ReviewQueuePage` (`getReviewQueue`, waiting time, "Reviewing: name");
`ReviewWorkspacePage` (`getArticle`, `startReview` on open, `ReviewActions` with
`FeedbackDialog`, `ReviewTimeline` ← `listReviews`, `AiContextNote` ← `getLatestSuggestion`,
`FeedbackThread`); `PublishQueuePage` (`getPublishQueue`, `publishArticle`); `ModerationPage`
(`listModerationComments`, `moderateComment`, `deleteComment`); `EditorStatsPage`
(`getEditorAnalytics`, `GroupedBarChart`).

**Admin.** `AdminDashboardPage` (`getAdminAnalytics`, `LineChart`, `BarChart`); `UsersPage`
(`listUsers`, `changeUserRole`, `changeUserStatus` with confirmation); `ActivityLogsPage`
(`listActivityLogs`, `ActionFilter` ← `listActivityActions`, `ActorFilter`, URL filters from
`lib/activity`); `TaxonomyPage` (categories CRUD + tag rename/delete); `AiMetricsPage`
(`getAiMetrics`).

**Account.** `NotificationsPage` (full list, mark read / all read via context);
`ProfileSettingsPage` (`updateProfile`, `changePassword`, `useAuth().updateUser`).

**Charts** (`components/charts/`) wrap Recharts with the theme colours from `chartTheme.ts`;
every chart has a `ChartTableFallback` (the same numbers as an accessible table) so data is
never conveyed by colour or graphics alone.

## 5.8 Frontend tests

Vitest + Testing Library in jsdom (`vite.config.ts → test`, `src/test/setup.ts`), with
`vitest-axe` accessibility checks (`src/test/axe.ts`), shared fixtures (`src/test/fixtures.ts`)
and a `renderWithProviders` helper (`src/test/utils.tsx`). API modules are mocked with
`vi.mock('../../api/…')`. Notable suites: `client.test.ts` (single-flight refresh, one retry,
session-expired once), `AuthProvider.test.tsx`, `NotificationProvider.test.tsx` (polling and
visibility), `ProtectedRoute.test.tsx`, `ArticleEditorPage.test.tsx` (autosave, 422 problems,
locked states), `AiSuggestionPanel.test.tsx` (unavailable state, apply, acceptance record),
`ReviewWorkspacePage.test.tsx`, `SearchPage.test.tsx`, `CommentsSection.test.tsx`, and the
pure `lib/*.test.ts`.

## 5.9 Screen → API function → endpoint matrix

Generated from the `import … from '…/api/…'` statements of every page, component and provider, and from the axios call inside each API function. `:id` stands for any interpolated value. It answers "which endpoints does this screen hit?" — the reverse question is answered by §2.26.

| File | API function → endpoint |
|--------------------------------------------|--------------------------------------------------------|
| `components/admin/ActorFilter.tsx` | `listUsers` → `GET /admin/users` |
| `components/ai/AiContextNote.tsx` | `getLatestSuggestion` → `GET /articles/:id/ai/latest` |
| `components/ai/AiSuggestionPanel.tsx` | `recordSuggestionUse` → `PATCH /ai/suggestions/:id`<br>`suggestForArticle` → `POST /articles/:id/ai/suggest` |
| `components/ai/RelatedStories.tsx` | `getRelatedArticles` → `GET /articles/:id/related` |
| `components/articles/ArticleFeed.tsx` | `listArticles` → `GET /articles` |
| `components/articles/LikeButton.tsx` | `likeArticle` → `POST /articles/:id/like`<br>`unlikeArticle` → `DELETE /articles/:id/like` |
| `components/articles/PopularTags.tsx` | `listPopularTags` → `GET /tags/popular` |
| `components/articles/TagInput.tsx` | `searchTags` → `GET /tags` |
| `components/comments/CommentsSection.tsx` | `deleteComment` → `DELETE /comments/:id`<br>`listComments` → `GET /articles/:id/comments`<br>`moderateComment` → `PATCH /comments/:id/moderate`<br>`postComment` → `POST /articles/:id/comments` |
| `components/comments/FeedbackThread.tsx` | `listFeedback` → `GET /articles/:id/feedback`<br>`postFeedback` → `POST /articles/:id/feedback` |
| `components/notifications/NotificationBell.tsx` | `listNotifications` → `GET /notifications` |
| `components/search/AuthorFilter.tsx` | `searchAuthors` → `GET /authors` |
| `context/AuthProvider.tsx` | `login` → `POST /auth/login`<br>`register` → `POST /auth/register`<br>`logout` → `POST /auth/logout`<br>`refreshSession` → `POST /auth/refresh; GET /auth/me` |
| `context/NotificationProvider.tsx` | `getUnreadCount` → `GET /notifications/unread-count`<br>`markNotificationRead` → `PATCH /notifications/:id/read`<br>`markAllNotificationsRead` → `PATCH /notifications/read-all` |
| `pages/account/NotificationsPage.tsx` | `listNotifications` → `GET /notifications` |
| `pages/account/ProfileSettingsPage.tsx` | `updateProfile` → `PATCH /users/me` |
| `pages/admin/ActivityLogsPage.tsx` | `listActivityActions` → `GET /admin/activity-logs/actions`<br>`listActivityLogs` → `GET /admin/activity-logs` |
| `pages/admin/AdminDashboardPage.tsx` | `getAdminAnalytics` → `GET /analytics/admin` |
| `pages/admin/AiMetricsPage.tsx` | `getAiMetrics` → `GET /admin/ai/metrics` |
| `pages/admin/TaxonomyPage.tsx` | `createCategory` → `POST /categories`<br>`deleteCategory` → `DELETE /categories/:id`<br>`listCategories` → `GET /categories`<br>`updateCategory` → `PATCH /categories/:id`<br>`deleteTag` → `DELETE /tags/:id`<br>`listPopularTags` → `GET /tags/popular`<br>`renameTag` → `PATCH /tags/:id`<br>`searchTags` → `GET /tags` |
| `pages/admin/UsersPage.tsx` | `changeUserRole` → `PATCH /admin/users/:id/role`<br>`changeUserStatus` → `PATCH /admin/users/:id/status`<br>`listUsers` → `GET /admin/users` |
| `pages/editor/EditorStatsPage.tsx` | `getEditorAnalytics` → `GET /analytics/editor` |
| `pages/editor/ModerationPage.tsx` | `deleteComment` → `DELETE /comments/:id`<br>`listModerationComments` → `GET /moderation/comments`<br>`moderateComment` → `PATCH /comments/:id/moderate` |
| `pages/editor/PublishQueuePage.tsx` | `getPublishQueue` → `GET /reviews/publish-queue`<br>`publishArticle` → `POST /articles/:id/publish` |
| `pages/editor/ReviewQueuePage.tsx` | `getReviewQueue` → `GET /reviews/queue` |
| `pages/editor/ReviewWorkspacePage.tsx` | `getArticle` → `GET /articles/:id`<br>`listReviews` → `GET /articles/:id/reviews`<br>`reviewArticle` → `POST /articles/:id/review`<br>`startReview` → `POST /articles/:id/review/start` |
| `pages/public/ArticlePage.tsx` | `recordArticleView` → `POST /articles/:id/view`<br>`getArticleBySlug` → `GET /articles/slug/:id` |
| `pages/public/AuthorPage.tsx` | `getUserProfile` → `GET /users/:id/profile` |
| `pages/public/HomePage.tsx` | `listCategories` → `GET /categories` |
| `pages/public/SearchPage.tsx` | `listCategories` → `GET /categories`<br>`getSearchFacets` → `GET /search/facets`<br>`searchArticles` → `GET /articles`<br>`getUserProfile` → `GET /users/:id/profile` |
| `pages/public/TopicPages.tsx` | `listCategories` → `GET /categories`<br>`searchTags` → `GET /tags` |
| `pages/writer/ArticleEditorPage.tsx` | `createArticle` → `POST /articles`<br>`getArticle` → `GET /articles/:id`<br>`updateArticle` → `PATCH /articles/:id`<br>`uploadCover` → `POST /articles/:id/cover`<br>`listCategories` → `GET /categories`<br>`listReviews` → `GET /articles/:id/reviews`<br>`submitArticle` → `POST /articles/:id/submit` |
| `pages/writer/MyStoriesPage.tsx` | `deleteArticle` → `DELETE /articles/:id` |
| `pages/writer/VersionHistoryPage.tsx` | `getArticle` → `GET /articles/:id`<br>`getVersion` → `GET /articles/:id/versions/:id`<br>`listVersions` → `GET /articles/:id/versions`<br>`restoreVersion` → `POST /articles/:id/versions/:id/restore` |
| `pages/writer/WriterStatsPage.tsx` | `getWriterAnalytics` → `GET /analytics/writer` |


# 6. End-to-End Traces

![API flow](../report/diagrams/08-api-flow.png)

Each trace follows one user action through every layer: React component → `src/api` function →
HTTP → Nest guards/pipes → controller → service → SQL → side effects → response → UI.

## 6.1 Register, login and silent refresh

**Register.**

1. `RegisterPage` validates locally (`lib/validation.ts`: email shape, password ≥ 8 with a
   letter and a digit) and calls `useAuth().register({ name, email, password, role })`.
2. `AuthProvider.register` → `api/auth.ts:register` → `POST /api/v1/auth/register`
   (`skipAuthRefresh`). Vite proxies `/api` to `localhost:3000`.
3. Backend: `ThrottlerGuard` (5/min/IP for this route) → `JwtAuthGuard` sees `@Public()` →
   `RolesGuard` (no roles) → `ValidationPipe` builds `RegisterDto` (rejects unknown fields,
   `role` must be READER or WRITER, password policy) → `AuthController.register` →
   `AuthService.register`.
4. SQL in one transaction: `SELECT EXISTS(users WHERE email)`, `INSERT INTO users`,
   `INSERT INTO activity_logs (USER_REGISTERED, ip_hash)`. Duplicate → `409 EMAIL_TAKEN` →
   `getFieldErrors` puts the message under the email field.
5. `201 UserDto` → `AuthProvider` immediately calls `login()`.

**Login.**

1. `api/auth.ts:login` → `POST /auth/login` (10/min/IP).
2. `AuthService.login`: load user with secrets → bcrypt compare (dummy hash for unknown emails)
   → `UPDATE users SET refresh_token_hash = HMAC(token), last_login_at = now()` →
   `activity_logs USER_LOGIN` → sign the JWT `{ sub, role }` (HS256, 15 min default).
3. `AuthController` sets `Set-Cookie: refresh_token=<id>.<exp>.<random>; HttpOnly;
   SameSite=Strict; Path=/api/v1/auth` and returns `{ accessToken, user }`.
4. `AuthProvider` stores the access token in `tokenStore` (memory), sets `user`, `status =
   'authenticated'`. `GuestOnlyRoute` re-renders and navigates to `landingFor(role, next)`.

**Silent refresh on page load.**

1. Reloading the page wipes memory, so `tokenStore` is empty. `AuthProvider`'s mount effect
   calls `refreshSession()`; guards show `PageLoader` while `status === 'loading'`.
2. The browser sends the `refresh_token` cookie automatically (same origin via the proxy,
   path `/api/v1/auth`). `AuthService.refresh` validates format, expiry and HMAC
   (constant-time), checks `is_active`, rotates the token with a guarded update, and returns a
   new access token + user; the controller sets the new cookie.
3. `onRefreshed(user)` → authenticated. If there is no cookie or it is invalid, the catch sets
   `status = 'anonymous'` — a visitor simply browses as a reader.

**Expiry during use.** After 15 minutes an API call returns `401 TOKEN_EXPIRED`
(`JwtAuthGuard.handleRequest`). The response interceptor marks the request `_retried`, calls
the shared `refreshForRetry()`, sets the new `Authorization` header and replays the request —
the user notices nothing. If the refresh fails (cookie expired, account deactivated, token
reused), `onSessionExpired` sends the user to `/login?next=…&reason=expired` once.

## 6.2 Writer: draft → autosave → AI suggest → accept → submit

**First save.**

1. `/write` mounts `ArticleEditorPage` (lazy chunk with TipTap). Typing calls `edit(patch)`,
   which updates `form` and increments `revision`.
2. The autosave effect (`ArticleEditorPage.tsx:543-550`) restarts a 3-second timer on every
   revision; when it fires, `save('auto')` runs (skipped silently without a title).
3. No id yet → `createArticle(payload)` → `POST /articles` (WRITER/ADMIN) → `CreateArticleDto`
   → `ArticlesService.create`: sanitise HTML, derive `body_text` and `reading_minutes`, one
   transaction: `INSERT articles (status DRAFT)`, tags via `TagsService.replaceArticleTags`,
   `SNAPSHOT_SQL` → `article_versions` v1 (reason SAVE), `activity_logs ARTICLE_CREATED`.
4. The page stores the id and `navigate('/write/<id>', { replace: true })` — the same route
   element, so the editor stays mounted.

**Further autosaves.** `updateArticle(id, payload)` → `PATCH /articles/:id` →
`ArticlesService.update`: `SELECT … FOR UPDATE`, author + editable checks, guarded update,
`reopenOnEditWithin` (only acts in CHANGES_REQUESTED), tags, `snapshotIfChanged` (a new version
only if content differs), `ARTICLE_UPDATED`. A `409 ARTICLE_LOCKED` (e.g. an editor approved it
meanwhile) shows a save error and reloads the article as read-only. `LeaveGuard` warns on tab
close (`beforeunload`) and in-app navigation (`useBlocker`) while there are unsaved changes.

**AI suggest.**

1. In the right rail, `AiSuggestionPanel` → **Suggest** → `ensureSaved()` (suggestions work on
   the saved story) → `suggestForArticle(id)` → `POST /articles/:id/ai/suggest`.
2. `AiService.suggest`: author + editable + has content → `AiClient.classify` →
   `POST http://localhost:8000/classify` with `X-Internal-Token` and a 3 s timeout → FastAPI
   `require_token` → `CategoryModel.predict` + `TagExtractor.suggest` → JSON.
3. Backend inserts `ai_suggestions` (model version, label, confidence, alternatives, tags),
   maps labels to categories via `categories.ai_label`, flags `lowConfidence` (< 0.65), fetches
   related ids, and returns the view.
4. If the AI is down: `503 AI_UNAVAILABLE` → the panel shows "Suggestions aren't available right
   now…" and the writer continues normally.

**Accept.** Clicking "Use this category" or "Add tag" only changes the **form**
(`onUseCategory` → `edit({ categoryId })`, `onAddTag` → `edit({ tags })`) — the AI never writes
the article. The next autosave persists it through the normal `PATCH`. In the background
`flushPending` sends `recordSuggestionUse(id, { acceptedCategory, acceptedTags })` →
`PATCH /ai/suggestions/:id` → `AiService.recordAcceptance` → `ai_suggestions.accepted_*` +
`AI_SUGGESTION_ACCEPTED` log (used by the admin AI metrics).

**Submit.**

1. "Submit for review" opens a `ConfirmDialog`; `confirmSubmit` first saves unsaved edits,
   then `submitArticle(id)` → `POST /articles/:id/submit` → `ReviewsService.submit` →
   `WorkflowService.transition(id, 'SUBMIT')`.
2. Checks: role WRITER/ADMIN, author only, status DRAFT, `submitProblems` (title, ≥ 200 words,
   category, ≤ 5 tags) → otherwise `422 ARTICLE_INCOMPLETE` with `details[]`, which the editor
   shows as a problem list and focuses the first field.
3. `classifySafely` calls the AI **before** the transaction (null if down).
4. Transaction: guarded `UPDATE articles SET status='UNDER_REVIEW', submitted_at=now() WHERE
   id AND status='DRAFT'` → version snapshot (SUBMIT) → `recordOnSubmit` (final label on the
   last suggestion + submit-time classification) → `notifications NEW_SUBMISSION` to every
   active editor → `activity_logs ARTICLE_SUBMITTED`. Any failure rolls everything back.
5. `200 ArticleDetailDto` → the page shows a confirmation and redirects to
   `/me/stories?tab=review`; editors' bells pick up the notification on their next poll.

## 6.3 Editor: review → request changes → resubmit → approve → publish → reindex

1. **Queue.** `ReviewQueuePage` → `GET /reviews/queue` → UNDER_REVIEW articles not written by
   the caller, oldest first, with current reviewers.
2. **Open.** `/editor/review/:id` (`ReviewWorkspacePage`) loads `getArticle(id)` (allowed for
   editors because status ≠ DRAFT), `listReviews`, `getLatestSuggestion` (AI context note) and
   calls `startReview(id)` → `POST /articles/:id/review/start` → `REVIEW_STARTED` log, and the
   first editor of the round notifies the author ("An editor is reviewing…").
3. **Request changes.** `ReviewActions` → `FeedbackDialog` (feedback required client-side too)
   → `reviewArticle(id, { decision: 'CHANGES_REQUESTED', feedback })` → `POST
   /articles/:id/review` → `DECISION_ACTION` → `transition('REQUEST_CHANGES')`: role
   EDITOR/ADMIN, **not the author** (`403 CANNOT_REVIEW_OWN_ARTICLE`), status UNDER_REVIEW,
   feedback present. Transaction: guarded status update → `INSERT article_reviews
   (version_number = current_version, decision, feedback)` → notification `CHANGES_REQUESTED`
   to the author (link `/write/:id`) → log. If another editor decided first, the guarded update
   affects 0 rows → `409 INVALID_TRANSITION` → the page shows "Another editor has already made a
   decision…" and reloads.
4. **Writer edits.** The author opens `/write/:id` (editable in CHANGES_REQUESTED, with the
   feedback in `ReviewTimeline`/`FeedbackThread`). The first save runs
   `WorkflowService.reopenOnEditWithin` inside the same transaction: guarded
   `CHANGES_REQUESTED → DRAFT`, `ARTICLE_REOPENED`. Then **submit** again (trace 6.2) — the
   article goes back into the queue.
5. **Approve.** `reviewArticle(id, { decision: 'APPROVED' })` → `transition('APPROVE')`:
   status APPROVED, `approved_at`, review row, `APPROVED` notification, log. Or **Approve &
   publish** (`publish: true`): APPROVE and PUBLISH run in **one** transaction.
6. **Publish.** `PublishQueuePage` → `publishArticle(id)` → `POST /articles/:id/publish` →
   `transition('PUBLISH')`: `allocateSlug` under `pg_advisory_xact_lock` (`my-title`,
   `my-title-2`, …), `status='PUBLISHED'`, `published_at`, `published_by`, version snapshot
   PUBLISH, `PUBLISHED` notification with link `/article/<slug>`, `ARTICLE_PUBLISHED` log.
7. **Reindex.** After commit, `notifyPublished` → `AiSuggestPortAdapter.onPublished` →
   `AiIndexerService.reindexOneInBackground(id)` → `POST /reindex { articles: [doc], full:
   false }` → `SimilarityIndex.update` (upsert) + `TagExtractor.set_platform`. Failure is only
   logged; the article is live regardless. The search index needs no action: `search_vector` is a
   generated column, updated by Postgres in the same statement.

![Workflow](../report/diagrams/10-workflow-state.png)

## 6.4 Reader: view (dedupe cookie), like, comment → notification

**View.**

1. `/article/:slug` → `ArticlePage` → `getArticleBySlug(slug)` → `GET /articles/slug/:slug`
   (`@OptionalAuth`: if a valid token is sent, `likedByMe` is computed with
   `LikesService.isLiked`).
2. Once per article per mount (`viewedRef`), `recordArticleView(id)` → `POST
   /articles/:id/view` (30/min/IP). For an anonymous visitor without `sid_v` the controller
   creates a random token and sets `sid_v` (httpOnly, `SameSite=Lax`, path `/api/v1/articles`,
   1 year); only `HMAC(token)` is stored as `visitor_key`.
3. `ViewsService.recordView`: published? bot user-agent? the author? → advisory lock on
   `article-view:<id>:<identity>` → last view < 30 min ago? → otherwise `INSERT
   article_views` + `view_count + 1`. Always `204`, so the client cannot tell which happened.

**Like.** `LikeButton` is optimistic: it flips the heart and count immediately, then
`likeArticle(id)` → `POST /articles/:id/like` → `INSERT … ON CONFLICT DO NOTHING RETURNING` and
`like_count + 1` only for a new row. On error it restores the previous state and shows a
message. Anonymous users get a "log in to like" prompt instead of a request.

**Comment → notification.**

1. `CommentsSection` → `CommentComposer` → `postComment(articleId, { body, parentId? })` →
   `POST /articles/:id/comments` → `JwtAuthGuard` (must be logged in) →
   `CommentThrottleGuard` (10/min/user) → `CommentsService.createPublic`.
2. Transaction: article PUBLISHED (else `409 COMMENTS_CLOSED`) → parent checks (one level, same
   article; DB trigger double-checks) → `INSERT comments` → guarded `comment_count + 1` →
   `notifyThread`: `COMMENT_REPLY` to the parent comment's author, `NEW_COMMENT` to the article
   author, never to the commenter, link `/article/<slug>#comment-<id>`.
3. The new comment is inserted into the list. The author's `NotificationProvider` poll (≤ 30 s,
   or immediately on tab focus) raises the bell count; clicking the notification marks it read
   (`PATCH /notifications/:id/read`) and navigates to the comment anchor.

## 6.5 Search with filters

1. Typing in the top bar `SearchField` (`/` shortcut) navigates to `/search?q=…`.
   `SearchPage` keeps **all** state in the URL: `parseSearchParams(params)` → `SearchState`
   (`q`, `category`, `tags`, `tagMode`, `author`, `from`, `to`, `sort`, `page`); every filter
   change writes back with `toSearchParams` — so results are shareable and the back button works.
2. Two requests run in parallel with one `AbortController` (a newer query cancels the older):
   `searchArticles(toArticleQuery(state))` → `GET /articles?q&category&tags&tagMode&author&from&to&sort&page&limit`
   and `getSearchFacets(toFacetQuery(state))` → `GET /search/facets`.
3. Backend: `PublicArticlesQueryDto` validates (≤ 5 tags, dates, sort allow-list) →
   `ArticlesService.listPublished` → `buildArticleFilters` (status PUBLISHED + not deleted +
   `search_vector @@ websearch_to_tsquery('english', :q)` + filters) → COUNT → ordered page of
   ids (`relevance` = `ts_rank_cd`, default when `q` is present) → rows with relations +
   `ts_headline` snippets with `«…»`. Facets run the same filters grouped by category, tag and
   author.
4. UI: `Highlight` renders `parseHighlight(headline)` as text with `<mark>` for marked parts (no
   HTML injection); `SearchFilters` shows counts from facets; active filters appear as removable
   chips (`activeFilters`, `withoutFilter`); `AuthorFilter` autocompletes via `GET /authors?q`.

## 6.6 Admin: analytics and the activity log

**Dashboard.** `/admin` (lazy chunk with Recharts) → `useRange()` reads `?range=30d` →
`useRangeData(getAdminAnalytics, range)` → `GET /analytics/admin?range=30d` → `RolesGuard`
(ADMIN) → `AnalyticsService.admin` → `TtlCache` (60 s) or five SQL queries in parallel: users
by role (`enum_range`), articles by status, weekly series via `generate_series` + `date_trunc`
(registrations, published, comments, views), top categories, totals. Rendered with `LineChart`
/ `BarChart`, each with a table fallback. Changing the range updates the URL and refetches
(aborting the old request).

**Activity log.** `/admin/activity` → `ActivityLogsPage` → `filtersFromParams(params)` →
`listActivityLogs({ page, actor, action[], entityType, entityId, from, to })` → `GET
/admin/activity-logs` → `ActivityLogService.list` (QueryBuilder with filters, newest first,
then one title lookup per entity type). `ActionFilter` is filled from `GET
/admin/activity-logs/actions`; `ActorFilter` autocompletes users. Each row is turned into a
sentence by `lib/activity.ts` (`normalizeActivity`, `actionPhrase`, `changeSummary`) and links to
the entity (`entityHref`). Every row was written by the same transaction as the action it
records, and the table has no update or delete path.

# 7. Errors, Security and CI Across the Layers

## 7.1 One error, followed through every layer

Example: a writer tries to save while an editor has just approved the article.

| Layer | What happens |
|------------------|----------------------------------------------------------------------------------|
| Service | `assertAuthorCanEdit(APPROVED)` throws `new AppException(409, 'ARTICLE_LOCKED', "This article is approved…")` inside the transaction → TypeORM rolls back |
| Filter | `AllExceptionsFilter.toBody` → `{ statusCode: 409, error: 'ARTICLE_LOCKED', message: '…', path: '/api/v1/articles/…', timestamp }` + `X-Request-Id` header |
| axios | response interceptor: not a 401 → rethrow |
| `api/errors.ts` | `getErrorCode(err) === 'ARTICLE_LOCKED'`, `getErrorMessage(err, fallback)` = server message |
| Page | `ArticleEditorPage.save` shows the message and reloads the article (read-only view) |

The table below lists the error families the API produces and how the UI uses them:

| Status / code | Source | UI handling |
|----------------------------------------|-----------------------|-------------------------------------|
| `400 VALIDATION_ERROR` + `details[]` | `ValidationPipe` | `getFieldErrors` → inline field messages |
| `400 FEEDBACK_REQUIRED`, `TOO_MANY_TAGS`, `MALFORMED_JSON` | services / filter | message next to the control |
| `401 UNAUTHORIZED` / `TOKEN_EXPIRED` / `INVALID_REFRESH_TOKEN` | guard, auth | interceptor refresh; else redirect to login |
| `403 FORBIDDEN`, `NOT_ARTICLE_AUTHOR`, `CANNOT_REVIEW_OWN_ARTICLE`, `ACCOUNT_DEACTIVATED` | `RolesGuard`, rules | message; `ForbiddenPage` for routes |
| `404 NOT_FOUND` (also for others' drafts and malformed ids) | services, `uuidParam` | not-found states |
| `409 INVALID_TRANSITION`, `ARTICLE_LOCKED`, `CONFLICT`, `EMAIL_TAKEN`, `CATEGORY_IN_USE`, `COMMENTS_CLOSED` | guarded updates, rules, unique violations | message + reload current state |
| `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_FILE_TYPE` | upload interceptor / service | cover error text |
| `422 ARTICLE_INCOMPLETE`, `AI_NEEDS_CONTENT` | workflow / AI | problem list with field focus |
| `429 TOO_MANY_REQUESTS` | throttler | "Too many attempts. Wait a minute…" |
| `503 AI_UNAVAILABLE` | `AiService` | "Keep writing…" notice; nothing else breaks |
| `500 INTERNAL_ERROR` | anything unexpected | generic message; details only in server logs with the request id |

## 7.2 Security controls by layer

| Concern | Frontend | Backend | Database | AI service |
|------|---------------------------|---------------------------|-----------------|-----------------------|
| Authentication | access token in memory only; single-flight refresh | JWT HS256 (≥ 32-char secret), 15 min; refresh token rotated, stored as HMAC, httpOnly + SameSite=Strict + path-scoped cookie | `refresh_token_hash` `select: false` | shared `X-Internal-Token`, constant-time compare, fail closed |
| Authorisation | `ProtectedRoute` (display only) | global `RolesGuard` + ownership/status rules in services + `AuthStateCache` (role/active re-read every ≤ 30 s) | guarded `WHERE status = :from` updates | no user concept at all |
| Passwords | client hints only | bcrypt cost 12, policy (8–72 bytes, letter + digit), timing-safe login | hash only | — |
| Input validation | form checks for UX | `ValidationPipe` whitelist + forbid unknown, `uuidParam`, DTO limits | CHECK constraints, enums, FKs, triggers | Pydantic limits |
| XSS | React escapes text; article HTML comes pre-sanitised; `Highlight` uses text, not HTML; `safeNotificationLink` | `sanitize-html` allow-list; images only from own uploads; `rel="noopener noreferrer nofollow"`; helmet CSP | — | — |
| SQL injection | — | parameters everywhere; sort/filter SQL from fixed allow-lists; LIKE wildcards escaped | — | no DB |
| Uploads | type/size pre-check | Multer memory + size limit, magic-byte detection, sharp re-encode (strips metadata), random UUID names, `wx` flag, nosniff | only the URL is stored | — |
| Abuse | — | global 100/min/IP; login 10, register 5, views 30 per IP; comments 10 per user | view dedupe (advisory lock + 30 min window) | — |
| Privacy | — | IPs and anonymous visitor ids stored only as HMACs; logs exclude bodies and tokens | `ip_hash`, `visitor_key` | logs never contain article text |
| Integrity / audit | — | all side effects in one transaction; activity log in the same transaction | append-only triggers on versions and reviews | — |
| Open redirect | `safeNext()` | — | — | — |
| Secrets | `VITE_*` only, no secrets | Joi-validated env; `.env` git-ignored, `.env.example` only | — | `.env` git-ignored |

## 7.3 Continuous integration (`.github/workflows/ci.yml`)

![CI](../report/diagrams/11-deployment-cicd.png)

**Triggers:** push and pull request on `main` and `develop`. `concurrency: ci-${{ github.ref }}`
with `cancel-in-progress` stops an older run on the same branch when a new commit arrives.
Three jobs run **in parallel** on `ubuntu-latest`:

**Job `backend` — "Backend (lint, unit, e2e, build)"** (working directory `backend`):

1. *Service container* `postgres:16` with user `sonder`, database `sonder_test`, port 5432,
   and a `pg_isready` health check (5 s interval, 10 retries) — the job's steps start only when
   the database accepts connections.
2. *Job environment*: throwaway CI-only values for every variable that `env.validation.ts`
   requires (`DATABASE_URL`, `DATABASE_URL_TEST`, 32+ character JWT secrets, TTLs, CORS, upload
   settings, `AI_SERVICE_URL=http://127.0.0.1:9` so the AI is "down" by design, `AI_SERVICE_TOKEN`,
   `SEED_PASSWORD`). None of them is a real secret.
3. `actions/checkout@v4`; `actions/setup-node@v4` with Node 24 and npm cache keyed on
   `backend/package-lock.json`.
4. `psql … CREATE EXTENSION IF NOT EXISTS citext` — the first migration needs `citext`, and
   creating an extension needs privileges the migration user may lack in other environments.
5. `npm ci` (exact lockfile install) → `npm run lint` (ESLint) → `npm test` (Jest unit tests) →
   `npm run test:e2e` (boots the real `AppModule` against the service database through
   `createTestApp`, which runs all migrations and truncates tables) → `npm run build`
   (`nest build`, TypeScript compile).

**Job `frontend` — "Frontend (lint, test, build)"** (working directory `frontend`): checkout →
Node 24 with npm cache → `npm ci` → `npm run lint` → `npm test` (Vitest in jsdom) →
`npm run build` (`tsc -b && vite build`, so type errors fail CI) → upload `frontend/dist` as the
`frontend-dist` artifact (kept 7 days).

**Job `ai-service` — "AI service (pytest)"** (working directory `ai-service`): checkout →
`actions/setup-python@v5` with Python 3.15 and pip cache keyed on `requirements.txt` →
`pip install -r requirements.txt` → `python -m pytest -q`. The tests train a small model on the
tracked sample corpus (`conftest.py`), so CI needs neither the BBC download nor the git-ignored
`classifier.joblib`.

A pull request is green only when all three jobs pass.

> **Caveat found while writing this guide.** `backend/.gitignore` contains the unanchored
> pattern `uploads/`, which also ignores the source folder `backend/src/modules/uploads/`.
> In a fresh checkout (and therefore in the CI `backend` job) the imports of `UploadsModule`
> from `app.module.ts` and `articles.module.ts` would not resolve, so lint/build would fail.
> Changing the rule to `/uploads/` and committing the folder fixes it.

# 8. Appendix — File Index

Every tracked source file (lockfiles, images, the sample text corpus, `docs/`, `report/` and `guides/` are left out; the 70-odd component stylesheets are left out too — each `X.tsx` that has styles imports its sibling `X.css`, and `styles/tokens.css`, `global.css`, `table.css` are described in §5.5), with its purpose and the files that import it. "Imported by" is computed from relative `import` statements (TypeScript) and package imports (Python); `—` means the file is an entry point, is loaded by a tool (Nest CLI, Jest, Vitest, TypeORM globs, pytest), or is configuration. Paths in the tables are shortened relative to the group heading.

Files marked *(untracked)* exist on disk but are not in git because of the `uploads/` rule in `backend/.gitignore` (see §2.14).

## Root, CI and scripts

| File | Purpose | Imported by |
|------------------------------|-----------------------------------------------------------|------------|
| `.github/workflows/ci.yml` | GitHub Actions CI: backend, frontend and AI jobs (§7.3) | — |
| `.gitignore` | Root git-ignore rules | — |
| `DESIGN.md` | Visual design system (colours, rails, typography rules) | — |
| `README.md` | Project overview and setup commands | — |
| `docker-compose.yml` | Local PostgreSQL 16 container | — |
| `scripts/_db-common.ps1` | Shared helpers for the PowerShell DB scripts | — |
| `scripts/backup-db.ps1` | Back up the local database with pg_dump | — |
| `scripts/restore-db.ps1` | Restore a database backup | — |
| `scripts/setup-local-db.ps1` | Create the local databases, roles and citext extension | — |

## Backend — configuration and tooling

| File | Purpose | Imported by |
|----------------------------|--------------------------------------------------------------|----------|
| `backend/.env.example` | Template of every backend environment variable (no secrets) | — |
| `backend/.gitignore` | Backend ignore rules (note: `uploads/` also matches the source module) | — |
| `backend/.prettierrc` | Prettier formatting settings | — |
| `backend/README.md` | Backend setup, scripts and module overview | — |
| `backend/SECURITY-CHECKLIST.md` | Security review checklist for the API | — |
| `backend/eslint.config.mjs` | ESLint flat config (typescript-eslint + prettier) | — |
| `backend/nest-cli.json` | Nest CLI build settings | — |
| `backend/package.json` | Dependencies and npm scripts (start, migration:*, seed, test, test:e2e) | — |
| `backend/scripts/load-test.mjs` | Simple load-test script for read endpoints | — |
| `backend/tsconfig.build.json` | TypeScript build config (excludes tests) | — |
| `backend/tsconfig.json` | TypeScript compiler options | — |

## Backend — src/ (core, config, database, common)

| File | Purpose | Imported by |
|--------------------------------|----------------------------------|----------------------------------|
| `app.module.ts` | `AppModule` — Nest module wiring (imports, providers, exports) | `main.ts`, `backend/test/utils/test-app.ts` |
| `app.setup.ts` | `configureApp()`: trust proxy, `/api/v1` prefix, request context, helmet, cookies, CORS | `main.ts`, `backend/test/utils/test-app.ts` |
| `common/decorators/current-user.decorator.ts` | `@CurrentUser()` → `req.user` | `modules/ai/ai.controller.ts`, `modules/analytics/analytics.controller.ts`, `modules/analytics/views.controller.ts` and 13 more |
| `common/decorators/optional-auth.decorator.ts` | `@OptionalAuth()` — public route that still reads a valid token | `common/guards/jwt-auth.guard.ts`, `modules/analytics/views.controller.ts`, `modules/articles/articles.controller.ts` |
| `common/decorators/public.decorator.ts` | `@Public()` — skip JWT authentication | `common/decorators/optional-auth.decorator.ts`, `common/guards/jwt-auth.guard.ts`, `modules/ai/ai.controller.ts` and 9 more |
| `common/decorators/roles.decorator.ts` | `@Roles(...)` metadata for `RolesGuard` | `common/guards/roles.guard.ts`, `modules/activity-logs/activity-logs.controller.ts`, `modules/ai/ai.controller.ts` and 10 more |
| `common/dto/paginated-response.dto.ts` | `PaginatedResponse<T>` and `paginate()` → `{data, meta}` | `modules/activity-logs/activity-logs.controller.ts`, `modules/activity-logs/activity-logs.service.ts`, `modules/articles/articles.service.ts` and 10 more |
| `common/dto/pagination-query.dto.ts` | DTOs: `PaginationQueryDto` | `modules/activity-logs/dto/activity-log-query.dto.ts`, `modules/articles/dto/article-query.dto.ts`, `modules/comments/comments.controller.ts` and 6 more |
| `common/enums/article-status.enum.ts` | Mirrors the Postgres enum `article_status` (docs/05-editorial-workflow.md) | `database/seeds/run-seed.ts`, `modules/ai/ai.service.spec.ts`, `modules/ai/related.service.spec.ts` and 34 more |
| `common/enums/comment.enum.ts` | Mirrors the Postgres enum `comment_type` (docs/03-database.md §2) | `modules/comments/comment-rules.spec.ts`, `modules/comments/comment-rules.ts`, `modules/comments/comments.service.ts` and 3 more |
| `common/enums/review-decision.enum.ts` | Mirrors the Postgres enum `review_decision` (docs/03-database.md §2) | `modules/reviews/dto/review-decision.dto.ts`, `modules/reviews/dto/review.dto.ts`, `modules/reviews/entities/article-review.entity.ts` and 3 more |
| `common/enums/role.enum.ts` | Mirrors the Postgres enum `user_role` | `common/decorators/roles.decorator.ts`, `common/guards/roles.guard.spec.ts`, `common/guards/roles.guard.ts` and 57 more |
| `common/exceptions/app.exception.ts` | `AppException(status, code, message, details)` and `ValidationFailedException` | `common/filters/all-exceptions.filter.spec.ts`, `common/filters/all-exceptions.filter.ts`, `common/guards/jwt-auth.guard.ts` and 34 more |
| `common/filters/all-exceptions.filter.spec.ts` | Jest unit tests for `all-exceptions.filter.ts` | — |
| `common/filters/all-exceptions.filter.ts` | Global filter: every error → `{statusCode, error, message, details?, path, timestamp}` | `app.module.ts`, `common/filters/all-exceptions.filter.spec.ts` |
| `common/guards/jwt-auth.guard.ts` | Global JWT guard with public / optional-auth handling and `TOKEN_EXPIRED` | `app.module.ts` |
| `common/guards/roles.guard.spec.ts` | Jest unit tests for `roles.guard.ts` | — |
| `common/guards/roles.guard.ts` | Global role check against `@Roles` | `app.module.ts`, `common/guards/roles.guard.spec.ts` |
| `common/interfaces/auth-user.interface.ts` | `AuthUser {id, role}` and `JwtPayload` types | `common/decorators/current-user.decorator.ts`, `common/guards/roles.guard.spec.ts`, `common/guards/roles.guard.ts` and 33 more |
| `common/middleware/request-context.ts` | X-Request-Id and access logging middleware | `app.setup.ts` |
| `common/pipes/uuid-param.pipe.ts` | `uuidParam(resource)`: malformed id → 404 | `modules/ai/ai.controller.ts`, `modules/analytics/views.controller.ts`, `modules/articles/articles.controller.ts` and 9 more |
| `common/pipes/validation.ts` | Global `ValidationPipe` factory and error flattening | `app.module.ts` |
| `common/security/password.ts` | bcrypt hashing (cost 12) and timing dummy hash | `database/seeds/run-seed.ts`, `modules/auth/auth.service.spec.ts`, `modules/auth/auth.service.ts`, `modules/users/users.service.ts` |
| `common/throttle.ts` | Route-level throttle limits, resolved lazily so tests can override them via env | `app.module.ts`, `modules/analytics/views.controller.ts`, `modules/auth/auth.controller.ts`, `modules/comments/comment-throttle.guard.ts` |
| `common/utils/html.spec.ts` | Jest unit tests for `html.ts` | — |
| `common/utils/html.ts` | HTML sanitising, text extraction, word count, reading time, excerpt | `common/utils/html.spec.ts`, `database/seeds/run-seed.ts`, `database/seeds/seed-content.spec.ts` and 4 more |
| `common/utils/slugify.spec.ts` | Jest unit tests for `slugify.ts` | — |
| `common/utils/slugify.ts` | Lowercase ASCII slug: accents removed, anything else non-alphanumeric collapsed to "-" | `common/utils/slugify.spec.ts`, `database/seeds/run-seed.ts`, `modules/ai/ai-rules.ts` and 3 more |
| `common/validation/password-policy.spec.ts` | Jest unit tests for `password-policy.ts` | — |
| `common/validation/password-policy.ts` | Password policy check and `@IsStrongPassword()` | `common/validation/password-policy.spec.ts`, `database/seeds/run-seed.ts`, `modules/auth/dto/register.dto.ts`, `modules/users/dto/change-password.dto.ts` |
| `config/configuration.ts` | Typed `AppConfig` factory from environment variables | `app.module.ts`, `app.setup.ts`, `config/env.validation.ts` and 16 more |
| `config/duration.ts` | Parse durations like `15m`, `7d` | `config/configuration.ts`, `config/env.validation.ts` |
| `config/env.validation.ts` | Joi schema validating the environment at startup | `app.module.ts` |
| `database/data-source-options.ts` | Shared TypeORM options (entities, migrations, table name) | `database/data-source.ts`, `database/seeds/run-seed.ts`, `backend/test/utils/test-app.ts` |
| `database/data-source.ts` | DataSource for the TypeORM CLI (`DB_TARGET=test` support) | — |
| `database/load-env.ts` | Load `backend/.env` outside Nest; `requireEnv` | `database/data-source.ts`, `database/seeds/run-seed.ts`, `backend/test/utils/test-app.ts` |
| `database/migrations/1797120000000-InitUsersAndActivityLogs.ts` | Migration InitUsersAndActivityLogs | — |
| `database/migrations/1797206400000-CategoriesTagsArticles.ts` | Migration CategoriesTagsArticles | — |
| `database/migrations/1797292800000-ArticleReviews.ts` | Migration ArticleReviews | — |
| `database/migrations/1797379200000-ArticleVersions.ts` | Migration ArticleVersions | — |
| `database/migrations/1797465600000-CommentsNotificationsLikes.ts` | Migration CommentsNotificationsLikes | — |
| `database/migrations/1797552000000-AiSuggestions.ts` | Migration AiSuggestions | — |
| `database/migrations/1797638400000-SearchIndexes.ts` | Migration SearchIndexes | — |
| `database/migrations/1797724800000-ArticleViews.ts` | Migration ArticleViews | — |
| `database/migrations/1797724900000-FixAppendOnlyTrigger.ts` | Migration FixAppendOnlyTrigger | — |
| `database/migrations/1797811200000-ActivityLogIndexes.ts` | Migration ActivityLogIndexes | — |
| `database/seeds/run-seed.ts` | Seed runner: one transaction seeding users, content, workflow, engagement, AI, views | `database/seeds/seed-content.spec.ts` |
| `database/seeds/seed-ai.ts` | M6 demo data: ai_suggestions on seeded articles that went through submit, so `GET /admin/ai/metrics` has… | `database/seeds/run-seed.ts`, `database/seeds/seed-content.spec.ts` |
| `database/seeds/seed-content.spec.ts` | Jest unit tests for `seed-content.ts` | — |
| `database/seeds/seed-content.ts` | Demo content for `npm run seed` | `database/seeds/run-seed.ts`, `database/seeds/seed-content.spec.ts`, `database/seeds/seed-views.spec.ts` |
| `database/seeds/seed-engagement.ts` | M5 demo data: comments (with replies and one hidden comment), editorial feedback, likes and sample… | `database/seeds/run-seed.ts`, `database/seeds/seed-content.spec.ts` |
| `database/seeds/seed-users.ts` | Seed accounts for every role | `database/seeds/run-seed.ts`, `database/seeds/seed-content.spec.ts` |
| `database/seeds/seed-views.spec.ts` | Jest unit tests for `seed-views.ts` | — |
| `database/seeds/seed-views.ts` | Backdated view rows for the analytics charts | `database/seeds/run-seed.ts`, `database/seeds/seed-views.spec.ts` |
| `main.ts` | Bootstrap: create app, configure, listen, schedule AI startup reindex | — |

## Backend — src/modules/

| File | Purpose | Imported by |
|------------------------------|-----------------------------------|-----------------------------------|
| `modules/activity-logs/activity-log.constants.ts` | `ActivityAction` and `EntityType` constants | `modules/activity-logs/activity-logs.service.ts`, `modules/ai/ai.service.ts`, `modules/analytics/analytics.service.ts` and 9 more |
| `modules/activity-logs/activity-logs.controller.ts` | HTTP routes under `/api/v1/admin/activity-logs` (`ActivityLogsController`) | `modules/activity-logs/activity-logs.module.ts` |
| `modules/activity-logs/activity-logs.module.ts` | `ActivityLogsModule` — Nest module wiring (imports, providers, exports) | `app.module.ts`, `modules/ai/ai.module.ts`, `modules/articles/articles.module.ts` and 8 more |
| `modules/activity-logs/activity-logs.service.ts` | `ActivityLogService` — business logic and queries | `modules/activity-logs/activity-logs.controller.ts`, `modules/activity-logs/activity-logs.module.ts`, `modules/ai/ai.service.spec.ts` and 12 more |
| `modules/activity-logs/dto/activity-log-query.dto.ts` | DTOs: `ActivityLogQueryDto` | `modules/activity-logs/activity-logs.controller.ts`, `modules/activity-logs/activity-logs.service.ts` |
| `modules/activity-logs/dto/activity-log.dto.ts` | Response shapes: `ActivityLogActorDto`, `ActivityLogDto` | `modules/activity-logs/activity-logs.controller.ts`, `modules/activity-logs/activity-logs.service.ts` |
| `modules/activity-logs/entities/activity-log.entity.ts` | TypeORM entity `ActivityLog` → table `activity_logs` | `modules/activity-logs/activity-logs.module.ts`, `modules/activity-logs/activity-logs.service.ts`, `modules/activity-logs/dto/activity-log.dto.ts` |
| `modules/ai/ai-indexer.service.ts` | `AiIndexerService` — business logic and queries | `main.ts`, `modules/ai/ai-suggest.adapter.ts`, `modules/ai/ai.module.ts`, `modules/ai/ai.service.spec.ts` |
| `modules/ai/ai-rules.spec.ts` | Jest unit tests for `ai-rules.ts` | — |
| `modules/ai/ai-rules.ts` | Pure AI helpers: suggestion view, label mapping, fallback ranking, limits | `modules/ai/ai-rules.spec.ts`, `modules/ai/ai.controller.ts`, `modules/ai/ai.service.ts`, `modules/ai/related.service.ts` |
| `modules/ai/ai-suggest.adapter.ts` | `AiSuggestPort` implementation used by the workflow | `modules/ai/ai.module.ts`, `modules/ai/ai.service.spec.ts`, `modules/workflow/workflow.module.ts` |
| `modules/ai/ai.client.spec.ts` | Jest unit tests for `ai.client.ts` | — |
| `modules/ai/ai.client.ts` | HTTP client for the AI service (token header, timeout, error kinds) | `modules/ai/ai-indexer.service.ts`, `modules/ai/ai-rules.ts`, `modules/ai/ai-suggest.adapter.ts` and 7 more |
| `modules/ai/ai.controller.ts` | HTTP routes (full paths on each method) (`AiController`) | `modules/ai/ai.module.ts` |
| `modules/ai/ai.module.ts` | `AiModule` — Nest module wiring (imports, providers, exports) | `app.module.ts`, `modules/health/health.module.ts`, `modules/workflow/workflow.module.ts` |
| `modules/ai/ai.service.spec.ts` | Jest unit tests for `ai.service.ts` | — |
| `modules/ai/ai.service.ts` | `AiService` — business logic and queries | `modules/ai/ai-suggest.adapter.ts`, `modules/ai/ai.controller.ts`, `modules/ai/ai.module.ts`, `modules/ai/ai.service.spec.ts` |
| `modules/ai/dto/update-suggestion.dto.ts` | DTOs: `UpdateSuggestionDto` | `modules/ai/ai.controller.ts`, `modules/ai/ai.service.ts` |
| `modules/ai/entities/ai-suggestion.entity.ts` | TypeORM entity `AiSuggestion` → table `ai_suggestions` | `modules/ai/ai.module.ts`, `modules/ai/ai.service.spec.ts`, `modules/ai/ai.service.ts` |
| `modules/ai/related.service.spec.ts` | Jest unit tests for `related.service.ts` | — |
| `modules/ai/related.service.ts` | `RelatedService` — business logic and queries | `modules/ai/ai.controller.ts`, `modules/ai/ai.module.ts`, `modules/ai/ai.service.spec.ts` and 2 more |
| `modules/analytics/analytics-range.spec.ts` | Jest unit tests for `analytics-range.ts` | — |
| `modules/analytics/analytics-range.ts` | Date ranges and bucketing for the analytics dashboards (FR-10) | `modules/analytics/analytics-range.spec.ts`, `modules/analytics/analytics.service.ts`, `modules/analytics/dto/analytics-query.dto.ts`, `modules/analytics/dto/analytics.dto.ts` |
| `modules/analytics/analytics.controller.ts` | HTTP routes under `/api/v1/analytics` (`AnalyticsController`) | `modules/analytics/analytics.module.ts` |
| `modules/analytics/analytics.module.ts` | `AnalyticsModule` — Nest module wiring (imports, providers, exports) | `app.module.ts` |
| `modules/analytics/analytics.service.ts` | `AnalyticsService` — business logic and queries | `modules/analytics/analytics.controller.ts`, `modules/analytics/analytics.module.ts` |
| `modules/analytics/dto/analytics-query.dto.ts` | DTOs: `AnalyticsQueryDto` | `modules/analytics/analytics.controller.ts` |
| `modules/analytics/dto/analytics.dto.ts` | Response shapes: `WriterTotalsDto`, `WriterArticleStatsDto`, `WriterAnalyticsDto`, `EditorActivityDto` … | `modules/analytics/analytics.controller.ts`, `modules/analytics/analytics.service.ts` |
| `modules/analytics/entities/article-view.entity.ts` | TypeORM entity `ArticleView` → table `article_views` | `modules/analytics/analytics.module.ts` |
| `modules/analytics/ttl-cache.spec.ts` | Jest unit tests for `ttl-cache.ts` | — |
| `modules/analytics/ttl-cache.ts` | Tiny in-memory TTL cache for dashboard aggregates (per API process) | `modules/analytics/analytics.service.ts`, `modules/analytics/ttl-cache.spec.ts` |
| `modules/analytics/view-tracking.spec.ts` | Jest unit tests for `view-tracking.ts` | — |
| `modules/analytics/view-tracking.ts` | Bot detection, 30-minute dedupe rule, visitor-key helpers | `modules/analytics/view-tracking.spec.ts`, `modules/analytics/views.controller.ts`, `modules/analytics/views.service.ts` |
| `modules/analytics/views.controller.ts` | HTTP routes under `/api/v1/articles` (`ViewsController`) | `modules/analytics/analytics.module.ts` |
| `modules/analytics/views.service.ts` | `ViewsService` — business logic and queries | `modules/analytics/analytics.module.ts`, `modules/analytics/views.controller.ts` |
| `modules/articles/article-content.ts` | `buildArticleContent`: sanitise, plain text, reading minutes | `database/seeds/run-seed.ts`, `database/seeds/seed-content.spec.ts`, `modules/articles/articles.service.ts`, `modules/versions/version-restore.service.ts` |
| `modules/articles/article-rules.spec.ts` | Jest unit tests for `article-rules.ts` | — |
| `modules/articles/article-rules.ts` | Pure article rules: editable statuses, delete/view permissions, lock messages | `modules/ai/ai.service.ts`, `modules/ai/related.service.ts`, `modules/analytics/views.service.ts` and 11 more |
| `modules/articles/article-save.hook.ts` | After-save hook that writes version snapshots | `modules/articles/articles.module.ts`, `modules/articles/articles.service.ts`, `modules/versions/versions.service.spec.ts` |
| `modules/articles/article-search.spec.ts` | Jest unit tests for `article-search.ts` | — |
| `modules/articles/article-search.ts` | Search filters, sort allow-list, headline SQL | `modules/articles/article-search.spec.ts`, `modules/articles/articles.service.ts`, `modules/articles/dto/article-query.dto.ts` and 2 more |
| `modules/articles/articles.controller.ts` | HTTP routes under `/api/v1/articles` (`ArticlesController`) | `modules/articles/articles.module.ts` |
| `modules/articles/articles.module.ts` | `ArticlesModule` — Nest module wiring (imports, providers, exports) | `app.module.ts` |
| `modules/articles/articles.service.ts` | `ArticlesService` — business logic and queries | `modules/articles/articles.controller.ts`, `modules/articles/articles.module.ts`, `modules/articles/me-articles.controller.ts` |
| `modules/articles/dto/article-input.dto.ts` | DTOs: `CreateArticleDto`, `UpdateArticleDto` | `modules/articles/articles.controller.ts`, `modules/articles/articles.service.ts` |
| `modules/articles/dto/article-query.dto.ts` | DTOs: `ArticleFilterQueryDto`, `PublicArticlesQueryDto`, `SearchFacetsQueryDto`, `MyArticlesQueryDto` | `modules/articles/article-search.spec.ts`, `modules/articles/article-search.ts`, `modules/articles/articles.controller.ts` and 4 more |
| `modules/articles/dto/article.dto.ts` | Response shapes: `ArticleCategoryDto`, `ArticleTagDto`, `ArticleAuthorDto`, `ArticleSummaryDto` … | `modules/ai/related.service.ts`, `modules/articles/articles.controller.ts`, `modules/articles/articles.service.ts` and 8 more |
| `modules/articles/entities/article.entity.ts` | TypeORM entity `Article` → table `articles` | `modules/ai/ai-suggest.adapter.ts`, `modules/ai/ai.module.ts`, `modules/ai/ai.service.spec.ts` and 29 more |
| `modules/articles/me-articles.controller.ts` | HTTP routes under `/api/v1/me/articles` (`MeArticlesController`) | `modules/articles/articles.module.ts` |
| `modules/auth/auth.controller.ts` | HTTP routes under `/api/v1/auth` (`AuthController`) | `modules/auth/auth.module.ts` |
| `modules/auth/auth.module.ts` | `AuthModule` — Nest module wiring (imports, providers, exports) | `app.module.ts` |
| `modules/auth/auth.service.spec.ts` | Jest unit tests for `auth.service.ts` | — |
| `modules/auth/auth.service.ts` | `AuthService` — business logic and queries | `modules/auth/auth.controller.ts`, `modules/auth/auth.module.ts`, `modules/auth/auth.service.spec.ts` |
| `modules/auth/dto/auth-response.dto.ts` | Response shapes: `AuthResponseDto`, `AuthSession` | `modules/auth/auth.controller.ts`, `modules/auth/auth.service.ts` |
| `modules/auth/dto/login.dto.ts` | DTOs: `LoginDto` | `modules/auth/auth.controller.ts`, `modules/auth/auth.service.ts` |
| `modules/auth/dto/register.dto.ts` | DTOs: `RegisterDto` | `modules/auth/auth.controller.ts`, `modules/auth/auth.service.ts` |
| `modules/auth/refresh-token.ts` | Refresh token generation, parsing and hash comparison | `modules/auth/auth.controller.ts`, `modules/auth/auth.service.spec.ts`, `modules/auth/auth.service.ts` |
| `modules/auth/strategies/jwt.strategy.ts` | passport-jwt strategy; re-reads role/active state | `modules/auth/auth.module.ts` |
| `modules/categories/categories.controller.ts` | HTTP routes under `/api/v1/categories` (`CategoriesController`) | `modules/categories/categories.module.ts` |
| `modules/categories/categories.module.ts` | `CategoriesModule` — Nest module wiring (imports, providers, exports) | `app.module.ts`, `modules/articles/articles.module.ts` |
| `modules/categories/categories.service.ts` | `CategoriesService` — business logic and queries | `modules/categories/categories.controller.ts`, `modules/categories/categories.module.ts` |
| `modules/categories/dto/category.dto.ts` | DTOs: `CreateCategoryDto`, `UpdateCategoryDto` | `modules/categories/categories.controller.ts`, `modules/categories/categories.service.ts` |
| `modules/categories/entities/category.entity.ts` | TypeORM entity `Category` → table `categories` | `modules/ai/ai.module.ts`, `modules/ai/ai.service.spec.ts`, `modules/ai/ai.service.ts` and 7 more |
| `modules/comments/comment-rules.spec.ts` | Jest unit tests for `comment-rules.ts` | — |
| `modules/comments/comment-rules.ts` | Pure comment rules: parent checks, count deltas, permissions | `modules/comments/comment-rules.spec.ts`, `modules/comments/comments.service.ts`, `modules/comments/dto/comment-input.dto.ts` |
| `modules/comments/comment-throttle.guard.ts` | Per-user comment rate limit (10/min) | `modules/comments/comments.controller.ts`, `modules/comments/comments.module.ts` |
| `modules/comments/comments.controller.ts` | HTTP routes under `/api/v1/articles`, `/api/v1/comments`, `/api/v1/moderation` (`ArticleCommentsController, CommentsController, ModerationController`) | `modules/comments/comments.module.ts` |
| `modules/comments/comments.module.ts` | `CommentsModule` — Nest module wiring (imports, providers, exports) | `app.module.ts` |
| `modules/comments/comments.service.ts` | `CommentsService` — business logic and queries | `modules/comments/comments.controller.ts`, `modules/comments/comments.module.ts` |
| `modules/comments/dto/comment-input.dto.ts` | DTOs: `CreateCommentDto`, `ModerateCommentDto`, `ModerationQueryDto` | `modules/comments/comment-rules.spec.ts`, `modules/comments/comments.controller.ts`, `modules/comments/comments.service.ts` |
| `modules/comments/dto/comment.dto.ts` | Response shapes: `CommentAuthorDto`, `CommentDto`, `ModerationCommentDto` | `modules/comments/comments.controller.ts`, `modules/comments/comments.service.ts` |
| `modules/comments/entities/comment.entity.ts` | TypeORM entity `Comment` → table `comments` | `modules/comments/comments.module.ts`, `modules/comments/comments.service.ts`, `modules/comments/dto/comment.dto.ts` |
| `modules/health/health.controller.ts` | HTTP routes under `/api/v1/health` (`HealthController`) | `modules/health/health.module.ts` |
| `modules/health/health.module.ts` | `HealthModule` — Nest module wiring (imports, providers, exports) | `app.module.ts` |
| `modules/likes/entities/article-like.entity.ts` | TypeORM entity `ArticleLike` → table `article_likes` | `modules/likes/likes.module.ts` |
| `modules/likes/likes.controller.ts` | HTTP routes under `/api/v1/articles` (`LikesController`) | `modules/likes/likes.module.ts` |
| `modules/likes/likes.module.ts` | `LikesModule` — Nest module wiring (imports, providers, exports) | `app.module.ts`, `modules/articles/articles.module.ts` |
| `modules/likes/likes.service.ts` | `LikesService` — business logic and queries | `modules/articles/articles.service.ts`, `modules/likes/likes.controller.ts`, `modules/likes/likes.module.ts` |
| `modules/notifications/dto/notification.dto.ts` | Response shapes: `NotificationDto`, `UnreadCountDto`, `ReadAllResultDto` | `modules/notifications/notifications.controller.ts`, `modules/notifications/notifications.service.ts` |
| `modules/notifications/dto/notifications-query.dto.ts` | DTOs: `NotificationsQueryDto` | `modules/notifications/notifications.controller.ts`, `modules/notifications/notifications.service.ts` |
| `modules/notifications/entities/notification.entity.ts` | TypeORM entity `Notification` → table `notifications` | `modules/notifications/dto/notification.dto.ts`, `modules/notifications/notifications.module.ts`, `modules/notifications/notifications.service.spec.ts`, `modules/notifications/notifications.service.ts` |
| `modules/notifications/notification-recipients.spec.ts` | Jest unit tests for `notification-recipients.ts` | — |
| `modules/notifications/notification-recipients.ts` | Longest title the column accepts (varchar(140)) | `modules/notifications/notification-recipients.spec.ts`, `modules/notifications/notifications.service.ts` |
| `modules/notifications/notifications.controller.ts` | HTTP routes under `/api/v1/notifications` (`NotificationsController`) | `modules/notifications/notifications.module.ts` |
| `modules/notifications/notifications.module.ts` | `NotificationsModule` — Nest module wiring (imports, providers, exports) | `app.module.ts`, `modules/comments/comments.module.ts`, `modules/workflow/workflow.module.ts` |
| `modules/notifications/notifications.service.spec.ts` | Jest unit tests for `notifications.service.ts` | — |
| `modules/notifications/notifications.service.ts` | `NotificationsService` — business logic and queries | `modules/comments/comments.service.ts`, `modules/notifications/notifications.controller.ts`, `modules/notifications/notifications.module.ts` and 2 more |
| `modules/reviews/article-workflow.controller.ts` | HTTP routes under `/api/v1/articles` (`ArticleWorkflowController`) | `modules/reviews/reviews.module.ts` |
| `modules/reviews/dto/review-decision.dto.ts` | DTOs: `ReviewDecisionDto` | `modules/reviews/article-workflow.controller.ts`, `modules/reviews/reviews.service.ts` |
| `modules/reviews/dto/review.dto.ts` | Response shapes: `UserRefDto`, `ReviewDto`, `ReviewQueueItemDto`, `PublishQueueItemDto` … | `modules/reviews/article-workflow.controller.ts`, `modules/reviews/reviews.controller.ts`, `modules/reviews/reviews.service.ts` |
| `modules/reviews/entities/article-review.entity.ts` | TypeORM entity `ArticleReview` → table `article_reviews` | `modules/reviews/dto/review.dto.ts`, `modules/reviews/reviews.module.ts`, `modules/reviews/reviews.service.ts` and 3 more |
| `modules/reviews/reviews.controller.ts` | HTTP routes under `/api/v1/reviews` (`ReviewsController`) | `modules/reviews/reviews.module.ts` |
| `modules/reviews/reviews.module.ts` | `ReviewsModule` — Nest module wiring (imports, providers, exports) | `app.module.ts` |
| `modules/reviews/reviews.service.ts` | `ReviewsService` — business logic and queries | `modules/reviews/article-workflow.controller.ts`, `modules/reviews/reviews.controller.ts`, `modules/reviews/reviews.module.ts` |
| `modules/search/dto/search.dto.ts` | DTOs: `AuthorsQueryDto` | `modules/search/search.controller.ts`, `modules/search/search.service.ts` |
| `modules/search/search.controller.ts` | HTTP routes (full paths on each method) (`SearchController`) | `modules/search/search.module.ts` |
| `modules/search/search.module.ts` | `SearchModule` — Nest module wiring (imports, providers, exports) | `app.module.ts` |
| `modules/search/search.service.spec.ts` | Jest unit tests for `search.service.ts` | — |
| `modules/search/search.service.ts` | `SearchService` — business logic and queries | `modules/search/search.controller.ts`, `modules/search/search.module.ts`, `modules/search/search.service.spec.ts` |
| `modules/tags/dto/tag.dto.ts` | DTOs: `TagSearchQueryDto`, `PopularTagsQueryDto`, `RenameTagDto` | `modules/tags/tags.controller.ts`, `modules/tags/tags.service.ts` |
| `modules/tags/entities/tag.entity.ts` | TypeORM entity `Tag` → table `tags` | `modules/articles/entities/article.entity.ts`, `modules/tags/dto/tag.dto.ts`, `modules/tags/tags.module.ts`, `modules/tags/tags.service.ts` |
| `modules/tags/tag-normalize.spec.ts` | Jest unit tests for `tag-normalize.ts` | — |
| `modules/tags/tag-normalize.ts` | Tag name/slug normalisation and the 5-tag limit | `database/seeds/run-seed.ts`, `database/seeds/seed-content.spec.ts`, `modules/ai/ai-rules.ts` and 6 more |
| `modules/tags/tags.controller.ts` | HTTP routes under `/api/v1/tags` (`TagsController`) | `modules/tags/tags.module.ts` |
| `modules/tags/tags.module.ts` | `TagsModule` — Nest module wiring (imports, providers, exports) | `app.module.ts`, `modules/articles/articles.module.ts`, `modules/versions/article-versions.module.ts` |
| `modules/tags/tags.service.ts` | `TagsService` — business logic and queries | `modules/articles/articles.service.ts`, `modules/tags/tags.controller.ts`, `modules/tags/tags.module.ts`, `modules/versions/version-restore.service.ts` |
| `modules/uploads/image-type.spec.ts` *(untracked)* | Jest unit tests for `image-type.ts` | — |
| `modules/uploads/image-type.ts` *(untracked)* | Magic-byte image type detection | `modules/uploads/image-type.spec.ts`, `modules/uploads/uploads.controller.ts`, `modules/uploads/uploads.service.ts` |
| `modules/uploads/image-upload.interceptor.ts` *(untracked)* | Multer memory upload with size/field limits | `modules/articles/articles.controller.ts`, `modules/uploads/uploads.module.ts` |
| `modules/uploads/uploads.controller.ts` *(untracked)* | HTTP routes under `/api/v1/uploads` (`UploadsController`) | `modules/uploads/uploads.module.ts` |
| `modules/uploads/uploads.module.ts` *(untracked)* | `UploadsModule` — Nest module wiring (imports, providers, exports) | `app.module.ts`, `modules/articles/articles.module.ts` |
| `modules/uploads/uploads.service.spec.ts` *(untracked)* | Jest unit tests for `uploads.service.ts` | — |
| `modules/uploads/uploads.service.ts` *(untracked)* | `UploadsService` — business logic and queries | `modules/articles/articles.service.ts`, `modules/uploads/image-upload.interceptor.ts`, `modules/uploads/uploads.controller.ts` and 2 more |
| `modules/users/admin-users.controller.ts` | HTTP routes under `/api/v1/admin/users` (`AdminUsersController`) | `modules/users/users.module.ts` |
| `modules/users/auth-state.cache.spec.ts` | Jest unit tests for `auth-state.cache.ts` | — |
| `modules/users/auth-state.cache.ts` | 30-second cache of user role and active flag | `modules/users/auth-state.cache.spec.ts`, `modules/users/users.module.ts`, `modules/users/users.service.ts` |
| `modules/users/dto/admin-users-query.dto.ts` | DTOs: `AdminUsersQueryDto` | `modules/users/admin-users.controller.ts`, `modules/users/users.service.ts` |
| `modules/users/dto/change-password.dto.ts` | DTOs: `ChangePasswordDto` | `modules/users/users.controller.ts`, `modules/users/users.service.ts` |
| `modules/users/dto/update-me.dto.ts` | DTOs: `UpdateMeDto` | `modules/users/users.controller.ts`, `modules/users/users.service.ts` |
| `modules/users/dto/update-role.dto.ts` | DTOs: `UpdateRoleDto` | `modules/users/admin-users.controller.ts` |
| `modules/users/dto/update-status.dto.ts` | DTOs: `UpdateStatusDto` | `modules/users/admin-users.controller.ts` |
| `modules/users/dto/user.dto.ts` | Response shapes: `UserDto`, `PublicProfileDto` | `modules/auth/auth.controller.ts`, `modules/auth/auth.service.ts`, `modules/auth/dto/auth-response.dto.ts` and 3 more |
| `modules/users/entities/user.entity.ts` | TypeORM entity `User` → table `users` | `modules/activity-logs/entities/activity-log.entity.ts`, `modules/analytics/entities/article-view.entity.ts`, `modules/articles/entities/article.entity.ts` and 12 more |
| `modules/users/users.controller.ts` | HTTP routes under `/api/v1/users` (`UsersController`) | `modules/users/users.module.ts` |
| `modules/users/users.module.ts` | `UsersModule` — Nest module wiring (imports, providers, exports) | `app.module.ts`, `modules/auth/auth.module.ts` |
| `modules/users/users.service.ts` | `UsersService` — business logic and queries | `modules/auth/strategies/jwt.strategy.ts`, `modules/users/admin-users.controller.ts`, `modules/users/users.controller.ts`, `modules/users/users.module.ts` |
| `modules/versions/article-versions.module.ts` | `ArticleVersionsModule` — Nest module wiring (imports, providers, exports) | `app.module.ts` |
| `modules/versions/dto/version.dto.ts` | Response shapes: `VersionUserDto`, `VersionSummaryDto`, `VersionDetailDto` | `modules/versions/versions.controller.ts`, `modules/versions/versions.service.ts` |
| `modules/versions/entities/article-version.entity.ts` | TypeORM entity `ArticleVersion` → table `article_versions` | `modules/versions/dto/version.dto.ts`, `modules/versions/versions.module.ts`, `modules/versions/versions.service.ts` |
| `modules/versions/version-restore.service.ts` | `VersionRestoreService` — business logic and queries | `modules/versions/article-versions.module.ts`, `modules/versions/versions.controller.ts` |
| `modules/versions/version-rules.spec.ts` | Jest unit tests for `version-rules.ts` | — |
| `modules/versions/version-rules.ts` | `contentChanged`, view/restore permission rules | `modules/versions/dto/version.dto.ts`, `modules/versions/entities/article-version.entity.ts`, `modules/versions/version-restore.service.ts` and 2 more |
| `modules/versions/versions-port.adapter.ts` | `VersionsPort` implementation over `VersionsService` | `modules/versions/versions.module.ts`, `modules/workflow/workflow.module.ts` |
| `modules/versions/versions.controller.ts` | HTTP routes under `/api/v1/articles/:id/versions` (`VersionsController`) | `modules/versions/article-versions.module.ts` |
| `modules/versions/versions.module.ts` | `VersionsModule` — Nest module wiring (imports, providers, exports) | `modules/articles/articles.module.ts`, `modules/versions/article-versions.module.ts`, `modules/workflow/workflow.module.ts` |
| `modules/versions/versions.service.spec.ts` | Jest unit tests for `versions.service.ts` | — |
| `modules/versions/versions.service.ts` | `VersionsService` — business logic and queries | `modules/articles/article-save.hook.ts`, `modules/versions/version-restore.service.ts`, `modules/versions/versions-port.adapter.ts` and 4 more |
| `modules/workflow/ports/ai-suggest.port.ts` | Abstract AI port for the workflow (+ no-op) | `modules/ai/ai-suggest.adapter.ts`, `modules/ai/ai.service.ts`, `modules/workflow/workflow.module.ts` and 2 more |
| `modules/workflow/ports/notifications.port.ts` | Abstract notifications port (+ no-op) | `modules/comments/comments.service.ts`, `modules/notifications/notifications.service.ts`, `modules/reviews/reviews.service.ts` and 3 more |
| `modules/workflow/ports/versions.port.ts` | Abstract versions port (+ no-op) | `modules/versions/versions-port.adapter.ts`, `modules/workflow/workflow.module.ts`, `modules/workflow/workflow.service.ts` |
| `modules/workflow/slug.spec.ts` | Jest unit tests for `slug.ts` | — |
| `modules/workflow/slug.ts` | Unique slug allocation helpers | `modules/workflow/slug.spec.ts`, `modules/workflow/workflow.service.ts` |
| `modules/workflow/transitions.spec.ts` | Jest unit tests for `transitions.ts` | — |
| `modules/workflow/transitions.ts` | The transition table and all transition/submit rules | `modules/reviews/reviews.service.ts`, `modules/workflow/transitions.spec.ts`, `modules/workflow/workflow.service.ts` |
| `modules/workflow/workflow.module.ts` | `WorkflowModule` — Nest module wiring (imports, providers, exports) | `app.module.ts`, `modules/articles/articles.module.ts`, `modules/reviews/reviews.module.ts`, `modules/versions/article-versions.module.ts` |
| `modules/workflow/workflow.service.spec.ts` | Jest unit tests for `workflow.service.ts` | — |
| `modules/workflow/workflow.service.ts` | `WorkflowService` — business logic and queries | `modules/articles/articles.service.ts`, `modules/reviews/reviews.service.ts`, `modules/versions/version-restore.service.ts` and 2 more |

## Backend — test/ (e2e)

| File | Purpose | Imported by |
|-----------------------|--------------------------------------|--------------------------------------|
| `backend/test/activity-logs.e2e-spec.ts` | End-to-end tests (activity-logs) | — |
| `backend/test/ai.e2e-spec.ts` | End-to-end tests (ai) | — |
| `backend/test/analytics.e2e-spec.ts` | End-to-end tests (analytics) | — |
| `backend/test/articles.e2e-spec.ts` | End-to-end tests (articles) | — |
| `backend/test/auth.e2e-spec.ts` | End-to-end tests (auth) | — |
| `backend/test/categories-tags.e2e-spec.ts` | End-to-end tests (categories-tags) | — |
| `backend/test/comments.e2e-spec.ts` | End-to-end tests (comments) | — |
| `backend/test/jest-e2e.json` | Jest config for e2e tests (60 s timeout) | — |
| `backend/test/notifications.e2e-spec.ts` | End-to-end tests (notifications) | — |
| `backend/test/search.e2e-spec.ts` | End-to-end tests (search) | — |
| `backend/test/throttle.e2e-spec.ts` | End-to-end tests (throttle) | — |
| `backend/test/uploads.e2e-spec.ts` | End-to-end tests (uploads) | — |
| `backend/test/users-admin.e2e-spec.ts` | End-to-end tests (users-admin) | — |
| `backend/test/utils/test-app.ts` | `createTestApp()`: test env, migrations, truncate, boot AppModule; `insertUser` | `backend/test/activity-logs.e2e-spec.ts`, `backend/test/ai.e2e-spec.ts`, `backend/test/analytics.e2e-spec.ts` and 11 more |
| `backend/test/versions.e2e-spec.ts` | End-to-end tests (versions) | — |
| `backend/test/workflow.e2e-spec.ts` | End-to-end tests (workflow) | — |

## Frontend — configuration

| File | Purpose | Imported by |
|-----------------------------|------------------------------------------------------------|-----------|
| `frontend/.env.example` | Template for `VITE_API_URL` | — |
| `frontend/.gitignore` | Frontend ignore rules | — |
| `frontend/.prettierignore` | Prettier ignore list | — |
| `frontend/.prettierrc.json` | Prettier settings | — |
| `frontend/README.md` | Frontend setup and structure | — |
| `frontend/UI-CHECKLIST.md` | UI/accessibility review checklist | — |
| `frontend/eslint.config.js` | ESLint flat config (React hooks, refresh, TS) | — |
| `frontend/index.html` | HTML shell with `#root` | — |
| `frontend/package.json` | Dependencies and scripts (dev, build, lint, test) | — |
| `frontend/tsconfig.app.json` | TypeScript config for the app | — |
| `frontend/tsconfig.json` | TypeScript project references | — |
| `frontend/tsconfig.node.json` | TypeScript config for Vite config | — |
| `frontend/vite.config.ts` | Vite dev server (port 5173, `/api` proxy) and Vitest settings | — |

## Frontend — src/

| File | Purpose | Imported by |
|---------------------------|------------------------------------|------------------------------------|
| `App.tsx` | Data router and provider tree | `main.tsx` |
| `api/admin.ts` | Admin users and activity-log API calls | `components/admin/ActorFilter.tsx`, `pages/admin/ActivityLogsPage.test.tsx`, `pages/admin/ActivityLogsPage.tsx`, `pages/admin/UsersPage.tsx` |
| `api/ai.test.ts` | Vitest tests for `ai.ts` | — |
| `api/ai.ts` | AI suggest/acceptance/latest/related/metrics API calls | `api/ai.test.ts`, `components/ai/AiContextNote.tsx`, `components/ai/AiSuggestionPanel.test.tsx` and 6 more |
| `api/analytics.ts` | View recording and dashboard API calls | `pages/admin/AdminDashboardPage.test.tsx`, `pages/admin/AdminDashboardPage.tsx`, `pages/editor/EditorStatsPage.test.tsx` and 6 more |
| `api/articles.ts` | Article CRUD, feed, cover upload and like API calls | `api/search.ts`, `components/ai/AiSuggestionPanel.test.tsx`, `components/articles/ArticleFeed.tsx` and 17 more |
| `api/auth.ts` | Login, register, logout, me | `context/AuthProvider.tsx`, `context/auth.ts`, `pages/public/RegisterPage.tsx` |
| `api/categories.ts` | Category API calls | `components/ai/AiSuggestionPanel.test.tsx`, `pages/admin/TaxonomyPage.test.tsx`, `pages/admin/TaxonomyPage.tsx` and 7 more |
| `api/client.test.ts` | Vitest tests for `client.ts` | — |
| `api/client.ts` | Axios instance, token interceptor, single-flight refresh and 401 retry | `api/admin.ts`, `api/ai.ts`, `api/analytics.ts` and 14 more |
| `api/comments.ts` | Comment, feedback and moderation API calls | `components/comments/CommentsSection.test.tsx`, `components/comments/CommentsSection.tsx`, `components/comments/FeedbackThread.test.tsx` and 4 more |
| `api/errors.ts` | Error code/message/field extraction for the UI | `components/ai/AiSuggestionPanel.tsx`, `components/articles/ArticleFeed.tsx`, `components/articles/LikeButton.tsx` and 23 more |
| `api/notifications.ts` | Notification API calls | `components/notifications/NotificationBell.test.tsx`, `components/notifications/NotificationBell.tsx`, `context/NotificationProvider.test.tsx` and 3 more |
| `api/reviews.ts` | Submit, review queue, decisions, publish API calls | `pages/editor/PublishQueuePage.test.tsx`, `pages/editor/PublishQueuePage.tsx`, `pages/editor/ReviewQueuePage.test.tsx` and 5 more |
| `api/search.ts` | Search, facets, author autocomplete API calls | `components/search/AuthorFilter.tsx`, `lib/search.ts`, `pages/public/SearchPage.test.tsx`, `pages/public/SearchPage.tsx` |
| `api/tags.ts` | Tag autocomplete, popular, rename, delete | `components/articles/PopularTags.tsx`, `components/articles/TagInput.test.tsx`, `components/articles/TagInput.tsx` and 4 more |
| `api/tokenStore.ts` | The access token lives in memory only (docs/08 §1) | `api/client.test.ts`, `api/client.ts`, `context/AuthProvider.test.tsx`, `context/AuthProvider.tsx` |
| `api/users.ts` | Profile and password API calls | `pages/account/ProfileSettingsPage.tsx`, `pages/public/AuthorPage.test.tsx`, `pages/public/AuthorPage.tsx` and 2 more |
| `api/versions.ts` | Version list/get/restore API calls | `pages/writer/VersionHistoryPage.test.tsx`, `pages/writer/VersionHistoryPage.tsx` |
| `components/admin/ActionFilter.tsx` | Multi-select filter of activity actions | `pages/admin/ActivityLogsPage.tsx` |
| `components/admin/ActorFilter.tsx` | User autocomplete filter for the activity log | `pages/admin/ActivityLogsPage.tsx` |
| `components/ai/AiContextNote.tsx` | Reviewer note showing the latest AI suggestion | `pages/editor/ReviewWorkspacePage.tsx` |
| `components/ai/AiSuggestionPanel.test.tsx` | Vitest tests for `AiSuggestionPanel.tsx` | — |
| `components/ai/AiSuggestionPanel.tsx` | Writer's AI panel: suggest, apply, record acceptance | `pages/writer/ArticleEditorPage.tsx` |
| `components/ai/RelatedStories.tsx` | Related articles list (AI or fallback) | `pages/public/ArticlePage.tsx` |
| `components/articles/ArticleBody.tsx` | Renders server-sanitised article HTML | `pages/editor/ReviewWorkspacePage.tsx`, `pages/public/ArticlePage.tsx`, `pages/writer/ArticleEditorPage.tsx`, `pages/writer/VersionHistoryPage.tsx` |
| `components/articles/ArticleFeed.tsx` | Paginated article feed | `pages/public/AuthorPage.tsx`, `pages/public/HomePage.tsx`, `pages/public/TopicPages.tsx` |
| `components/articles/CoverImage.tsx` | Cover image with media URL handling | `components/articles/FeedItem.tsx`, `pages/editor/ReviewWorkspacePage.tsx`, `pages/public/ArticlePage.tsx`, `pages/writer/ArticleEditorPage.tsx` |
| `components/articles/FeedItem.test.tsx` | Vitest tests for `FeedItem.tsx` | — |
| `components/articles/FeedItem.tsx` | One article row in a feed | `components/articles/ArticleFeed.tsx`, `components/articles/FeedItem.test.tsx`, `pages/public/SearchPage.tsx` |
| `components/articles/LikeButton.test.tsx` | Vitest tests for `LikeButton.tsx` | — |
| `components/articles/LikeButton.tsx` | Optimistic like/unlike button | `components/articles/LikeButton.test.tsx`, `pages/public/ArticlePage.tsx` |
| `components/articles/PopularTags.tsx` | Right-rail popular tags | `pages/public/HomePage.tsx`, `pages/public/TopicPages.tsx` |
| `components/articles/StatusBadge.test.tsx` | Vitest tests for `StatusBadge.tsx` | — |
| `components/articles/StatusBadge.tsx` | Status label with text, not colour alone | `components/articles/StatusBadge.test.tsx`, `pages/editor/ReviewWorkspacePage.tsx`, `pages/writer/ArticleEditorPage.tsx` and 3 more |
| `components/articles/TagInput.test.tsx` | Vitest tests for `TagInput.tsx` | — |
| `components/articles/TagInput.tsx` | Tag chips with autocomplete | `components/articles/TagInput.test.tsx`, `pages/writer/ArticleEditorPage.tsx` |
| `components/charts/BarChart.tsx` | Recharts bar chart wrapper | `components/charts/charts.test.tsx`, `pages/admin/AdminDashboardPage.tsx`, `pages/editor/EditorStatsPage.tsx` |
| `components/charts/ChartSwatch.tsx` | Legend swatch | `components/charts/BarChart.tsx` |
| `components/charts/ChartTableFallback.tsx` | Accessible table version of a chart | `components/charts/BarChart.tsx`, `components/charts/LineChart.tsx` |
| `components/charts/DashboardParts.tsx` | Shared dashboard layout pieces | `pages/admin/AdminDashboardPage.tsx`, `pages/editor/EditorStatsPage.tsx`, `pages/writer/WriterStatsPage.tsx` |
| `components/charts/GroupedBarChart.tsx` | Grouped bar chart (editor decisions) | `pages/admin/AiMetricsPage.tsx` |
| `components/charts/LineChart.tsx` | Recharts line chart wrapper | `components/charts/charts.test.tsx`, `pages/admin/AdminDashboardPage.tsx`, `pages/writer/WriterStatsPage.tsx` |
| `components/charts/RangeSwitch.tsx` | 7d / 30d / 90d switch | `pages/admin/AdminDashboardPage.tsx`, `pages/editor/EditorStatsPage.tsx`, `pages/writer/WriterStatsPage.tsx` |
| `components/charts/StatFigure.tsx` | Big number with change vs previous period | `components/charts/charts.test.tsx`, `pages/admin/AdminDashboardPage.tsx`, `pages/editor/EditorStatsPage.tsx`, `pages/writer/WriterStatsPage.tsx` |
| `components/charts/chartTheme.ts` | Shared Recharts styling (docs/07 §5) | `components/charts/BarChart.tsx`, `components/charts/ChartSwatch.tsx`, `components/charts/LineChart.tsx` |
| `components/charts/charts.test.tsx` | Vitest tests for `charts.tsx` | — |
| `components/comments/CommentComposer.tsx` | Comment / reply form | `components/comments/CommentsSection.tsx`, `components/comments/FeedbackThread.tsx` |
| `components/comments/CommentItem.tsx` | One comment | `components/comments/CommentsSection.tsx`, `components/comments/FeedbackThread.tsx`, `pages/editor/ModerationPage.tsx` |
| `components/comments/CommentsSection.test.tsx` | Vitest tests for `CommentsSection.tsx` | — |
| `components/comments/CommentsSection.tsx` | Public comment thread with replies and moderation | `components/comments/CommentsSection.test.tsx`, `pages/public/ArticlePage.tsx` |
| `components/comments/FeedbackThread.test.tsx` | Vitest tests for `FeedbackThread.tsx` | — |
| `components/comments/FeedbackThread.tsx` | Editorial feedback thread (writer ↔ editors) | `components/comments/FeedbackThread.test.tsx`, `pages/editor/ReviewWorkspacePage.tsx`, `pages/writer/ArticleEditorPage.tsx` |
| `components/editor/LeaveGuard.tsx` | Unsaved-changes guard (beforeunload + router blocker) | `pages/writer/ArticleEditorPage.tsx` |
| `components/editor/RichTextEditor.test.tsx` | Vitest tests for `RichTextEditor.tsx` | — |
| `components/editor/RichTextEditor.tsx` | TipTap editor with toolbar | `components/editor/RichTextEditor.test.tsx`, `pages/writer/ArticleEditorPage.tsx` |
| `components/layout/AppShell.tsx` | Top bar + left rail + content + right rail layout | `routes/AppRoutes.tsx` |
| `components/layout/AuthLayout.tsx` | Layout for login/register | `pages/public/LoginPage.tsx`, `pages/public/RegisterPage.tsx` |
| `components/layout/AvatarMenu.tsx` | User menu (profile, theme, logout) | `components/articles/FeedItem.tsx`, `components/comments/CommentItem.tsx`, `components/layout/TopBar.tsx` and 3 more |
| `components/layout/LeftRail.test.tsx` | Vitest tests for `LeftRail.tsx` | — |
| `components/layout/LeftRail.tsx` | Role-based navigation rail | `components/layout/AppShell.tsx`, `components/layout/LeftRail.test.tsx` |
| `components/layout/Logo.tsx` | Sonder logo | `components/layout/AuthLayout.tsx`, `components/layout/TopBar.tsx` |
| `components/layout/MobileDrawer.tsx` | Navigation drawer for small screens | `components/layout/AppShell.tsx` |
| `components/layout/RightRail.tsx` | Right rail and `RightRailContent` portal | `components/layout/AppShell.tsx`, `pages/admin/ActivityLogsPage.tsx`, `pages/admin/AiMetricsPage.tsx` and 13 more |
| `components/layout/SearchField.test.tsx` | Vitest tests for `SearchField.tsx` | — |
| `components/layout/SearchField.tsx` | Top-bar search box | `components/layout/SearchField.test.tsx`, `components/layout/TopBar.tsx` |
| `components/layout/TopBar.tsx` | Top bar | `components/layout/AppShell.tsx` |
| `components/layout/rightRailContext.ts` | Context holding the right-rail DOM node | `components/layout/AppShell.tsx`, `components/layout/RightRail.tsx`, `test/utils.tsx` |
| `components/notifications/NotificationBell.test.tsx` | Vitest tests for `NotificationBell.tsx` | — |
| `components/notifications/NotificationBell.tsx` | Bell with unread count and dropdown | `components/layout/TopBar.tsx`, `components/notifications/NotificationBell.test.tsx` |
| `components/notifications/NotificationItem.tsx` | One notification row | `components/notifications/NotificationBell.tsx`, `pages/account/NotificationsPage.tsx` |
| `components/reviews/FeedbackDialog.tsx` | Dialog requiring feedback for changes/reject | `components/reviews/ReviewActions.test.tsx`, `components/reviews/ReviewActions.tsx`, `pages/editor/ReviewWorkspacePage.tsx` |
| `components/reviews/ReviewActions.test.tsx` | Vitest tests for `ReviewActions.tsx` | — |
| `components/reviews/ReviewActions.tsx` | Decision bar: approve, approve & publish, changes, reject | `components/reviews/ReviewActions.test.tsx`, `pages/editor/ReviewWorkspacePage.tsx` |
| `components/reviews/ReviewTimeline.test.tsx` | Vitest tests for `ReviewTimeline.tsx` | — |
| `components/reviews/ReviewTimeline.tsx` | Review history list | `components/reviews/ReviewTimeline.test.tsx`, `pages/editor/ReviewWorkspacePage.tsx`, `pages/writer/ArticleEditorPage.tsx` |
| `components/search/AuthorFilter.tsx` | Author autocomplete filter | `components/search/SearchFilters.tsx` |
| `components/search/Highlight.test.tsx` | Vitest tests for `Highlight.tsx` | — |
| `components/search/Highlight.tsx` | Renders `«»`-marked snippets safely | `components/search/Highlight.test.tsx`, `pages/public/SearchPage.tsx` |
| `components/search/SearchFilters.tsx` | Category/tag/date/sort filters with counts | `pages/public/SearchPage.tsx` |
| `components/ui/Button.tsx` | Button component | `components/ai/AiSuggestionPanel.tsx`, `components/articles/ArticleFeed.tsx`, `components/articles/LikeButton.tsx` and 37 more |
| `components/ui/ConfirmDialog.test.tsx` | Vitest tests for `ConfirmDialog.tsx` | — |
| `components/ui/ConfirmDialog.tsx` | Accessible confirm dialog | `components/comments/CommentsSection.tsx`, `components/editor/LeaveGuard.tsx`, `components/reviews/ReviewActions.tsx` and 8 more |
| `components/ui/EmptyState.tsx` | Empty state message | `components/articles/ArticleFeed.tsx`, `pages/account/NotificationsPage.tsx`, `pages/admin/ActivityLogsPage.tsx` and 15 more |
| `components/ui/Field.tsx` | Form field with label and error | `components/articles/ArticleFeed.tsx`, `components/articles/LikeButton.tsx`, `components/charts/DashboardParts.tsx` and 24 more |
| `components/ui/Pagination.tsx` | Pagination control | `pages/account/NotificationsPage.tsx`, `pages/admin/ActivityLogsPage.tsx`, `pages/admin/UsersPage.tsx` and 5 more |
| `components/ui/Spinner.tsx` | Spinner and page loader | `components/articles/ArticleFeed.tsx`, `components/layout/AppShell.tsx`, `components/ui/Button.tsx` and 16 more |
| `components/ui/TabNav.tsx` | Tabs | `pages/account/NotificationsPage.tsx`, `pages/editor/ModerationPage.tsx`, `pages/public/HomePage.tsx` and 2 more |
| `components/ui/Toast.tsx` | Toast provider and view | `App.tsx`, `test/utils.tsx` |
| `components/ui/UnavailableAction.tsx` | Disabled action with an explanation | `pages/writer/ArticleEditorPage.tsx` |
| `components/ui/toast-context.ts` | Toast context | `components/ui/Toast.tsx`, `pages/account/ProfileSettingsPage.tsx`, `pages/admin/TaxonomyPage.tsx` and 8 more |
| `components/versions/VersionDiff.tsx` | Word diff between two versions | `pages/writer/VersionHistoryPage.tsx` |
| `context/AuthProvider.test.tsx` | Vitest tests for `AuthProvider.tsx` | — |
| `context/AuthProvider.tsx` | Session state, silent refresh, login/register/logout | `App.tsx`, `context/AuthProvider.test.tsx` |
| `context/NotificationProvider.test.tsx` | Vitest tests for `NotificationProvider.tsx` | — |
| `context/NotificationProvider.tsx` | Unread-count polling (30 s, visible tab only) | `App.tsx`, `context/NotificationProvider.test.tsx` |
| `context/ThemeProvider.tsx` | Light/dark theme with OS default | `App.tsx`, `test/utils.tsx` |
| `context/auth.ts` | Auth context and `useAuth` | `components/articles/LikeButton.tsx`, `components/comments/CommentsSection.tsx`, `components/layout/AvatarMenu.tsx` and 18 more |
| `context/notifications.ts` | Notification context, `useNotifications`, poll interval | `components/notifications/NotificationBell.test.tsx`, `components/notifications/NotificationBell.tsx`, `context/NotificationProvider.test.tsx` and 3 more |
| `context/theme.ts` | Theme context and storage key | `components/layout/AvatarMenu.tsx`, `components/layout/Logo.tsx`, `context/ThemeProvider.tsx` |
| `hooks/useDebounce.ts` | Debounced value | `components/admin/ActorFilter.tsx`, `components/articles/TagInput.tsx`, `components/search/AuthorFilter.tsx` and 2 more |
| `hooks/useFocusTrap.ts` | Focus trap for dialogs | `components/layout/MobileDrawer.tsx`, `components/reviews/FeedbackDialog.tsx`, `components/ui/ConfirmDialog.tsx`, `pages/public/SearchPage.tsx` |
| `hooks/useMediaQuery.ts` | Media query state | `components/charts/BarChart.tsx`, `components/charts/LineChart.tsx`, `components/layout/AppShell.tsx` and 3 more |
| `hooks/useNow.ts` | Ticking "now" for relative times | `components/comments/CommentsSection.tsx`, `components/comments/FeedbackThread.tsx`, `components/notifications/NotificationBell.tsx` and 7 more |
| `hooks/useRange.ts` | Analytics range in the URL | `pages/admin/AdminDashboardPage.tsx`, `pages/editor/EditorStatsPage.tsx`, `pages/writer/WriterStatsPage.tsx` |
| `hooks/useRangeData.ts` | Fetch dashboard data for a range (abort, retry) | `pages/admin/AdminDashboardPage.tsx`, `pages/editor/EditorStatsPage.tsx`, `pages/writer/WriterStatsPage.tsx` |
| `hooks/useSlashShortcut.ts` | `/` focuses search | `components/layout/SearchField.tsx`, `pages/public/SearchPage.tsx` |
| `lib/activity.test.ts` | Vitest tests for `activity.ts` | — |
| `lib/activity.ts` | Activity-log phrases, filters ↔ URL, entity links | `components/admin/ActionFilter.tsx`, `lib/activity.test.ts`, `pages/admin/ActivityLogsPage.tsx` |
| `lib/ai.ts` | AI panel helpers | `components/ai/AiContextNote.tsx`, `components/ai/AiSuggestionPanel.test.tsx`, `components/ai/AiSuggestionPanel.tsx`, `pages/admin/AiMetricsPage.tsx` |
| `lib/analytics.test.ts` | Vitest tests for `analytics.ts` | — |
| `lib/analytics.ts` | Dashboard formatting and sorting | `components/charts/BarChart.tsx`, `components/charts/LineChart.tsx`, `components/charts/RangeSwitch.tsx` and 6 more |
| `lib/articles.ts` | Status labels, editability, media URLs, tags, cover checks | `components/articles/CoverImage.tsx`, `components/articles/FeedItem.tsx`, `components/articles/StatusBadge.tsx` and 18 more |
| `lib/comments.ts` | Comment validation and tree updates | `components/comments/CommentComposer.tsx`, `components/comments/CommentItem.tsx`, `components/comments/CommentsSection.tsx`, `components/comments/FeedbackThread.tsx` |
| `lib/format.ts` | Date and text formatting | `components/articles/FeedItem.tsx`, `components/comments/CommentItem.tsx`, `components/notifications/NotificationItem.tsx` and 15 more |
| `lib/notifications.ts` | Safe notification links, bell label | `components/notifications/NotificationBell.tsx`, `components/notifications/NotificationItem.tsx`, `pages/account/NotificationsPage.tsx` |
| `lib/reviews.ts` | Waiting time, submit problem sorting | `components/reviews/ReviewActions.tsx`, `components/reviews/ReviewTimeline.tsx`, `pages/editor/ReviewQueuePage.tsx`, `pages/writer/ArticleEditorPage.tsx` |
| `lib/search.test.ts` | Vitest tests for `search.ts` | — |
| `lib/search.ts` | Search state ↔ URL, queries, filter chips, highlight parsing | `components/layout/SearchField.tsx`, `components/search/AuthorFilter.tsx`, `components/search/Highlight.tsx` and 5 more |
| `lib/validation.ts` | Client-side email/password checks | `pages/account/ProfileSettingsPage.tsx`, `pages/public/LoginPage.tsx`, `pages/public/RegisterPage.tsx` |
| `lib/versions.test.ts` | Vitest tests for `versions.ts` | — |
| `lib/versions.ts` | Version labels, restore checks, word diff | `components/versions/VersionDiff.tsx`, `lib/versions.test.ts`, `pages/writer/VersionHistoryPage.tsx` |
| `main.tsx` | Entry point: global CSS, React root, StrictMode | — |
| `pages/account/NotificationsPage.test.tsx` | Vitest tests for `NotificationsPage.tsx` | — |
| `pages/account/NotificationsPage.tsx` | All notifications | `pages/account/NotificationsPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/account/ProfileSettingsPage.tsx` | Profile and password settings | `routes/AppRoutes.tsx` |
| `pages/admin/ActivityLogsPage.test.tsx` | Vitest tests for `ActivityLogsPage.tsx` | — |
| `pages/admin/ActivityLogsPage.tsx` | Filterable audit log | `pages/admin/ActivityLogsPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/admin/AdminDashboardPage.test.tsx` | Vitest tests for `AdminDashboardPage.tsx` | — |
| `pages/admin/AdminDashboardPage.tsx` | Admin analytics dashboard | `pages/admin/AdminDashboardPage.test.tsx`, `routes/AppRoutes.tsx`, `routes/statsRoutes.test.tsx` |
| `pages/admin/AiMetricsPage.test.tsx` | Vitest tests for `AiMetricsPage.tsx` | — |
| `pages/admin/AiMetricsPage.tsx` | AI acceptance metrics | `pages/admin/AiMetricsPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/admin/TaxonomyPage.test.tsx` | Vitest tests for `TaxonomyPage.tsx` | — |
| `pages/admin/TaxonomyPage.tsx` | Categories and tags management | `pages/admin/TaxonomyPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/admin/UsersPage.tsx` | User roles and activation | `routes/AppRoutes.tsx` |
| `pages/editor/EditorStatsPage.test.tsx` | Vitest tests for `EditorStatsPage.tsx` | — |
| `pages/editor/EditorStatsPage.tsx` | Editor analytics | `pages/editor/EditorStatsPage.test.tsx`, `routes/AppRoutes.tsx`, `routes/statsRoutes.test.tsx` |
| `pages/editor/ModerationPage.test.tsx` | Vitest tests for `ModerationPage.tsx` | — |
| `pages/editor/ModerationPage.tsx` | Comment moderation | `pages/editor/ModerationPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/editor/PublishQueuePage.test.tsx` | Vitest tests for `PublishQueuePage.tsx` | — |
| `pages/editor/PublishQueuePage.tsx` | Approved articles awaiting publish | `pages/editor/PublishQueuePage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/editor/ReviewQueuePage.test.tsx` | Vitest tests for `ReviewQueuePage.tsx` | — |
| `pages/editor/ReviewQueuePage.tsx` | Articles awaiting review | `pages/editor/ReviewQueuePage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/editor/ReviewWorkspacePage.test.tsx` | Vitest tests for `ReviewWorkspacePage.tsx` | — |
| `pages/editor/ReviewWorkspacePage.tsx` | Review one article and decide | `pages/editor/ReviewWorkspacePage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/public/ArticlePage.test.tsx` | Vitest tests for `ArticlePage.tsx` | — |
| `pages/public/ArticlePage.tsx` | Public article: body, like, comments, related, view count | `pages/public/ArticlePage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/public/AuthorPage.test.tsx` | Vitest tests for `AuthorPage.tsx` | — |
| `pages/public/AuthorPage.tsx` | Author profile and articles | `pages/public/AuthorPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/public/ForbiddenPage.tsx` | 403 screen | `routes/ProtectedRoute.tsx` |
| `pages/public/HomePage.test.tsx` | Vitest tests for `HomePage.tsx` | — |
| `pages/public/HomePage.tsx` | Home feed | `pages/public/HomePage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/public/LoginPage.test.tsx` | Vitest tests for `LoginPage.tsx` | — |
| `pages/public/LoginPage.tsx` | Login form | `pages/public/LoginPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/public/NotFoundPage.tsx` | 404 screen | `routes/AppRoutes.tsx` |
| `pages/public/PlaceholderPage.tsx` | "Coming soon" placeholder | `routes/AppRoutes.tsx` |
| `pages/public/RegisterPage.test.tsx` | Vitest tests for `RegisterPage.tsx` | — |
| `pages/public/RegisterPage.tsx` | Registration form | `pages/public/RegisterPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/public/SearchPage.test.tsx` | Vitest tests for `SearchPage.tsx` | — |
| `pages/public/SearchPage.tsx` | Search with filters and facets | `pages/public/SearchPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/public/TopicPages.test.tsx` | Vitest tests for `TopicPages.tsx` | — |
| `pages/public/TopicPages.tsx` | Category and tag feeds | `pages/public/TopicPages.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/writer/ArticleEditorPage.test.tsx` | Vitest tests for `ArticleEditorPage.tsx` | — |
| `pages/writer/ArticleEditorPage.tsx` | Editor: autosave, cover, tags, AI panel, submit | `components/ai/AiSuggestionPanel.test.tsx`, `pages/writer/ArticleEditorPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/writer/MyStoriesPage.test.tsx` | Vitest tests for `MyStoriesPage.tsx` | — |
| `pages/writer/MyStoriesPage.tsx` | Writer's stories by status | `pages/writer/MyStoriesPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/writer/VersionHistoryPage.test.tsx` | Vitest tests for `VersionHistoryPage.tsx` | — |
| `pages/writer/VersionHistoryPage.tsx` | Version list, diff and restore | `pages/writer/VersionHistoryPage.test.tsx`, `routes/AppRoutes.tsx` |
| `pages/writer/WriterStatsPage.test.tsx` | Vitest tests for `WriterStatsPage.tsx` | — |
| `pages/writer/WriterStatsPage.tsx` | Writer analytics | `pages/writer/WriterStatsPage.test.tsx`, `routes/AppRoutes.tsx`, `routes/statsRoutes.test.tsx` |
| `routes/AppRoutes.tsx` | All routes, guards and lazy pages | `App.tsx`, `routes/statsRoutes.test.tsx` |
| `routes/ProtectedRoute.test.tsx` | Vitest tests for `ProtectedRoute.tsx` | — |
| `routes/ProtectedRoute.tsx` | `ProtectedRoute` and `GuestOnlyRoute` | `routes/AppRoutes.tsx`, `routes/ProtectedRoute.test.tsx` |
| `routes/landing.ts` | Role landing pages and safe `?next=` | `components/articles/LikeButton.tsx`, `components/comments/CommentsSection.tsx`, `context/AuthProvider.tsx` and 3 more |
| `routes/navigation.ts` | Navigation groups per role | `components/layout/LeftRail.tsx`, `components/layout/TopBar.tsx`, `pages/public/HomePage.tsx`, `routes/statsRoutes.test.tsx` |
| `routes/statsRoutes.test.tsx` | Vitest tests for `statsRoutes.tsx` | — |
| `test/axe.ts` | Accessibility test helper | `pages/account/NotificationsPage.test.tsx`, `pages/admin/ActivityLogsPage.test.tsx`, `pages/admin/AdminDashboardPage.test.tsx` and 11 more |
| `test/comments.ts` | Comment test fixtures | `components/comments/CommentsSection.test.tsx`, `components/comments/FeedbackThread.test.tsx`, `components/notifications/NotificationBell.test.tsx` and 2 more |
| `test/fixtures.ts` | Shared test data | `components/ai/AiSuggestionPanel.test.tsx`, `components/articles/FeedItem.test.tsx`, `components/articles/LikeButton.test.tsx` and 20 more |
| `test/setup.ts` | Vitest setup (jest-dom, mocks) | — |
| `test/utils.tsx` | Render helpers with providers and router | `api/client.test.ts`, `components/ai/AiSuggestionPanel.test.tsx`, `components/articles/FeedItem.test.tsx` and 34 more |
| `types/index.ts` | TypeScript types for every API DTO | `api/admin.ts`, `api/ai.ts`, `api/analytics.ts` and 86 more |

## AI service

| File | Purpose | Imported by |
|----------------------|---------------------------------------|---------------------------------------|
| `.env.example` | Template for `AI_SERVICE_TOKEN`, `MODEL_DIR` | — |
| `.gitignore` | Ignores the BBC data and trained model files | — |
| `README.md` | AI service setup, training and evaluation | — |
| `app/__init__.py` | Package marker | — |
| `app/main.py` | Sonder AI service (docs/06, contract in docs/04 §13) | `tests/conftest.py` |
| `app/model.py` | Load the trained category pipeline and predict probabilities | `app/main.py`, `tests/test_api.py`, `tests/test_similarity_and_training.py` and 2 more |
| `app/similarity.py` | In-memory TF-IDF index of published articles for related-article suggestions (docs/06 §4) | `app/main.py`, `tests/test_similarity_and_training.py` |
| `app/tags.py` | Tag suggestion (docs/06 §3) | `app/main.py`, `tests/test_tags.py` |
| `app/text.py` | Text helpers shared by the classifier, tag extractor and similarity index | `app/model.py`, `app/similarity.py`, `app/tags.py`, `training/train.py` |
| `data/README.md` | Dataset layout and licence notes | — |
| `models/metadata.json` | Trained model metadata (version, scores, threshold) | — |
| `pytest.ini` | pytest settings | — |
| `reports/evaluation.md` | Model comparison and calibration report | — |
| `reports/metrics.csv` | Evaluation metrics table | — |
| `requirements.txt` | Pinned Python dependencies | — |
| `tests/__init__.py` | Test package marker | — |
| `tests/conftest.py` | Test fixtures: train a small model on the bundled sample corpus into a temp folder, so the tests never… | `tests/test_api.py` |
| `tests/demo_article.py` | The demo-script article (docs/09 §4 step 2), shared by tests and the demo check | `tests/test_tags.py` |
| `tests/test_api.py` | pytest tests | — |
| `tests/test_similarity_and_training.py` | pytest tests | — |
| `tests/test_tags.py` | pytest tests | — |
| `training/corpus.py` | Shared dataset helpers for train.py and evaluate.py | `tests/conftest.py`, `tests/test_similarity_and_training.py`, `training/evaluate.py`, `training/train.py` |
| `training/download_data.py` | Download the BBC News dataset into data/bbc/ (folder per label, one .txt per article) | — |
| `training/evaluate.py` | Evaluate the classifier against baselines (docs/06 §6) | — |
| `training/train.py` | Train the category classifier (docs/06 §1, §6) | `tests/conftest.py`, `tests/test_similarity_and_training.py`, `training/evaluate.py` |

