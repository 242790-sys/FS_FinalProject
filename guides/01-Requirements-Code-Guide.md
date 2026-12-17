---
title: "Sonder — Requirements-to-Code Guide"
subtitle: "Where each required feature lives in the source code and how it works"
---

# How to read this guide

This guide takes every feature and technical item that the course brief
(*Smart Content Publishing Platform: Requirements and Workflow*) and the report brief
(*ReportRequirements*) name explicitly, and shows where it is implemented in Sonder.
Requirement IDs (FR-xx, NFR-xx) come from `docs/01-product-requirements.md`, which copies
the IDs of the course brief so grading can be traced directly.

Each section has four parts:

1. **Requirement**: what the brief asks for, with its ID.
2. **Where it lives**: file paths relative to the `Project/` folder, with line numbers.
3. **Code excerpt**: a short piece copied from the source (trimmed with `// …`).
4. **How it works**: a plain-language explanation of the code and why it meets the requirement.

The guide ends with a traceability table that maps each requirement to its files and to the
automated tests that check it.

## The three parts of the system

| Part | Technology | Folder |
|---|---|---|
| Web client | React 19, TypeScript, Vite, React Router, Context API, Recharts, Axios | `frontend/` |
| REST API | NestJS 11, TypeORM, PostgreSQL 16, Passport-JWT, bcrypt, Multer | `backend/` |
| AI service | Python, FastAPI, scikit-learn (TF-IDF + Logistic Regression) | `ai-service/` |

![System architecture: browser, NestJS API, PostgreSQL and the Python AI service](../report/diagrams/01-system-architecture.png)

## Explicitly required items covered

From the functional requirements: registration and login (FR-01), roles (FR-02), article
management (FR-03), editorial workflow (FR-04), versioning (FR-05), comments and moderation
(FR-06), categories and tags (FR-07), search and discovery (FR-08), notifications (FR-09),
analytics dashboards (FR-10), AI classification (FR-11) and activity logging (FR-12).

From the technology table and the advanced-features list: JWT + bcrypt, role-based
authorization with NestJS guards, React Router protected routes, Context API state,
TypeORM with PostgreSQL, Recharts charts, Multer image uploads, pagination and sorting.

From the report brief (frontend and backend implementation sections): NestJS modules,
controllers, services, dependency injection, DTOs, `ValidationPipe`, middleware, guards,
error handling, REST APIs, components, hooks, form handling, client-side validation and API
integration. From the non-functional requirements: security (NFR-02), reliability (NFR-03),
data integrity (NFR-08), availability when the AI is down (NFR-09) and AI accuracy (NFR-10).
Testing, migrations, seeding and CI/CD are covered at the end.

# Backend architecture: modules, DI, controllers and services

**Requirement.** "The backend should follow NestJS modular architecture" (brief §5,
NFR-05/NFR-06). The report brief asks to explain NestJS modules, controllers, services and
dependency injection.

**Where it lives.**

- `backend/src/main.ts:10-29` — bootstrap.
- `backend/src/app.module.ts:36-92` — root module: database, rate limiter, feature modules, global guards.
- `backend/src/modules/*` — one folder per domain (17 modules).

```typescript
// backend/src/app.module.ts:40-91
TypeOrmModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService<AppConfig, true>) => ({
    type: 'postgres',
    url: config.get('database', { infer: true }).url,
    autoLoadEntities: true,
    synchronize: false,
    migrationsRun: false,
    retryAttempts: 3,
    logging: ['error'],
  }),
}),
// …
ActivityLogsModule, UsersModule, AuthModule, HealthModule, CategoriesModule,
TagsModule, UploadsModule, ArticlesModule, WorkflowModule, ReviewsModule,
SearchModule, ArticleVersionsModule, NotificationsModule, CommentsModule,
LikesModule, AiModule, AnalyticsModule,
],
providers: [
  // Order matters: rate limit, then authenticate, then authorise.
  { provide: APP_GUARD, useClass: ThrottlerGuard },
  { provide: APP_GUARD, useClass: JwtAuthGuard },
  { provide: APP_GUARD, useClass: RolesGuard },
  { provide: APP_PIPE, useFactory: createValidationPipe },
  { provide: APP_FILTER, useClass: AllExceptionsFilter },
  { provide: APP_INTERCEPTOR, useClass: ClassSerializerInterceptor },
],
```

**How it works.** `AppModule` is the root of the dependency-injection tree. Each feature
(articles, workflow, comments, AI …) is its own module with a controller (HTTP layer), a
service (business rules) and TypeORM entities. NestJS reads the constructor parameter types
and injects instances, for example `AuthService` receives the `User` repository, the
`DataSource`, `JwtService`, `ConfigService` and `ActivityLogService`
(`backend/src/modules/auth/auth.service.ts:81-87`). `synchronize: false` means the schema is
only ever changed by migrations, never by TypeORM guessing from entities.

Six cross-cutting concerns are registered globally with the `APP_*` tokens, so no controller
can forget them: rate limiting, authentication, role checks, validation, error formatting
and response serialisation (hiding fields such as `passwordHash`).

A controller only maps HTTP to service calls. For example, creating an article:

```typescript
// backend/src/modules/articles/articles.controller.ts:69-76
@Post()
@Roles(Role.WRITER, Role.ADMIN)
create(
  @CurrentUser() user: AuthUser,
  @Body() dto: CreateArticleDto,
): Promise<ArticleDetailDto> {
  return this.articles.create(user, dto);
}
```

`@CurrentUser()` (`backend/src/common/decorators/current-user.decorator.ts`) pulls the user
that the JWT guard attached to the request; `@Body()` is validated against the DTO before the
method runs.

## Middleware, Helmet and CORS

**Requirement.** Report brief §12 "Middleware"; NFR-02 security.
**Where it lives.** `backend/src/app.setup.ts:11-31`,
`backend/src/common/middleware/request-context.ts:11-32`.

```typescript
// backend/src/app.setup.ts:20-30
app.setGlobalPrefix(API_PREFIX);            // 'api/v1'
app.use(requestContext({ log: nodeEnv !== 'test' }));
app.use(helmet());
app.use(cookieParser());
app.enableCors({
  origin: config.get('corsOrigins', { infer: true }),
  credentials: true,
});
app.enableShutdownHooks();
```

**How it works.** Every request passes through Express middleware before reaching NestJS
guards. `requestContext` gives each request an id (returned as `X-Request-Id`) and logs
method, path, status and duration, but never bodies, tokens or cookies. `helmet()` adds
security headers. `cookieParser()` is needed to read the httpOnly refresh cookie. CORS only
allows the origins listed in the `CORS_ORIGINS` environment variable, with credentials, so
the browser may send the refresh cookie only from the real frontend.

# Authentication: JWT and bcrypt (FR-01)

**Requirement.** FR-01.1–FR-01.4: register with name, email and password; log in and out;
passwords hashed with bcrypt; JWT sessions. The brief: "The system shall use JWT
authentication to manage user sessions" and "JWT + bcrypt".

**Where it lives.**

| Concern | File |
|---|---|
| Hashing | `backend/src/common/security/password.ts:1-19` |
| Register / login / refresh | `backend/src/modules/auth/auth.service.ts:89-215` |
| Routes and cookie | `backend/src/modules/auth/auth.controller.ts:26-102` |
| Token verification | `backend/src/modules/auth/strategies/jwt.strategy.ts:17-52` |
| Global guard | `backend/src/common/guards/jwt-auth.guard.ts:11-70` |
| Password policy | `backend/src/common/validation/password-policy.ts:8-28` |

## Password hashing with bcrypt

```typescript
// backend/src/common/security/password.ts:3-19
export const BCRYPT_ROUNDS = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}
export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
/** Compared against when the email is unknown, so "no such user" and
 *  "wrong password" take about the same time. */
export const TIMING_DUMMY_HASH = '$2b$12$gX0RX…';
```

**How it works.** Passwords are hashed with bcrypt at cost 12 (2^12 rounds) and a random
salt; only the hash is stored in `users.password_hash`. The column is hidden from normal
queries and only selected explicitly during login (`WITH_SECRETS`, `auth.service.ts:54-67`).

## Registration

```typescript
// backend/src/modules/auth/auth.service.ts:89-125
async register(dto: RegisterDto, ip?: string): Promise<UserDto> {
  const email = dto.email.trim().toLowerCase();
  const passwordHash = await hashPassword(dto.password);
  try {
    const user = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(User);
      if (await repo.exists({ where: { email } })) throw this.emailTaken();
      const created = await repo.save(repo.create({
        name: dto.name.trim(), email, passwordHash,
        role: dto.role ?? Role.READER,
      }));
      await this.activityLogs.record({ actorId: created.id,
        action: ActivityAction.USER_REGISTERED, /* … */ }, manager);
      return created;
    });
    return toUserDto(user);
  } catch (error) {
    if (isUniqueViolation(error)) throw this.emailTaken();
    throw error;
  }
}
```

**How it works.** The email is normalised to lowercase, so `A@x.com` and `a@x.com` are the
same account (FR-01.1). The user row and its activity-log row are written in one
transaction. If two people register the same email at the same moment, the database unique
constraint (Postgres error `23505`) is turned into a clean `409 EMAIL_TAKEN`. The response is
a `UserDto`, which never contains the hash. `RegisterDto`
(`backend/src/modules/auth/dto/register.dto.ts:17-41`) only allows the roles `READER` or
`WRITER` to be chosen; Editor and Admin are granted by an admin.

## Login, access token and refresh cookie

```typescript
// backend/src/modules/auth/auth.service.ts:127-175
async login(dto: LoginDto, ip?: string): Promise<AuthSession> {
  const email = dto.email.trim().toLowerCase();
  const user = await this.users.findOne({ where: { email }, select: WITH_SECRETS });
  if (!user) {
    await verifyPassword(dto.password, TIMING_DUMMY_HASH);
    await this.recordLoginFailure(null, 'UNKNOWN_EMAIL', ipHash);
    throw INVALID_CREDENTIALS();
  }
  if (!(await verifyPassword(dto.password, user.passwordHash))) {
    await this.recordLoginFailure(user.id, 'WRONG_PASSWORD', ipHash);
    throw INVALID_CREDENTIALS();
  }
  if (!user.isActive) { /* … */ throw ACCOUNT_DEACTIVATED(); }
  const { token, expiresAt } = generateRefreshToken(user.id,
    this.config.get('auth', { infer: true }).refreshTtlMs);
  await this.users.update({ id: user.id },
    { refreshTokenHash: this.hash(token), lastLoginAt });
  // …
  return { accessToken: await this.signAccessToken(user),
           user: toUserDto(user), refreshToken: token, refreshExpiresAt: expiresAt };
}
```

```typescript
// backend/src/modules/auth/auth.controller.ts:86-101
private withCookie(res: Response, session: AuthSession): AuthResponseDto {
  res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, {
    ...this.cookieOptions(), expires: session.refreshExpiresAt,
  });
  return { accessToken: session.accessToken, user: session.user };
}
private cookieOptions(): CookieOptions {
  return { httpOnly: true,
    secure: this.config.get('nodeEnv', { infer: true }) === 'production',
    sameSite: 'strict', path: REFRESH_COOKIE_PATH };
}
```

**How it works.**

- Unknown email and wrong password give the same `401` message, "Email or password is
  incorrect." (FR-01.2). For an unknown email the code still runs a bcrypt comparison against
  a dummy hash, so response time does not reveal whether an email is registered.
- On success the server returns a short-lived **access JWT** (15 minutes, HS256) in the JSON
  body and sets a **refresh token** (7 days) in an `httpOnly`, `SameSite=strict` cookie that
  JavaScript cannot read (FR-01.4). Only a hash of the refresh token is stored in the database.
- `POST /auth/refresh` (`auth.service.ts:178-215`) checks the cookie, **rotates** it (issues a
  new one and stores its new hash) and returns a new access token. `POST /auth/logout` clears
  the stored hash and the cookie, so the old refresh token stops working.
- Failures are written to the activity log with an HMAC-hashed IP, never the raw IP.

## Verifying the JWT on each request

```typescript
// backend/src/modules/auth/strategies/jwt.strategy.ts:18-51
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService<AppConfig, true>,
              private readonly usersService: UsersService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get('auth', { infer: true }).accessSecret,
      algorithms: ['HS256'],
    });
  }
  async validate(payload: JwtPayload): Promise<AuthUser> {
    const state = typeof payload.sub === 'string'
      ? await this.usersService.getAuthState(payload.sub) : null;
    if (!state) throw new AppException(401, 'UNAUTHORIZED', 'Please log in to continue.');
    if (!state.isActive) throw new AppException(401, 'ACCOUNT_DEACTIVATED', /* … */);
    return { id: payload.sub, role: state.role };
  }
}
```

**How it works.** Passport reads `Authorization: Bearer <token>`, checks the signature with the
secret and rejects expired tokens. `validate()` then re-reads the user's current role and
active flag (cached for at most 30 seconds in `backend/src/modules/users/auth-state.cache.ts`).
This means that when an admin changes a role or deactivates a user (FR-02.5), the change
takes effect within 30 seconds instead of waiting for the token to expire.

`JwtAuthGuard` (`backend/src/common/guards/jwt-auth.guard.ts:17-33`) is registered globally:
**every** route requires a valid token unless it is marked `@Public()`. Forgetting a
decorator therefore fails closed (the route is protected), not open.

## Password policy

```typescript
// backend/src/common/validation/password-policy.ts:8-28
export function checkPasswordPolicy(password: unknown): string[] {
  if (typeof password !== 'string') return ['Password is required.'];
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(/* ≥ 8 characters */);
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) problems.push(/* ≤ 72 bytes */);
  if (!/\p{L}/u.test(password)) problems.push('Password must contain at least one letter.');
  if (!/\p{Nd}/u.test(password)) problems.push('Password must contain at least one digit.');
  return problems;
}
```

**How it works.** FR-01.1 requires at least 8 characters with a letter and a digit. The
72-byte cap exists because bcrypt ignores bytes after 72; refusing longer passwords avoids a
false sense of security. The rule is wrapped as the `@IsStrongPassword()` decorator used in
`RegisterDto`.

# Role-based access control (FR-01.5, FR-02)

**Requirement.** Four roles (FR-02.1); every protected endpoint declares its allowed roles and
a disallowed role gets `403` (FR-01.5); access is enforced on the server, "the UI hiding a
button is not the control" (FR-02.4). Brief §6: "NestJS Guards and Services should enforce
these permissions and transitions."

**Where it lives.**

- `backend/src/common/enums/role.enum.ts` — `ADMIN`, `EDITOR`, `WRITER`, `READER`.
- `backend/src/common/decorators/roles.decorator.ts` — `@Roles(...)`.
- `backend/src/common/guards/roles.guard.ts:16-45` — the check.
- Postgres enum `user_role` on `users.role`:
  `backend/src/database/migrations/1797120000000-InitUsersAndActivityLogs.ts`.

```typescript
// backend/src/common/guards/roles.guard.ts:19-44
canActivate(context: ExecutionContext): boolean {
  const required = this.reflector.getAllAndOverride<Role[] | undefined>(
    ROLES_KEY, [context.getHandler(), context.getClass()]);
  if (!required || required.length === 0) return true;

  const user = context.switchToHttp()
    .getRequest<Request & { user?: AuthUser }>().user;
  if (!user) throw new AppException(401, 'UNAUTHORIZED', 'Please log in to continue.');
  if (!required.includes(user.role)) {
    throw new AppException(403, 'FORBIDDEN',
      "Your role doesn't have access to this. Ask an administrator if you need it.");
  }
  return true;
}
```

**How it works.** `@Roles(Role.EDITOR, Role.ADMIN)` stores metadata on a controller or a
method. `RolesGuard` runs after `JwtAuthGuard` (order set in `app.module.ts:84-86`), reads that
metadata with the `Reflector`, and compares it with the role from the verified token. Examples
of how roles are declared:

| Endpoint | Roles | File |
|---|---|---|
| `POST /articles` | WRITER, ADMIN | `articles/articles.controller.ts:69-70` |
| `POST /articles/:id/review` | EDITOR, ADMIN | `reviews/article-workflow.controller.ts:48-49` |
| `POST /articles/:id/publish` | EDITOR, ADMIN | `reviews/article-workflow.controller.ts:68-69` |
| `GET /reviews/queue` | EDITOR, ADMIN | `reviews/reviews.controller.ts:12-17` |
| `/admin/users/*` | ADMIN (whole controller) | `users/admin-users.controller.ts:14-15` |
| `/admin/activity-logs` | ADMIN | `activity-logs/activity-logs.controller.ts:10-11` |
| `GET /analytics/admin` | ADMIN | `analytics/analytics.controller.ts:38-39` |

Role checks are only the first layer. Services also check **ownership**: a writer may edit
only their own article (`articles.service.ts:408-422`, `assertAuthor`), and an editor cannot
review their own article (`workflow/transitions.ts:193`). Someone else's unpublished
article returns `404`, not `403`, so the API does not reveal that it exists.

## Admin user management (FR-02.2, FR-02.3)

```typescript
// backend/src/modules/users/users.service.ts:169-180
async changeRole(adminId: string, targetId: string, role: Role): Promise<UserDto> {
  if (adminId === targetId) {
    throw new AppException(HttpStatus.FORBIDDEN, 'CANNOT_CHANGE_OWN_ROLE',
      "You can't change your own role. Ask another admin to do it.");
  }
  const result = await this.dataSource.transaction(async (manager) => { /* … */ });
```

```typescript
// backend/src/modules/categories/categories.service.ts:155-166
const rows: { count: number }[] = await manager.query(
  'SELECT COUNT(*)::int AS count FROM articles WHERE category_id = $1', [id]);
const inUse = Number(rows[0]?.count ?? 0);
if (inUse > 0) {
  throw new AppException(HttpStatus.CONFLICT, 'CATEGORY_IN_USE',
    `"${category.name}" is used by ${inUse} article… Move them to another category before deleting it.`);
}
```

**How it works.** FR-02.2 says an admin cannot demote or deactivate themselves; the service
refuses with a `403` (`changeRole` and the matching status check at
`users.service.ts:220`). The role change, the activity-log row and the clearing of the
target's refresh token happen in one transaction, so the user must log in again with the new
role. FR-02.3 says a category with articles cannot be deleted; the row is locked and counted
first, and the request fails with `409 CATEGORY_IN_USE`.

# Article management (FR-03)

**Requirement.** FR-03.1 create (status starts as `DRAFT`); FR-03.2 edit and delete own
drafts, soft delete; FR-03.3 save without publishing; FR-03.4 fields and limits (title ≤ 150,
excerpt ≤ 300, one category, 0–5 tags).

**Where it lives.**

| Concern | File |
|---|---|
| REST routes | `backend/src/modules/articles/articles.controller.ts:35-118` |
| Business logic | `backend/src/modules/articles/articles.service.ts:90-253` |
| Input DTO | `backend/src/modules/articles/dto/article-input.dto.ts:24-60` |
| Entity / relations | `backend/src/modules/articles/entities/article.entity.ts:22-112` |
| HTML sanitising | `backend/src/common/utils/html.ts:16-58` |
| Editor screen | `frontend/src/pages/writer/ArticleEditorPage.tsx` |
| My Stories | `frontend/src/pages/writer/MyStoriesPage.tsx` |

## The DTO: what a writer may send

```typescript
// backend/src/modules/articles/dto/article-input.dto.ts:20-59
/** `status`, `authorId`, `slug`, counters and dates are deliberately absent:
 *  `forbidNonWhitelisted` turns them into a 400. */
export class CreateArticleDto {
  @Transform(trim)
  @IsString({ message: 'Title must be text.' })
  @IsNotEmpty({ message: 'Add a title.' })
  @MaxLength(150, { message: 'Title can be at most 150 characters.' })
  title: string;

  @IsOptional() @Transform(trim) @ValidateIf((_o, v) => v !== null)
  @MaxLength(300, { message: 'Excerpt can be at most 300 characters.' })
  excerpt?: string | null;

  @IsOptional() @IsString() @MaxLength(BODY_HTML_MAX)
  bodyHtml?: string;

  @IsOptional() @ValidateIf((_o, v) => v !== null)
  @IsUUID('all', { message: 'categoryId must be a category id.' })
  categoryId?: string | null;

  @IsOptional() @IsArray() @ArrayMaxSize(50)
  @IsString({ each: true }) @MaxLength(TAG_NAME_MAX, { each: true })
  tags?: string[];
}
```

**How it works.** The DTO lists the only fields a writer may set. Because the global
`ValidationPipe` uses `forbidNonWhitelisted`, sending `status: "PUBLISHED"` in a create or
update request returns `400`; the status can only change through the workflow endpoints
(FR-04.1). This is tested in `backend/test/workflow.e2e-spec.ts:160`.

## Create, update and soft delete

```typescript
// backend/src/modules/articles/articles.service.ts:90-123
async create(actor: AuthUser, dto: CreateArticleDto): Promise<ArticleDetailDto> {
  const tags = normalizeTagList(dto.tags ?? []);
  const content = buildArticleContent(dto.bodyHtml ?? '');
  const id = await this.dataSource.transaction(async (manager) => {
    if (dto.categoryId) await this.assertCategory(dto.categoryId, manager);
    const repo = manager.getRepository(Article);
    const article = await repo.save(repo.create({
      authorId: actor.id, title: dto.title,
      excerpt: emptyToNull(dto.excerpt),
      categoryId: dto.categoryId ?? null,
      status: ArticleStatus.DRAFT,
      ...content,
    }));
    const tagSlugs = await this.replaceTags(article.id, tags, manager);
    await this.afterSave(manager, article, actor, 'CREATE', tagSlugs);
    await this.activityLogs.record({ actorId: actor.id,
      action: ActivityAction.ARTICLE_CREATED, /* … */ }, manager);
    return article.id;
  });
  return toArticleDetailDto(await this.loadOrFail(id));
}
```

```typescript
// backend/src/modules/articles/articles.service.ts:146-194 (update, trimmed)
const article = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
this.assertAuthor(actor, article);          // only the author edits
assertAuthorCanEdit(article.status);        // only DRAFT or CHANGES_REQUESTED
// … build the patch from the fields that were sent …
const result = await repo.createQueryBuilder().update(Article).set(patch)
  .where('id = :id AND status = :from AND deleted_at IS NULL', { id, from })
  .execute();
if (!result.affected) {
  throw new AppException(HttpStatus.CONFLICT, 'CONFLICT',
    'This article changed while you were saving. Reload it and try again.');
}
const to = await this.workflow.reopenOnEditWithin(manager, article, actor);
```

```typescript
// backend/src/modules/articles/articles.service.ts:225-241 (remove)
if (!canDelete(actor, article)) {
  if (article.authorId !== actor.id) throw articleNotFound();
  throw new AppException(HttpStatus.CONFLICT, 'ARTICLE_LOCKED',
    'Only drafts can be deleted. This article has already been submitted.');
}
await repo.softDelete({ id });
```

**How it works.**

- **Create** always sets `status: DRAFT` on the server, whatever the client sends (FR-03.1).
  The body HTML goes through `buildArticleContent`, which sanitises it with `sanitize-html`
  (`common/utils/html.ts:57`) and stores a plain-text copy (`body_text`) and reading time
  for search and word counting.
- **Update** is the "save draft" action (FR-03.3): it never changes the status from DRAFT. It
  locks the row (`pessimistic_write`), checks author and status, and writes with a guarded
  `UPDATE … WHERE status = :from`. If an editor changed the status at the same moment, zero
  rows match and the writer gets a clear `409` instead of overwriting a submitted article.
  Saving a `CHANGES_REQUESTED` article moves it back to `DRAFT` through the workflow service
  (FR-04.4).
- **Delete** is a soft delete (`deleted_at` is set by `@DeleteDateColumn`,
  `article.entity.ts:110`), so history and logs stay consistent (FR-03.2, NFR-08).

## Entity relationships (TypeORM)

```typescript
// backend/src/modules/articles/entities/article.entity.ts:22-50
@Entity({ name: 'articles' })
export class Article {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ name: 'author_id', type: 'uuid' }) authorId: string;
  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author_id' }) author?: User;

  @Column({ name: 'category_id', type: 'uuid', nullable: true }) categoryId: string | null;
  @ManyToOne(() => Category, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'category_id' }) category?: Category | null;

  @ManyToMany(() => Tag)
  @JoinTable({ name: 'article_tags',
    joinColumn: { name: 'article_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'tag_id', referencedColumnName: 'id' } })
  tags?: Tag[];

  @Column({ type: 'varchar', length: 150 }) title: string;
  // …
}
```

**How it works.** The brief lists "TypeORM: database operations and relationships". Each
article belongs to one user (author) and at most one category (`ManyToOne`, FR-07.1), and has
many tags through the `article_tags` join table (`ManyToMany`, FR-07.3). `RESTRICT` means a
user or category with articles cannot be hard-deleted by accident (NFR-08).

![Entity-relationship diagram](../report/diagrams/03-erd.png)

# Editorial workflow and state transitions (FR-04)

**Requirement.** FR-04.1 six statuses (`DRAFT`, `UNDER_REVIEW`, `CHANGES_REQUESTED`,
`APPROVED`, `PUBLISHED`, `REJECTED`) and the only way to change status is through workflow
endpoints; FR-04.2 review queue; FR-04.3 approve / reject / request changes, each creating an
`article_reviews` row, with feedback required for request-changes and reject; FR-04.4 writer
resubmits; FR-04.5 only `APPROVED` articles can be published (else `409`). FR-03.5: submit
requires a title, a body of at least 200 words and a category, otherwise `422` listing the
missing fields. Brief §6: "NestJS Guards and Services should enforce these permissions and
transitions."

**Where it lives.**

| Concern | File |
|---|---|
| State machine table and rule checks | `backend/src/modules/workflow/transitions.ts:17-247` |
| Transaction and side effects | `backend/src/modules/workflow/workflow.service.ts:109-355` |
| HTTP routes | `backend/src/modules/reviews/article-workflow.controller.ts:24-77` |
| Review queue | `backend/src/modules/reviews/reviews.controller.ts:12-30` |
| Review row entity | `backend/src/modules/reviews/entities/article-review.entity.ts` |
| Editor screen | `frontend/src/pages/editor/ReviewWorkspacePage.tsx`, `frontend/src/components/reviews/ReviewActions.tsx` |

![Article status state machine](../report/diagrams/10-workflow-state.png)

## The transition table

```typescript
// backend/src/modules/workflow/transitions.ts:17-55
export const TRANSITIONS = {
  SUBMIT:          { from: [ArticleStatus.DRAFT], to: ArticleStatus.UNDER_REVIEW,
                     roles: [Role.WRITER, Role.ADMIN], authorOnly: true },
  APPROVE:         { from: [ArticleStatus.UNDER_REVIEW], to: ArticleStatus.APPROVED,
                     roles: [Role.EDITOR, Role.ADMIN], notAuthor: true },
  REQUEST_CHANGES: { from: [ArticleStatus.UNDER_REVIEW], to: ArticleStatus.CHANGES_REQUESTED,
                     roles: [Role.EDITOR, Role.ADMIN], notAuthor: true, feedback: true },
  REJECT:          { from: [ArticleStatus.UNDER_REVIEW], to: ArticleStatus.REJECTED,
                     roles: [Role.EDITOR, Role.ADMIN], notAuthor: true, feedback: true },
  REOPEN_ON_EDIT:  { from: [ArticleStatus.CHANGES_REQUESTED], to: ArticleStatus.DRAFT,
                     roles: [Role.WRITER, Role.ADMIN], authorOnly: true },
  PUBLISH:         { from: [ArticleStatus.APPROVED], to: ArticleStatus.PUBLISHED,
                     roles: [Role.EDITOR, Role.ADMIN] },
} as const satisfies Record<string, TransitionRule>;
```

**How it works.** The whole state machine is one data table. Each entry says which statuses
an action may start from, the status it leads to, which roles may perform it, and extra
conditions: `authorOnly` (only the writer of the article), `notAuthor` (an editor may not
review their own article), and `feedback` (a note is required). Because `PUBLISH` lists only
`APPROVED` in `from`, it is impossible to publish a draft (FR-04.5).

## The rule check

```typescript
// backend/src/modules/workflow/transitions.ts:166-201
export function assertTransitionAllowed(action, actor, article, payload = {}) {
  const rule = ruleFor(action);
  const isAuthor = article.authorId === actor.id;
  if (!rule.roles.includes(actor.role)) {
    if (!isAuthor && actor.role === Role.WRITER) throw articleNotFound();
    throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'You do not have permission to do that.');
  }
  if (rule.authorOnly && !isAuthor) { /* 403 NOT_ARTICLE_AUTHOR or 404 */ }
  if (rule.notAuthor && isAuthor) throw cannotReviewOwnArticle();     // 403
  if (!rule.from.includes(article.status)) {
    throw invalidTransition(action, article.status);                  // 409
  }
  if (rule.feedback && !(payload.feedback ?? '').trim()) {
    throw feedbackRequired();                                         // 400
  }
  return rule;
}
```

```typescript
// backend/src/modules/workflow/transitions.ts:216-237 (submit preconditions)
export function submitProblems(article: SubmitCandidate): ErrorDetail[] {
  const problems: ErrorDetail[] = [];
  if (!article.title?.trim()) problems.push({ field: 'title', message: 'Add a title.' });
  const words = countWords(article.bodyText);
  if (words < MIN_SUBMIT_WORDS) {
    problems.push({ field: 'bodyHtml',
      message: `Body needs at least ${MIN_SUBMIT_WORDS} words — currently ${words}.` });
  }
  if (!article.categoryId) problems.push({ field: 'categoryId', message: 'Add a category.' });
  if (article.tagCount > MAX_TAGS) problems.push({ field: 'tags', /* … */ });
  return problems;
}
```

**How it works.** The check is a pure function (no database), so it is fully unit-tested in
`transitions.spec.ts`. It checks in a fixed order: role, ownership, current status, payload.
Each failure has a distinct HTTP status and error code, and the `409` message names the
current status and what would make the action possible, e.g. "This article is a draft.
Submit it for review before approving." `submitProblems` returns **all** missing items at
once, which become a `422 ARTICLE_INCOMPLETE` with a `details` list (FR-03.5).

## One transaction per transition

```typescript
// backend/src/modules/workflow/workflow.service.ts:115-157
const article = await this.dataSource.getRepository(Article).findOne({ where: { id: articleId } });
if (!article) throw articleNotFound();
assertTransitionAllowed(action, actor, article, payload);
// …
if (action === 'SUBMIT') {
  const tagCount = await this.countTags(articleId, this.dataSource.manager);
  const problems = submitProblems({ ...article, tagCount });
  if (problems.length) throw articleIncomplete(problems);
  classification = await this.classifySafely(article);   // AI, outside the transaction
}
await this.dataSource.transaction(async (manager) => {
  await this.apply(manager, article, action, actor, payload, classification);
  if (action === 'APPROVE' && payload.publish) {
    const approved = { ...article, status: ArticleStatus.APPROVED };
    assertTransitionAllowed('PUBLISH', actor, approved);
    await this.apply(manager, approved, 'PUBLISH', actor, {}, null);
  }
});
```

```typescript
// backend/src/modules/workflow/workflow.service.ts:336-355
private async guardedUpdate(manager, id, action, from, to, extra): Promise<void> {
  const result = await manager.createQueryBuilder().update(Article)
    .set({ ...extra, status: to, updatedAt: () => 'now()' })
    .where('id = :id AND status = :from AND deleted_at IS NULL', { id, from })
    .execute();
  if (result.affected) return;
  const now = await manager.getRepository(Article).findOne({ where: { id } });
  if (!now) throw articleNotFound();
  throw invalidTransition(action, now.status);
}
```

**How it works.** `WorkflowService` is the only code that writes `articles.status`. For each
action, `apply()` (`workflow.service.ts:202-330`) performs, **in a single database
transaction**:

1. the guarded status update shown above (if two editors click "Approve" at the same time,
   only one `UPDATE` matches `status = UNDER_REVIEW`; the other gets `409`);
2. a version snapshot (on submit and publish, FR-05.1);
3. an `article_reviews` row for approve / request changes / reject (FR-04.3);
4. notifications for the writer or the editors (FR-09);
5. an activity-log row (FR-12).

If any step fails, everything rolls back, so there is never a published article without a
log entry or a review decision without its notification (NFR-03). On publish, a unique slug
is allocated under a Postgres advisory lock (`workflow.service.ts:358-370`). The AI
classification is fetched *before* the transaction and failure is ignored
(`classifySafely`, line 385), so a slow or broken AI service never blocks a submit (NFR-09).

## The REST endpoints

```typescript
// backend/src/modules/reviews/article-workflow.controller.ts:28-77 (shape)
@Post(':id/submit')        @Roles(Role.WRITER, Role.ADMIN)   // SUBMIT
@Post(':id/review/start')  @Roles(Role.EDITOR, Role.ADMIN)   // "An editor is reviewing X"
@Post(':id/review')        @Roles(Role.EDITOR, Role.ADMIN)   // APPROVED | CHANGES_REQUESTED | REJECTED
@Get(':id/reviews')        @Roles(Role.WRITER, Role.EDITOR, Role.ADMIN)  // decision history
@Post(':id/publish')       @Roles(Role.EDITOR, Role.ADMIN)   // PUBLISH
```

The review queue (`GET /reviews/queue`) lists `UNDER_REVIEW` articles oldest first
(FR-04.2). In the browser, `ReviewActions.tsx` shows Approve / Request changes / Reject and
opens `FeedbackDialog.tsx`, which will not submit an empty note for the two decisions that
need one; the server enforces the same rule.

# Content versioning (FR-05)

**Requirement.** FR-05.1 save a version snapshot (title, excerpt, body, category, tags) on a
content-changing save, submit, restore and publish; FR-05.2 record date and author; FR-05.3
list and view previous versions; FR-05.4 restore by copying the snapshot into `articles` and
recording a new version, "history is never rewritten". The brief: "Keep the article's current
content separate from its version history."

**Where it lives.**

| Concern | File |
|---|---|
| Snapshot SQL and service | `backend/src/modules/versions/versions.service.ts:27-131` |
| Restore | `backend/src/modules/versions/version-restore.service.ts:52-135` |
| Routes | `backend/src/modules/versions/versions.controller.ts:28-64` |
| Append-only trigger | `backend/src/database/migrations/1797379200000-ArticleVersions.ts`, fixed in `1797724900000-FixAppendOnlyTrigger.ts:14-33` |
| History screen with diff | `frontend/src/pages/writer/VersionHistoryPage.tsx`, `frontend/src/components/versions/VersionDiff.tsx` |

```typescript
// backend/src/modules/versions/versions.service.ts:27-41
export const SNAPSHOT_SQL = `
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
  RETURNING version_number`;
```

**How it works.** Current content lives in `articles`; history lives in a separate
`article_versions` table, as the brief recommends. One SQL statement increments the
article's `current_version` and inserts a copy of the current row, so version numbers can
never be duplicated even under concurrent saves. Each row stores `created_by` and
`created_at` (FR-05.2) and a `reason` (`SAVE`, `SUBMIT`, `PUBLISH`, `RESTORE`).
`snapshotIfChanged()` (lines 91-110) compares the current content with the latest version
and skips a snapshot when nothing changed, so pressing Save twice does not create an
identical version.

```sql
-- backend/src/database/migrations/1797724900000-FixAppendOnlyTrigger.ts:15-31 (trimmed)
CREATE OR REPLACE FUNCTION "forbid_append_only_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND NOT EXISTS (SELECT 1 FROM "articles" WHERE "id" = OLD."article_id") THEN
    RETURN OLD; -- ON DELETE CASCADE from a hard-deleted article
  END IF;
  -- …
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END; $$
```

**How it works.** "History is never rewritten" is enforced by the database itself: a trigger
on `article_versions` (and on `article_reviews`) raises an error on any `UPDATE` or `DELETE`.
Even a bug in the API could not edit an old version.

```typescript
// backend/src/modules/versions/version-restore.service.ts:57-119 (trimmed)
await this.dataSource.transaction(async (manager) => {
  const article = await repo.findOne({ where: { id: articleId }, lock: { mode: 'pessimistic_write' } });
  if (!article) throw articleNotFound();
  assertCanRestore(actor, article);
  const version = await this.versions.findOne(manager, articleId, versionNumber);
  if (!version) throw versionNotFound();
  await repo.createQueryBuilder().update(Article).set({
      title: version.title, excerpt: version.excerpt, categoryId,
      ...buildArticleContent(version.bodyHtml), updatedAt: () => 'now()' })
    .where('id = :id AND status = :from AND deleted_at IS NULL', { id: articleId, from })
    .execute();
  await this.tags.replaceArticleTags(articleId, tagsFromSlugs(version.tagSlugs), manager);
  // …
  const newVersion = await this.versions.snapshot(manager, article, 'RESTORE', actor.id, versionNumber);
  await this.activityLogs.record({ /* ARTICLE_VERSION_RESTORED, from, to */ }, manager);
});
```

**How it works.** Restoring does not delete newer versions. It copies the old snapshot into
`articles` and then records a **new** version with `restored_from = N` ("Restored from vN",
FR-05.4). Only the author (while the article is editable) or an admin may restore
(`assertCanRestore` in `version-rules.ts`). The frontend `VersionDiff.tsx` shows a
word-level diff between any version and the current content (FR-05.3).

# Comments, likes and moderation (FR-06)

**Requirement.** FR-06.1 logged-in users comment on published articles (1–2000 chars, one
level of replies); FR-06.2 a separate editorial feedback thread between writer and editor;
FR-06.3 paginated public comments; FR-06.4 editors and admins can hide or delete comments.
The brief: "Authorized users shall be able to moderate or remove inappropriate comments."

**Where it lives.**

| Concern | File |
|---|---|
| Routes | `backend/src/modules/comments/comments.controller.ts:32-110` |
| Service | `backend/src/modules/comments/comments.service.ts:51-400` |
| Per-user rate limit | `backend/src/modules/comments/comment-throttle.guard.ts:17-39` |
| Likes | `backend/src/modules/likes/likes.service.ts:13-70` |
| UI | `frontend/src/components/comments/CommentsSection.tsx`, `FeedbackThread.tsx`, `frontend/src/pages/editor/ModerationPage.tsx`, `frontend/src/components/articles/LikeButton.tsx` |

```typescript
// backend/src/modules/comments/comments.service.ts:135-181 (createPublic, trimmed)
return this.dataSource.transaction(async (manager) => {
  const article = await manager.getRepository(Article).findOne({ where: { id: articleId } });
  if (!article) throw articleNotFound();
  if (article.status !== ArticleStatus.PUBLISHED) throw commentsClosed(article.status);
  const parent = await this.checkParent(manager, dto.parentId, articleId, CommentType.PUBLIC);
  const comment = await this.insert(manager, actor, articleId, CommentType.PUBLIC, dto);
  const [bumped] = await manager.query(
    `UPDATE articles SET comment_count = comment_count + 1
      WHERE id = $1 AND status = 'PUBLISHED' AND deleted_at IS NULL RETURNING id`,
    [articleId]);
  if (!bumped.length) throw commentsClosed(ArticleStatus.DRAFT);
  await this.notifyThread(manager, actor, { /* notify author or parent commenter */ });
  return this.reload(manager, comment.id);
});
```

**How it works.** A public comment is accepted only on a `PUBLISHED` article; otherwise the
API returns `409 COMMENTS_CLOSED`. `checkParent` allows one level of replies only (a reply to
a reply is refused). The counter `comment_count` on the article is updated in the same
transaction, and the article author (or the person being replied to) gets a notification.
`EDITORIAL` comments use the same table with a different `type` and are visible only to the
author, editors and admins (FR-06.2). `PATCH /comments/:id/moderate` (EDITOR, ADMIN)
hides or restores a comment; hidden comments are shown as "Removed by a moderator" (FR-06.4).
Comment posting is limited to 10 per minute **per user** by `CommentThrottleGuard`.

```typescript
// backend/src/modules/likes/likes.service.ts:17-32
like(actor: AuthUser, articleId: string): Promise<void> {
  return this.dataSource.transaction(async (manager) => {
    await this.assertPublished(manager, articleId);
    const inserted: unknown[] = await manager.query(
      `INSERT INTO article_likes (article_id, user_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING article_id`, [articleId, actor.id]);
    if (inserted.length) {
      await manager.query(`UPDATE articles SET like_count = like_count + 1 WHERE id = $1`, [articleId]);
    }
  });
}
```

**How it works.** The primary key `(article_id, user_id)` makes a like idempotent: clicking
twice inserts nothing the second time, and the counter only moves when a row was really
inserted. Likes feed the "engagement" numbers on the analytics dashboards.

# Categories and tags (FR-07)

**Requirement.** FR-07.1 exactly one category per article; FR-07.2 free-text tags normalised
to a lowercase slug and created on the fly; FR-07.3 up to 5 tags via `article_tags`; FR-07.4
AI suggests category and tags (see the AI chapter).

**Where it lives.** `backend/src/modules/tags/tag-normalize.ts`,
`backend/src/modules/tags/tags.service.ts`, `backend/src/modules/categories/*`,
`backend/src/modules/articles/entities/article.entity.ts:34-47`,
`frontend/src/components/articles/TagInput.tsx`, `frontend/src/pages/admin/TaxonomyPage.tsx`.

**How it works.** `normalizeTagList()` trims each tag, turns it into a lowercase slug
("Machine Learning" → `machine-learning`) and removes duplicates. `TagsService` upserts the
tags and replaces the rows in `article_tags` inside the caller's transaction. The 5-tag
limit is checked on save (`TOO_MANY_TAGS`) and again on submit (`submitProblems`). The
category is a single nullable foreign key; admins manage the category list on the Taxonomy
page (`POST/PATCH/DELETE /categories`, ADMIN only).

# Search, filters, pagination and sorting (FR-08)

**Requirement.** FR-08.1 full-text search on title, excerpt and body ranked by relevance;
FR-08.2 filters by category, tags, author and date range, combinable with search; FR-08.4
pagination (`page`, `limit` default 10 max 50) and sorting (`newest`, `oldest`, `popular`,
`relevance`). The advanced-features list: "Search articles by title, category, tags, and
author" and "Display articles in manageable pages and sort results."

**Where it lives.**

| Concern | File |
|---|---|
| Generated `tsvector` column and GIN index | `backend/src/database/migrations/1797206400000-CategoriesTagsArticles.ts:62-66, 119` |
| Filters and sort allow-list | `backend/src/modules/articles/article-search.ts:12-200` |
| Query execution | `backend/src/modules/articles/articles.service.ts:337-400` |
| Pagination DTO | `backend/src/common/dto/pagination-query.dto.ts`, `paginated-response.dto.ts` |
| UI | `frontend/src/pages/public/SearchPage.tsx`, `frontend/src/components/search/SearchFilters.tsx`, `Highlight.tsx`, `frontend/src/components/ui/Pagination.tsx` |

```sql
-- backend/src/database/migrations/1797206400000-CategoriesTagsArticles.ts:62-66, 119
"search_vector" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', "title"), 'A')
 || setweight(to_tsvector('english', coalesce("excerpt", '')), 'B')
 || setweight(to_tsvector('english', "body_text"), 'C')
) STORED,
-- …
CREATE INDEX "idx_articles_search" ON "articles" USING GIN ("search_vector")
```

```typescript
// backend/src/modules/articles/article-search.ts:155-195 (trimmed)
export function buildArticleFilters(filters: ArticleFilters): WhereClause[] {
  const clauses: WhereClause[] = [
    { sql: 'a.status = :published', params: { published: ArticleStatus.PUBLISHED } },
    { sql: 'a.deleted_at IS NULL', params: {} },
  ];
  const q = normalizeSearchText(filters.q);
  if (q) clauses.push({ sql: `a.search_vector @@ ${TS_QUERY}`, params: { q } });
  if (filters.category) clauses.push({
    sql: 'a.category_id IN (SELECT c.id FROM categories c WHERE c.slug = :category)',
    params: { category: filters.category } });
  // tags: EXISTS (…) for "any", count(*) = :tagCount for "all"
  if (filters.author) clauses.push({ sql: 'a.author_id = :author', params: { author: filters.author } });
  // from / to date range on published_at …
  return clauses;
}
```

```typescript
// backend/src/modules/articles/article-search.ts:61-99 (sort allow-list, trimmed)
export const POPULAR_SCORE = '(a.view_count + 3 * a.like_count + 2 * a.comment_count)';
export const SORT_SPECS = {
  newest:    { order: [['a.published_at', 'DESC'], ['a.id', 'DESC']] },
  oldest:    { order: [['a.published_at', 'ASC'],  ['a.id', 'ASC']] },
  popular:   { select: { expression: POPULAR_SCORE, alias: 'sort_key' }, order: [/* … */] },
  relevance: { select: { expression: `ts_rank_cd(a.search_vector, ${TS_QUERY})`,
               alias: 'sort_key' }, order: [/* … */] },
};
```

**How it works.** PostgreSQL keeps a weighted search vector for every article automatically
(title weighs more than excerpt, which weighs more than body), and the GIN index makes the
`@@` match fast (NFR-01). The user's text is parsed with `websearch_to_tsquery`, which accepts
Google-style input ("quotes", `-exclude`) and never throws on odd input. Filters are fixed SQL
fragments with **bound parameters**; user text is never concatenated into SQL, which prevents
SQL injection. Sorting uses an allow-list, so `sort=anything` simply falls back to the
default. `listPublished()` counts the total, fetches one page of ids with `OFFSET/LIMIT`, then
loads those articles and a highlighted snippet (`ts_headline`) for the search result list.
The response always has the shape `{ data, meta: { page, limit, total, totalPages } }`.

## Related articles (FR-08.3)

Related articles come from the AI similarity endpoint, with a fallback to shared tags when
the AI is unavailable; see the AI chapter (`backend/src/modules/ai/related.service.ts:45-73`).

# Notifications (FR-09)

**Requirement.** Notify the writer when review starts (FR-09.1), on each decision (FR-09.2)
and on publish (FR-09.3); a bell with an unread count and a panel, mark one or all as read
(FR-09.4); editors notified of new submissions (FR-09.5). Advanced feature: "Notify writers
about editorial decisions."

**Where it lives.**

| Concern | File |
|---|---|
| Writing notifications | `backend/src/modules/notifications/notifications.service.ts:37-78` |
| Port used by the workflow | `backend/src/modules/workflow/ports/notifications.port.ts` |
| Routes | `backend/src/modules/notifications/notifications.controller.ts:15-45` |
| Polling provider | `frontend/src/context/NotificationProvider.tsx:37-66` |
| Bell UI | `frontend/src/components/notifications/NotificationBell.tsx`, `frontend/src/pages/account/NotificationsPage.tsx` |

```typescript
// backend/src/modules/notifications/notifications.service.ts:46-78
async notify(manager: EntityManager, input: NotifyInput): Promise<void> {
  let roleUserIds: string[] = [];
  if (input.role) {
    const rows: { id: string }[] = await manager.query(
      `SELECT id FROM users WHERE role = $1 AND is_active ORDER BY created_at, id`, [input.role]);
    roleUserIds = rows.map((r) => r.id);
  }
  const recipients = resolveRecipients({ recipientIds: input.recipientIds, roleUserIds,
    excludeIds: input.excludeIds, actorId: input.actorId });
  if (!recipients.length) return;
  await manager.createQueryBuilder().insert().into(Notification)
    .values(recipients.map((recipientId) => ({ recipientId, type: input.type,
      title: clampTitle(input.title), link: input.link, articleId: input.articleId })))
    .execute();
}
```

**How it works.** The workflow calls `notify()` with **its own transaction manager**
(see `workflow.service.ts:238-246`, where a submit notifies all editors with
`role: Role.EDITOR` and the title "New submission: …"). The notification rows therefore
commit or roll back together with the status change. `resolveRecipients` removes duplicates
and never notifies the person who performed the action. The workflow depends on an abstract
`NotificationsPort`, and `NotificationsService` is bound to it, which keeps the workflow
module decoupled (dependency inversion).

```tsx
// frontend/src/context/NotificationProvider.tsx:37-66 (trimmed)
useEffect(() => {
  if (!userId) return;
  let timer: number | undefined;
  const start = () => { if (timer === undefined)
    timer = window.setInterval(() => void refresh(), POLL_INTERVAL_MS); };   // 30 s
  const stop = () => { if (timer !== undefined) window.clearInterval(timer); timer = undefined; };
  const onVisibility = () => { if (document.hidden) stop(); else { void refresh(); start(); } };
  void refresh();
  if (!document.hidden) start();
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('focus', onFocus);
  return () => { stop(); /* remove listeners */ };
}, [userId, refresh]);
```

**How it works.** In the browser, `NotificationProvider` (Context API) polls
`GET /notifications/unread-count` every 30 seconds, pauses when the tab is hidden and
refreshes when the tab regains focus. The bell in the top bar reads the count from this
context and the panel calls `PATCH /notifications/:id/read` and `PATCH /notifications/read-all`.

# Image uploads with Multer

**Requirement.** Technology table: "File Upload — Multer — Article image uploads." Advanced
feature: "Writers can upload article cover images." FR-03.4: cover image field.

**Where it lives.**

| Concern | File |
|---|---|
| Multer interceptor | `backend/src/modules/uploads/image-upload.interceptor.ts:26-85` |
| Magic-byte type check | `backend/src/modules/uploads/image-type.ts:20-33` |
| Re-encode and store | `backend/src/modules/uploads/uploads.service.ts:51-95` |
| Cover route | `backend/src/modules/articles/articles.controller.ts:98-109` |
| UI | `frontend/src/components/articles/CoverImage.tsx`, `frontend/src/pages/writer/ArticleEditorPage.tsx` |

```typescript
// backend/src/modules/uploads/image-upload.interceptor.ts:31-60
constructor(uploads: UploadsService) {
  this.maxBytes = uploads.maxBytes;
  this.handler = multer({
    storage: memoryStorage(),
    limits: { fileSize: this.maxBytes, files: 1, fields: 5, parts: 6 },
  }).single(UPLOAD_FIELD);
}
async intercept(context: ExecutionContext, next: CallHandler) {
  const req = context.switchToHttp().getRequest<Request>();
  const res = context.switchToHttp().getResponse<Response>();
  await new Promise<void>((resolve, reject) => {
    this.handler(req, res, (error: unknown) =>
      error ? reject(this.toAppException(error)) : resolve());
  });
  if (!req.file) throw new AppException(HttpStatus.BAD_REQUEST, 'FILE_REQUIRED', 'Choose an image to upload.');
  return next.handle();
}
```

```typescript
// backend/src/modules/uploads/image-type.ts:20-33
export function detectImageKind(buf: Buffer): ImageKind | null {
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'jpg';            // JPEG
  if (startsWith(buf, PNG_SIGNATURE)) return 'png';                 // PNG
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) &&
      startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp';  // "RIFF….WEBP"
  return null;
}
```

```typescript
// backend/src/modules/articles/articles.controller.ts:98-109
/** multipart/form-data, field `file`: JPG/PNG/WebP up to UPLOAD_MAX_BYTES. */
@Post(':id/cover')
@Roles(Role.WRITER, Role.ADMIN)
@HttpCode(HttpStatus.OK)
@UseInterceptors(ImageUploadInterceptor)
uploadCover(@CurrentUser() user: AuthUser,
            @Param('id', uuidParam('Article')) id: string,
            @UploadedFile() file: Express.Multer.File): Promise<ArticleDetailDto> {
  return this.articles.setCover(user, id, file.buffer);
}
```

**How it works.** Multer parses the `multipart/form-data` request into memory, with a size
limit (too large → `413 FILE_TOO_LARGE`) and exactly one file. The server then ignores the
file name and the browser's `Content-Type` and checks the first bytes of the file ("magic
bytes"); anything other than JPEG, PNG or WebP (for example an SVG with a script, or an
`.exe` renamed to `.jpg`) is rejected with `415`. `UploadsService.saveImage` re-encodes the
image with `sharp` to WebP, limits its width and strips EXIF/GPS metadata, then stores it
under a random file name. `setCover` checks that the caller is the author and the article is
still editable, saves the new URL and deletes the previous file.

# AI-based content classification (FR-11, NFR-10)

**Requirement.** FR-11.1 send title and plain-text body to the AI service on demand and on
submit; FR-11.2 suggest a top category with confidence, up to 3 alternatives and up to 5 tags;
FR-11.3 recommend up to 4 related articles; FR-11.4 suggestions are chips, nothing is applied
until the writer clicks, and acceptance is recorded; FR-11.5 the AI never approves or
publishes. NFR-09: the API keeps working if the AI is down. NFR-10: evaluated with accuracy,
precision, recall, F1 and a confusion matrix. Technology table: "Python NLP model or
suitable classification API."

**Where it lives.**

| Concern | File |
|---|---|
| Training (TF-IDF + Logistic Regression) | `ai-service/training/train.py:70-94, 160-214` |
| Evaluation report | `ai-service/training/evaluate.py`, output `ai-service/reports/evaluation.md`, `metrics.csv`, `confusion_matrix.png` |
| FastAPI endpoints | `ai-service/app/main.py:133-196` |
| Tag extraction | `ai-service/app/tags.py:104-190` |
| Similarity index | `ai-service/app/similarity.py:44-98` |
| NestJS HTTP client | `backend/src/modules/ai/ai.client.ts:72-225` |
| Suggest / accept / metrics | `backend/src/modules/ai/ai.service.ts:86-230`, `ai.controller.ts:23-75` |
| Related with fallback | `backend/src/modules/ai/related.service.ts:45-140` |
| UI | `frontend/src/components/ai/AiSuggestionPanel.tsx`, `RelatedStories.tsx`, `frontend/src/pages/admin/AiMetricsPage.tsx` |

![AI flow: suggest, accept and related articles](../report/diagrams/09-ai-flow.png)

## The model

```python
# ai-service/training/train.py:70-94
def build_pipeline(C_value: float = 10.0, ngram_range=(1, 2)) -> Pipeline:
    return Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=tuple(ngram_range), sublinear_tf=True,
                                  stop_words="english", lowercase=True)),
        ("clf", LogisticRegression(max_iter=2000, random_state=C.SEED, **_reg(C_value))),
    ])

def calibrated(pipeline: Pipeline) -> CalibratedClassifierCV:
    """Sigmoid calibration on out-of-fold scores; one final LR fitted on all the data."""
    return CalibratedClassifierCV(pipeline, method="sigmoid", cv=_folds(), ensemble=False)
```

**How it works.** Text is turned into TF-IDF features (how important each word is in this
article compared with the whole corpus), and a Logistic Regression classifies them into a
category. The hyper-parameters `C` and the n-gram range are chosen by 5-fold
cross-validation on macro F1 (`GridSearchCV`, `train.py:160-205`). The classifier is then
calibrated so the reported confidence is a meaningful probability. The trained model is saved
with `joblib` and loaded by the service at start-up.

On the BBC News dataset (2,225 documents, 5 classes, stratified 80/20 split), the evaluation
report `ai-service/reports/evaluation.md` records for the deployed model: **accuracy 0.989,
macro precision 0.988, macro recall 0.989, macro F1 0.988**, compared with a majority-class
baseline (accuracy 0.229), Naive Bayes and a Linear SVM, plus per-class results and a
confusion matrix (NFR-10).

## The FastAPI service

```python
# ai-service/app/main.py:133-174
def require_token(x_internal_token: Annotated[str | None, Header()] = None) -> None:
    expected = os.environ.get("AI_SERVICE_TOKEN", "")
    given = x_internal_token or ""
    if not expected or not hmac.compare_digest(given.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing or invalid internal token")
# …
@app.post("/classify", response_model=ClassifyResponse, dependencies=protected)
def classify(body: ClassifyRequest, request: Request) -> ClassifyResponse:
    model = request.app.state.model
    ranked = model.predict(body.title, body.text)
    top_label, top_p = ranked[0]
    return ClassifyResponse(
        model_version=model.version,
        category=LabelScore(label=top_label, confidence=round(top_p, 4)),
        alternatives=[LabelScore(label=l, confidence=round(p, 4)) for l, p in ranked[1:4]],
        tags=request.app.state.tags.suggest(body.title, body.text),
    )
```

**How it works.** `/classify` returns the top category with its confidence, three
alternatives (FR-11.2) and up to five tags. Tags are extracted with a TF-IDF keyword ranking
over the article against a background corpus and the platform's own articles
(`tags.py:134-190`). `/related` (lines 177-180) returns the most similar published articles
by cosine similarity of TF-IDF vectors (`similarity.py:79-98`); `/reindex` refreshes that
index when an article is published. Every endpoint except `/health` requires a shared
internal token compared in constant time, so only the NestJS API can call it. The AI service
has **no database connection**; it only receives text and returns suggestions (FR-11.5).

## Calling the AI from NestJS, safely

```typescript
// backend/src/modules/ai/ai.client.ts:183-209 (trimmed)
const headers: Record<string, string> = { Accept: 'application/json' };
if (this.token) headers['X-Internal-Token'] = this.token;
if (payload !== undefined) headers['Content-Type'] = 'application/json';
const signal = AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs);
let response: Response;
try {
  response = await fetch(`${this.baseUrl}${endpoint}`, { method, headers,
    body: payload === undefined ? undefined : JSON.stringify(payload), signal });
} catch {
  throw fail(new AiServiceError(signal.aborted ? 'timeout' : 'unreachable', endpoint));
}
if (!response.ok) {
  await response.body?.cancel().catch(() => undefined);
  throw fail(new AiServiceError('http', endpoint, response.status));
}
```

```typescript
// backend/src/modules/ai/related.service.ts:51-72
let ids: string[] = [];
try {
  const items = await this.ai.related({ articleId: article.id, title: article.title,
                                        text: article.bodyText, k: RELATED_LIMIT });
  ids = orderAiIds(items, await this.publishedIds(items.map((i) => i.articleId)), article.id);
} catch {
  ids = [];                                       // logged by AiClient; fall back below
}
if (ids.length) return { items: await this.summaries(ids), source: 'ai' };
const fallback = await this.fallbackIds(article); // most shared tags, then same category
return { items: await this.summaries(fallback), source: 'fallback' };
```

**How it works.** Every AI call has a timeout and is never retried; any failure becomes a
typed `AiServiceError`. The callers decide what a failure means: on submit the article is
submitted without suggestions; for related articles the API falls back to articles with the
most shared tags or the same category (FR-08.3, NFR-09). Results from the AI are filtered to
articles that are really published, so the AI can never expose a draft.

**Accept / modify / ignore (FR-11.4).** `POST /articles/:id/ai/suggest` stores the suggestion
in `ai_suggestions` and returns it. `AiSuggestionPanel.tsx` shows the category and tags as
chips; nothing changes in the article until the writer clicks a chip. When the writer saves,
the panel sends `PATCH /ai/suggestions/:id` with what was accepted, and
`AiService.recordAcceptance` (`ai.service.ts:128-170`) stores it and writes an
`AI_SUGGESTION_ACCEPTED` log entry. The admin AI page (`GET /admin/ai/metrics`) shows the
acceptance rate, a real-world measure of usefulness alongside the offline F1 score.

# Analytics dashboards with charts (FR-10)

**Requirement.** FR-10.1 writer analytics (views, comments, likes, per-article table,
views-over-time line chart for 7/30/90 days); FR-10.2 editor analytics (pending reviews,
average time in review, decision counts); FR-10.3 admin analytics (users by role, new
registrations, articles by status, published per week, top categories); FR-10.4 Recharts,
with numbers also available as a table or tooltip. The brief: "The system shall display
analytics using charts and graphs."

**Where it lives.**

| Concern | File |
|---|---|
| Routes (role per dashboard) | `backend/src/modules/analytics/analytics.controller.ts:15-45` |
| SQL aggregation | `backend/src/modules/analytics/analytics.service.ts:83-420` |
| View tracking | `backend/src/modules/analytics/views.controller.ts:35-60`, `views.service.ts`, table `article_views` |
| Charts | `frontend/src/components/charts/LineChart.tsx`, `BarChart.tsx`, `GroupedBarChart.tsx`, `ChartTableFallback.tsx` |
| Dashboards | `frontend/src/pages/writer/WriterStatsPage.tsx`, `frontend/src/pages/editor/EditorStatsPage.tsx`, `frontend/src/pages/admin/AdminDashboardPage.tsx` |

```sql
-- backend/src/modules/analytics/analytics.service.ts:136-158 (views per day for one writer)
WITH days AS (
  SELECT generate_series($2::timestamptz AT TIME ZONE 'UTC',
                         ($3::timestamptz AT TIME ZONE 'UTC') - interval '1 day',
                         interval '1 day') AS day
),
counts AS (
  SELECT x.day, sum(x.n) AS n
    FROM articles a
    CROSS JOIN LATERAL (
      SELECT date_trunc('day', v.viewed_at AT TIME ZONE 'UTC') AS day, count(*) AS n
        FROM article_views v
       WHERE v.article_id = a.id AND v.viewed_at >= $2::timestamptz AND v.viewed_at < $3::timestamptz
       GROUP BY 1) x
   WHERE a.author_id = $1 AND a.deleted_at IS NULL
   GROUP BY x.day
)
SELECT to_char(d.day, 'YYYY-MM-DD') AS bucket, COALESCE(c.n, 0) AS views
  FROM days d LEFT JOIN counts c ON c.day = d.day ORDER BY d.day
```

```tsx
// frontend/src/components/charts/LineChart.tsx:44-70 (trimmed)
export function LineChart({ data, valueLabel, label, interval = 'day', height = 240 }: LineChartProps) {
  const reduceMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  return (
    <figure className="chart">
      <div className="chart-plot" role="img" aria-label={label}>
        <ResponsiveContainer width="100%" height={height}>
          <RechartsLineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
            <CartesianGrid stroke={GRID_STROKE} vertical={false} />
            <XAxis dataKey="date" tickFormatter={(d: string) => shortDay(d)} /* … */ />
            {/* YAxis, Tooltip, Line … */}
          </RechartsLineChart>
        </ResponsiveContainer>
      </div>
      {/* <ChartTableFallback> "Show as table" with the same numbers */}
    </figure>
  );
}
```

**How it works.** Each view of a published article is recorded in `article_views` by
`POST /articles/:id/view` (rate-limited per IP, with a short de-duplication window). The
analytics service computes all numbers in PostgreSQL with parameterised SQL.
`generate_series` creates one row for every day in the selected range, so days with zero
views still appear as zero on the chart instead of disappearing. Each dashboard endpoint is
protected by role: writers see only their own articles (the SQL filters by
`a.author_id = $1`, the caller's id), editors see review statistics, admins see platform-wide
statistics. Admin results are cached for a short time (`ttl-cache.ts`).

On the frontend, the reusable chart components wrap **Recharts** (`LineChart`, `BarChart`,
`GroupedBarChart`) with consistent colours, tooltips and a "Show as table" fallback
(`ChartTableFallback.tsx`) for accessibility (FR-10.4). The range switch (7/30/90 days) is a
shared hook (`hooks/useRange.ts`, `useRangeData.ts`).

# Activity logging (FR-12)

**Requirement.** FR-12.1 record key actions (article create, update, submit, approve, request
changes, reject, publish, restore, delete; login, role change, deactivate; comment
moderation); FR-12.2 store actor, action, entity, metadata and time; FR-12.3 admin view,
filterable, paginated and read-only. Advanced feature: "Record important user and editorial
activities."

**Where it lives.**

| Concern | File |
|---|---|
| Service | `backend/src/modules/activity-logs/activity-logs.service.ts:40-140` |
| Action names | `backend/src/modules/activity-logs/activity-log.constants.ts` |
| Admin route (GET only) | `backend/src/modules/activity-logs/activity-logs.controller.ts:10-30` |
| Table and indexes | `migrations/1797120000000-InitUsersAndActivityLogs.ts`, `1797811200000-ActivityLogIndexes.ts` |
| UI | `frontend/src/pages/admin/ActivityLogsPage.tsx` |

```typescript
// backend/src/modules/activity-logs/activity-logs.service.ts:54-72
/** Keyed SHA-256 of a client IP (64 hex chars), so the raw address is never stored. */
hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  return createHmac('sha256', this.ipKey).update(ip).digest('hex');
}
async record(input: RecordActivityInput, manager?: EntityManager): Promise<ActivityLog> {
  const repo = manager ? manager.getRepository(ActivityLog) : this.logs;
  const entity = repo.create({
    actorId: input.actorId, action: input.action, entityType: input.entityType,
    entityId: input.entityId ?? null, metadata: input.metadata ?? {},
    ipHash: input.ipHash ?? null,
  });
  // … save
}
```

**How it works.** Every module that changes data calls `activityLogs.record(...)` and passes
its own transaction `manager`, so the log row is written in the same transaction as the
change. Examples seen earlier: registration (`auth.service.ts:107`), article create
(`articles.service.ts:112`), each workflow transition (`workflow.service.ts:247`) and
version restore (`version-restore.service.ts:120`). Metadata holds only small, non-secret
facts (for example `{ from: "UNDER_REVIEW", to: "APPROVED" }`), never passwords or article
bodies. The controller has only `GET` endpoints and the service has no update or delete method,
so the log is read-only through the API (FR-12.3). (The database-level append-only trigger
protects `article_versions` and `article_reviews`; `activity_logs` relies on the API having
no write path other than `record()`.) The admin page filters by actor,
action, entity and date, with pagination.

# Validation, error handling and rate limiting

## Validation with DTOs and ValidationPipe (NFR-02)

**Requirement.** Report brief §12: "DTOs", "ValidationPipe"; NFR-02 "backend validation";
report brief §13 asks to show a "missing required field" error.

**Where it lives.** `backend/src/common/pipes/validation.ts:8-40`, registered globally at
`backend/src/app.module.ts:87`; DTOs in each module's `dto/` folder;
UUID path check `backend/src/common/pipes/uuid-param.pipe.ts`.

```typescript
// backend/src/common/pipes/validation.ts:31-40
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,              // strip properties without decorators
    forbidNonWhitelisted: true,   // … and reject the request if any were sent
    transform: true,              // turn plain JSON into DTO class instances
    stopAtFirstError: true,
    exceptionFactory: (errors) =>
      new ValidationFailedException(flattenValidationErrors(errors)),
  });
}
```

**How it works.** Before any controller method runs, the request body and query are checked
against the DTO class decorators (`@IsEmail`, `@MaxLength`, `@IsUUID` …). Unknown fields are
refused, which stops "mass assignment" attacks such as sending `role: "ADMIN"` or `status`.
Nested errors are flattened into a list of `{ field, message }` so the frontend can show each
message under the right input. Invalid ids in the URL (`/articles/not-a-uuid`) are caught by
`uuidParam()` and return a clean `400` instead of a database error.

## One error shape for the whole API (NFR-03, NFR-04)

**Where it lives.** `backend/src/common/exceptions/app.exception.ts:18-41`,
`backend/src/common/filters/all-exceptions.filter.ts:14-160`.

```typescript
// backend/src/common/exceptions/app.exception.ts:18-28
export class AppException extends HttpException {
  constructor(status: HttpStatus, code: string, message: string, details?: ErrorDetail[]) {
    const body: AppExceptionBody = { error: code, message, details };
    super(body, status);
  }
}
```

```typescript
// backend/src/common/filters/all-exceptions.filter.ts:91-110 (trimmed)
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { id?: string }>();
    const res = ctx.getResponse<Response>();
    const body = this.toBody(exception, req);
    if (body.statusCode >= 500) {
      this.logger.error(`[${req.id ?? '-'}] ${req.method} ${req.originalUrl} -> ${body.statusCode}`, /* stack */);
    }
    res.status(body.statusCode).json(body);
  }
}
```

**How it works.** Services throw `AppException(status, CODE, message, details)`. The global
filter catches **everything** (`@Catch()` with no argument) and always replies with:

```json
{ "statusCode": 422, "error": "ARTICLE_INCOMPLETE",
  "message": "This article is not ready for review yet. Fix the items listed and submit again.",
  "details": [{ "field": "bodyHtml", "message": "Body needs at least 200 words — currently 4." }],
  "path": "/api/v1/articles/…/submit", "timestamp": "…" }
```

Unknown errors become a generic `500` message; the stack trace is logged on the server with
the request id but never sent to the client. On the frontend, `frontend/src/api/errors.ts`
reads this shape (`getErrorMessage`, `getFieldErrors`, `getErrorCode`), so every form can show
the server's message.

## Rate limiting (NFR-02)

**Where it lives.** `backend/src/app.module.ts:52-63, 84`; `backend/src/common/throttle.ts:14-31`;
`backend/src/modules/auth/auth.controller.ts:33-42`.

```typescript
// backend/src/common/throttle.ts:14-31
export const LOGIN_THROTTLE = {
  default: { limit: envLimit('THROTTLE_LOGIN_LIMIT', 10), ttl: ONE_MINUTE_MS } };
export const REGISTER_THROTTLE = {
  default: { limit: envLimit('THROTTLE_REGISTER_LIMIT', 5), ttl: ONE_MINUTE_MS } };
/** Comment/feedback creation: per user (not per IP), 10/min by default (FR-06). */
export const commentLimit = envLimit('THROTTLE_COMMENT_LIMIT', 10);
/** View tracking (`POST /articles/:id/view`): per IP, 30/min by default. */
export const VIEW_THROTTLE = {
  default: { limit: envLimit('THROTTLE_VIEW_LIMIT', 30), ttl: ONE_MINUTE_MS } };
```

```typescript
// backend/src/modules/auth/auth.controller.ts:40-42
@Public()
@Throttle(LOGIN_THROTTLE)
@Post('login')
```

**How it works.** `ThrottlerGuard` is the first global guard, so it limits every route per IP
(a global limit from configuration). Sensitive routes have tighter limits: 10 logins and 5
registrations per minute per IP, which slows down password guessing. Over the limit the API
returns `429 TOO_MANY_REQUESTS` in the standard error shape. Tested in
`backend/test/throttle.e2e-spec.ts`.

## Other security points (report brief §14)

| Threat | Protection | File |
|---|---|---|
| Stored XSS in article bodies | Allow-list HTML sanitiser, images only from our own uploads | `backend/src/common/utils/html.ts:16-58` |
| SQL injection | TypeORM parameters / `$1` placeholders everywhere; sort allow-list | `articles/article-search.ts` |
| Token theft by script | Refresh token in `httpOnly`, `SameSite=strict` cookie; access token kept in memory only | `auth.controller.ts:94-101`, `frontend/src/api/tokenStore.ts` |
| Open redirect after login | `safeNext()` accepts only same-origin paths | `frontend/src/routes/landing.ts:15-27` |
| Malicious uploads | Magic-byte check, re-encode, size limit | `uploads/image-type.ts`, `uploads.service.ts` |
| Secrets in git | Configuration validated by Joi; only `.env.example` committed | `backend/src/config/env.validation.ts` |
| Security headers | `helmet()` | `backend/src/app.setup.ts:23` |

# Frontend: React Router, Context API and API integration

**Requirement.** Technology table: "React Router — Navigation and protected routes" and
"Context API — Authentication and shared application state". "The frontend should follow a
component-based React architecture." FR-01.6 role-based landing. Report brief §11: props,
state, hooks, Context API, routing, form handling, client-side validation, API integration,
reusable components.

![Frontend navigation map](../report/diagrams/07-frontend-navigation.png)

## Providers and the router

```tsx
// frontend/src/App.tsx:8-31
function Root() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <NotificationProvider>
            <AppRoutes />
          </NotificationProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
const router = createBrowserRouter([{ path: '*', element: <Root /> }]);
export default function App() {
  return <RouterProvider router={router} />;
}
```

**How it works.** The app is wrapped in four Context providers: theme (light/dark), toast
messages, authentication and notifications. Any component can read them with a hook
(`useAuth()`, `useNotifications()`, `useToast()`) instead of passing props through every
level. A data router is used so the article editor can block navigation with unsaved
changes (`components/editor/LeaveGuard.tsx`, `useBlocker`).

## Authentication context

```tsx
// frontend/src/context/AuthProvider.tsx:12-82 (trimmed)
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  // Restore the session from the refresh cookie on first load.
  useEffect(() => {
    refreshSession().catch(() => { setAccessToken(null); setUser(null); setStatus('anonymous'); });
  }, []);
  const login = useCallback(async (email: string, password: string) => {
    const res = await authApi.login(email, password);
    setAccessToken(res.accessToken);
    setUser(res.user);
    setStatus('authenticated');
    return res.user;
  }, []);
  // register(), logout(), updateUser() …
  const value = useMemo<AuthValue>(() => ({ user, status, login, register, logout, updateUser }),
    [user, status, login, register, logout, updateUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
```

```typescript
// frontend/src/context/auth.ts:17-23
export const AuthContext = createContext<AuthValue | null>(null);
export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
```

**How it works.** On page load the provider calls `/auth/refresh`; the browser sends the
httpOnly cookie automatically, so a returning user is logged in again without typing a
password. The access token is held in a module variable (`api/tokenStore.ts`), not in
`localStorage`, so a script injected into the page cannot read it from storage. `status`
starts as `'loading'` so protected pages show a spinner instead of briefly redirecting to
login.

## Protected routes and role landing

```tsx
// frontend/src/routes/ProtectedRoute.tsx:13-21
export function ProtectedRoute({ roles, children }: { roles?: Role[]; children?: ReactNode }) {
  const { status, user } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <PageLoader />;
  if (!user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  if (roles && !roles.includes(user.role)) return <ForbiddenPage />;
  return children ?? <Outlet />;
}
```

```tsx
// frontend/src/routes/AppRoutes.tsx:71-97 (trimmed)
<Route element={<ProtectedRoute roles={['WRITER', 'ADMIN']} />}>
  <Route path="me/stories" element={<MyStoriesPage />} />
  <Route path="me/stats" element={<WriterStatsPage />} />
  <Route path="write/:id?" element={<ArticleEditorPage />} />
</Route>
<Route element={<ProtectedRoute roles={['EDITOR', 'ADMIN']} />}>
  <Route path="editor/queue" element={<ReviewQueuePage />} />
  <Route path="editor/review/:id" element={<ReviewWorkspacePage />} />
  {/* publish, moderation, stats … */}
</Route>
<Route element={<ProtectedRoute roles={['ADMIN']} />}>
  <Route path="admin" element={<AdminDashboardPage />} />
  <Route path="admin/users" element={<UsersPage />} />
  <Route path="admin/activity" element={<ActivityLogsPage />} />
  {/* taxonomy, ai … */}
</Route>
```

```typescript
// frontend/src/routes/landing.ts:4-9
export const ROLE_LANDING: Record<Role, string> = {
  READER: '/', WRITER: '/me/stories', EDITOR: '/editor/queue', ADMIN: '/admin',
};
```

**How it works.** `ProtectedRoute` is a layout route: it renders its child routes through
`<Outlet />` only when the user is logged in and has one of the listed roles. A guest is sent
to `/login?next=<page>`; a logged-in user with the wrong role sees a 403 page. After login,
`GuestOnlyRoute` sends each role to its landing page (FR-01.6), or to the safe `next` path.
This is **only for display**; the server still checks every request (FR-02.4). Most pages are
loaded with `React.lazy` (`AppRoutes.tsx:18-33`), so the first page loads faster (NFR-01).

## API integration (Axios client with token refresh)

```typescript
// frontend/src/api/client.ts:16-20, 85-115 (trimmed)
export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL, withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});
api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token && !config.headers.has('Authorization'))
    config.headers.set('Authorization', `Bearer ${token}`);
  return config;
});
api.interceptors.response.use((response) => response, async (error: AxiosError) => {
  const original = error.config;
  if (error.response?.status !== 401 || !original || original.skipAuthRefresh || original._retried)
    throw error;
  original._retried = true;
  const token = await refreshForRetry();          // one shared refresh for all failing calls
  original.headers.set('Authorization', `Bearer ${token}`);
  return api.request(original);
});
```

**How it works.** All HTTP calls go through this one Axios instance (`frontend/src/api/*.ts`
has one file per backend area: `articles.ts`, `reviews.ts`, `comments.ts` …). The request
interceptor adds the access token. When the 15-minute token expires, the server answers
`401`; the response interceptor refreshes the token once (even if ten requests failed at the
same time, `refreshSession` is "single-flight") and retries the original request, so the user
does not notice. If refresh also fails, `onSessionExpired` sends the user to the login page
with a "session expired" message.

## Form handling and client-side validation

```tsx
// frontend/src/pages/public/RegisterPage.tsx:52-79
async function onSubmit(e: FormEvent) {
  e.preventDefault();
  const nextErrors: Errors = {
    name: name.trim() ? undefined : 'Enter your name.',
    email: emailProblem(email) ?? undefined,
    password: passwordProblem(password) ?? undefined,
  };
  setErrors(nextErrors);
  if (Object.values(nextErrors).some(Boolean)) return focusFirst(nextErrors);
  setBusy(true);
  try {
    await register({ name: name.trim(), email: email.trim(), password, role });
    toast('Account created. Welcome to Sonder.');
  } catch (err) {
    const fields = getFieldErrors(err) as Errors;
    if (getStatus(err) === 409 || getErrorCode(err) === 'EMAIL_TAKEN')
      fields.email = fields.email ?? 'An account with this email already exists. Log in instead.';
    if (Object.keys(fields).length) { setErrors(fields); focusFirst(fields); }
    else setFormError(getErrorMessage(err, "Couldn't create your account. Try again in a moment."));
    setBusy(false);
  }
}
```

**How it works.** Forms are controlled components (`useState` per field). Client-side
checks (`frontend/src/lib/validation.ts:3-19`) mirror the server's password and email rules
for instant feedback, but the server remains the authority: field errors returned by the API
are mapped back to the same inputs, and focus moves to the first field with a problem
(accessibility). `busy` disables the submit button to prevent double submits.

# Database: PostgreSQL, migrations and seeding

**Requirement.** Technology table: "PostgreSQL — persistent data storage", "TypeORM —
database operations and relationships". NFR-08 data integrity (PK/FK, constraints).
AGENTS.md rule 5: migrations, not `synchronize`. The brief's database guidance keeps current
content and version history in separate tables.

**Where it lives.**

| Concern | File |
|---|---|
| Data source for the CLI | `backend/src/database/data-source.ts`, `data-source-options.ts` |
| Migrations (10, in order) | `backend/src/database/migrations/1797120000000-…` to `1797811200000-ActivityLogIndexes.ts` |
| Seed script | `backend/src/database/seeds/run-seed.ts`, `seed-users.ts`, `seed-content.ts`, `seed-engagement.ts`, `seed-views.ts`, `seed-ai.ts` |
| npm scripts | `backend/package.json`: `migration:run`, `migration:revert`, `seed` |

![Database schema](../report/diagrams/06-database-schema.png)

**How it works.** The schema is created by ten TypeORM migrations, each with `up()` and
`down()`, run with `npm run migration:run`. They create PostgreSQL enums (`user_role`,
`article_status`, `review_decision`), UUID primary keys, foreign keys with explicit
`ON DELETE` rules, `CHECK` constraints, the generated `search_vector` column with its GIN
index, B-tree indexes for the common queries (status, author, category, `published_at`), and
the append-only trigger for `article_versions` and `article_reviews`. `npm run seed` loads a
repeatable demo data set (users for every role, categories, published and in-review articles
with version history, comments, likes, views and AI suggestions); it uses fixed UUIDs
(`seedUuid()` in `run-seed.ts:36`) so running it twice does not duplicate data. The full
table-by-table explanation is in the separate database guide.

# Testing and CI/CD

**Requirement.** Report brief: API testing evidence with successful and unsuccessful requests
(valid login, invalid login, missing field, unauthorised, forbidden, invalid id, CRUD).
`AGENTS.md`: "Every workflow rule and role check gets a test."

**Where it lives.**

| Layer | Tool | Location | Count |
|---|---|---|---|
| Backend unit tests | Jest | `backend/src/**/*.spec.ts` | 32 files |
| Backend API (e2e) tests against real PostgreSQL | Jest + Supertest | `backend/test/*.e2e-spec.ts` | 14 files |
| Frontend component tests | Vitest + Testing Library | `frontend/src/**/*.test.ts(x)` | 46 files |
| AI service tests | pytest | `ai-service/tests/` | 4 files |
| CI pipeline | GitHub Actions | `.github/workflows/ci.yml` | 3 jobs |

```typescript
// backend/test/workflow.e2e-spec.ts:295-313
it('submit with missing fields → 422 ARTICLE_INCOMPLETE with details', async () => {
  const res0 = await ctx.http().post(`${API}/articles`).set(auth('writer'))
    .send({ title: 'Too short', bodyHtml: '<p>Only a few words.</p>' }).expect(201);
  const id = (res0.body as ArticleBody).id;
  const res = await submit(id);
  expect(res.status).toBe(422);
  expectErrorShape(res.body, 422, 'ARTICLE_INCOMPLETE');
  const fields = ((res.body as ErrorBody).details ?? []).map((d) => d.field);
  expect(fields).toEqual(expect.arrayContaining(['bodyHtml', 'categoryId']));
  expect(await statusOf(id)).toBe('DRAFT');
});
```

**How it works.** The e2e tests start the real NestJS application (`configureApp` is shared
with `main.ts`) against a real PostgreSQL test database, run the migrations, and send HTTP
requests with Supertest. They cover exactly the cases the report brief lists, for example
`auth.e2e-spec.ts` ("uses one generic message for unknown email and wrong password", "GET
/auth/me needs a token"), `workflow.e2e-spec.ts` ("a writer calling /review → 403", "an editor
reviewing their own article → 403", "the 409 message names the current status") and
`throttle.e2e-spec.ts` (429). The final assertion in the example above also checks that a
failed submit leaves the article in `DRAFT`, i.e. the transaction rolled back.

```yaml
# .github/workflows/ci.yml (structure)
jobs:
  backend:   # services: postgres:16
    steps: [npm ci, npm run lint, npm test, npm run test:e2e, npm run build]
  frontend:
    steps: [npm ci, npm run lint, npm test, npm run build]   # uploads frontend-dist
  ai:
    steps: [pip install -r requirements.txt, python -m pytest -q]
```

**How it works.** On every push and pull request, GitHub Actions runs three jobs in
parallel. The backend job starts a PostgreSQL 16 service container, then lints, runs unit
tests, runs e2e tests and builds. A change that breaks any test cannot be merged unnoticed.
`docker-compose.yml` describes the deployment of PostgreSQL, the API, the AI service and the
web client.

![Deployment and CI/CD](../report/diagrams/11-deployment-cicd.png)

# Traceability: requirement → code → tests

Paths are relative to `Project/`. `be` = `backend/src/modules`, `fe` = `frontend/src`,
`e2e` = `backend/test`.

| Requirement | Main source files | Tests that verify it |
|---|---|---|
| FR-01 Registration and authentication (JWT, bcrypt, policy) | `be/auth/auth.service.ts`, `be/auth/auth.controller.ts`, `be/auth/strategies/jwt.strategy.ts`, `backend/src/common/security/password.ts`, `backend/src/common/guards/jwt-auth.guard.ts`, `fe/context/AuthProvider.tsx`, `fe/api/client.ts` | `e2e/auth.e2e-spec.ts`, `be/auth/auth.service.spec.ts`, `backend/src/common/validation/password-policy.spec.ts`, `fe/context/AuthProvider.test.tsx`, `fe/api/client.test.ts`, `fe/pages/public/LoginPage.test.tsx`, `RegisterPage.test.tsx` |
| FR-01.5 / FR-02 Roles and admin user management | `backend/src/common/guards/roles.guard.ts`, `be/users/users.service.ts`, `be/users/admin-users.controller.ts`, `be/categories/categories.service.ts`, `fe/routes/ProtectedRoute.tsx`, `fe/pages/admin/UsersPage.tsx` | `backend/src/common/guards/roles.guard.spec.ts`, `e2e/users-admin.e2e-spec.ts`, `e2e/categories-tags.e2e-spec.ts`, `be/users/auth-state.cache.spec.ts`, `fe/routes/ProtectedRoute.test.tsx` |
| FR-01.6 Role landing | `fe/routes/landing.ts`, `fe/routes/ProtectedRoute.tsx` | `fe/routes/ProtectedRoute.test.tsx`, `fe/pages/public/LoginPage.test.tsx` |
| FR-03 Article management | `be/articles/articles.service.ts`, `be/articles/dto/article-input.dto.ts`, `be/articles/article-rules.ts`, `backend/src/common/utils/html.ts`, `fe/pages/writer/ArticleEditorPage.tsx`, `MyStoriesPage.tsx` | `e2e/articles.e2e-spec.ts`, `be/articles/article-rules.spec.ts`, `backend/src/common/utils/html.spec.ts`, `fe/pages/writer/ArticleEditorPage.test.tsx`, `MyStoriesPage.test.tsx` |
| FR-04 Editorial workflow | `be/workflow/transitions.ts`, `be/workflow/workflow.service.ts`, `be/reviews/*`, `fe/pages/editor/ReviewWorkspacePage.tsx`, `ReviewQueuePage.tsx`, `PublishQueuePage.tsx`, `fe/components/reviews/ReviewActions.tsx` | `be/workflow/transitions.spec.ts`, `be/workflow/workflow.service.spec.ts`, `be/workflow/slug.spec.ts`, `e2e/workflow.e2e-spec.ts`, `fe/components/reviews/ReviewActions.test.tsx`, `fe/pages/editor/ReviewWorkspacePage.test.tsx`, `ReviewQueuePage.test.tsx`, `PublishQueuePage.test.tsx` |
| FR-05 Versioning | `be/versions/versions.service.ts`, `version-restore.service.ts`, `version-rules.ts`, migrations `1797379200000`, `1797724900000`, `fe/pages/writer/VersionHistoryPage.tsx`, `fe/components/versions/VersionDiff.tsx` | `be/versions/versions.service.spec.ts`, `version-rules.spec.ts`, `e2e/versions.e2e-spec.ts`, `fe/lib/versions.test.ts`, `fe/pages/writer/VersionHistoryPage.test.tsx` |
| FR-06 Comments, likes, moderation | `be/comments/comments.service.ts`, `comment-throttle.guard.ts`, `be/likes/likes.service.ts`, `fe/components/comments/*`, `fe/pages/editor/ModerationPage.tsx` | `be/comments/comment-rules.spec.ts`, `e2e/comments.e2e-spec.ts`, `fe/components/comments/CommentsSection.test.tsx`, `FeedbackThread.test.tsx`, `fe/components/articles/LikeButton.test.tsx`, `fe/pages/editor/ModerationPage.test.tsx` |
| FR-07 Categories and tags | `be/tags/tag-normalize.ts`, `be/tags/tags.service.ts`, `be/categories/*`, `fe/components/articles/TagInput.tsx`, `fe/pages/admin/TaxonomyPage.tsx` | `be/tags/tag-normalize.spec.ts`, `e2e/categories-tags.e2e-spec.ts`, `fe/components/articles/TagInput.test.tsx`, `fe/pages/admin/TaxonomyPage.test.tsx` |
| FR-08 Search, filters, pagination, sorting | `be/articles/article-search.ts`, `be/articles/articles.service.ts`, `be/search/*`, migrations `1797206400000`, `1797638400000`, `fe/pages/public/SearchPage.tsx`, `fe/components/search/*` | `be/articles/article-search.spec.ts`, `be/search/search.service.spec.ts`, `e2e/search.e2e-spec.ts`, `fe/lib/search.test.ts`, `fe/pages/public/SearchPage.test.tsx`, `fe/components/search/Highlight.test.tsx` |
| FR-09 Notifications | `be/notifications/notifications.service.ts`, `notification-recipients.ts`, `be/workflow/workflow.service.ts`, `fe/context/NotificationProvider.tsx`, `fe/components/notifications/NotificationBell.tsx` | `be/notifications/notifications.service.spec.ts`, `notification-recipients.spec.ts`, `e2e/notifications.e2e-spec.ts`, `fe/context/NotificationProvider.test.tsx`, `fe/components/notifications/NotificationBell.test.tsx`, `fe/pages/account/NotificationsPage.test.tsx` |
| FR-10 Analytics and charts | `be/analytics/analytics.service.ts`, `views.service.ts`, `view-tracking.ts`, `fe/components/charts/*`, `fe/pages/writer/WriterStatsPage.tsx`, `fe/pages/editor/EditorStatsPage.tsx`, `fe/pages/admin/AdminDashboardPage.tsx` | `be/analytics/analytics-range.spec.ts`, `ttl-cache.spec.ts`, `view-tracking.spec.ts`, `e2e/analytics.e2e-spec.ts`, `fe/components/charts/charts.test.tsx`, `fe/lib/analytics.test.ts`, `WriterStatsPage.test.tsx`, `EditorStatsPage.test.tsx`, `AdminDashboardPage.test.tsx`, `fe/routes/statsRoutes.test.tsx` |
| FR-11 / NFR-10 AI classification | `ai-service/app/main.py`, `model.py`, `tags.py`, `similarity.py`, `ai-service/training/train.py`, `evaluate.py`, `be/ai/ai.client.ts`, `ai.service.ts`, `related.service.ts`, `fe/components/ai/AiSuggestionPanel.tsx`, `RelatedStories.tsx`, `fe/pages/admin/AiMetricsPage.tsx` | `ai-service/tests/test_api.py`, `test_tags.py`, `test_similarity_and_training.py`, `be/ai/ai.client.spec.ts`, `ai.service.spec.ts`, `ai-rules.spec.ts`, `related.service.spec.ts`, `e2e/ai.e2e-spec.ts`, `fe/api/ai.test.ts`, `fe/components/ai/AiSuggestionPanel.test.tsx`, `fe/pages/admin/AiMetricsPage.test.tsx`; metrics in `ai-service/reports/evaluation.md` |
| FR-12 Activity logs | `be/activity-logs/activity-logs.service.ts`, `activity-logs.controller.ts`, `fe/pages/admin/ActivityLogsPage.tsx` | `e2e/activity-logs.e2e-spec.ts`, `fe/lib/activity.test.ts`, `fe/pages/admin/ActivityLogsPage.test.tsx` |
| Multer uploads | `be/uploads/image-upload.interceptor.ts`, `image-type.ts`, `uploads.service.ts` | `be/uploads/image-type.spec.ts`, `uploads.service.spec.ts`, `e2e/uploads.e2e-spec.ts` |
| NFR-02 Validation, rate limit, CORS, headers | `backend/src/common/pipes/validation.ts`, `backend/src/common/throttle.ts`, `backend/src/app.setup.ts`, `backend/src/app.module.ts` | `e2e/throttle.e2e-spec.ts`, `e2e/auth.e2e-spec.ts` (validation shape), `backend/src/common/validation/password-policy.spec.ts` |
| NFR-03 Error handling and transactions | `backend/src/common/filters/all-exceptions.filter.ts`, `backend/src/common/exceptions/app.exception.ts`, `be/workflow/workflow.service.ts` | `backend/src/common/filters/all-exceptions.filter.spec.ts`, `e2e/workflow.e2e-spec.ts` (rollback on failed submit) |
| NFR-08 Data integrity, migrations, seeding | `backend/src/database/migrations/*`, `backend/src/database/seeds/*` | `backend/src/database/seeds/seed-content.spec.ts`, `seed-views.spec.ts`, all e2e suites (run on migrated schema) |
| NFR-09 Availability without AI | `be/ai/related.service.ts`, `be/workflow/workflow.service.ts` (`classifySafely`) | `be/ai/related.service.spec.ts`, `be/workflow/workflow.service.spec.ts`, `e2e/ai.e2e-spec.ts` |
| Context API, React Router, API integration | `fe/App.tsx`, `fe/context/*`, `fe/routes/*`, `fe/api/client.ts` | `fe/context/AuthProvider.test.tsx`, `NotificationProvider.test.tsx`, `fe/routes/ProtectedRoute.test.tsx`, `fe/api/client.test.ts` |
| CI/CD | `.github/workflows/ci.yml`, `docker-compose.yml` | Runs all of the above on every push |

## Items not mapped to dedicated code

- **NFR-07 browser compatibility** and **NFR-04 usability** are met by responsive CSS and
  the design system (`DESIGN.md`, `frontend/src/styles/`) and checked manually; there is no
  automated cross-browser test.
- **HTTPS** (NFR-02) is a deployment concern (reverse proxy); the code only sets the cookie
  `secure` flag in production (`auth.controller.ts:97`).
- **Backups** (NFR-03/NFR-09) are handled by operational PowerShell scripts
  (`scripts/backup-db.ps1`, `scripts/restore-db.ps1`, output in `backups/`), not application code.
- **Postman evidence** requested by the report brief is in `docs/postman/Sonder.postman_collection.json` (72 requests with saved success and failure responses), and `report/api/run-api-tests.mjs` runs 65 live API cases (all passing, results in `report/api/api-test-results.md`), in addition to the Supertest e2e suites.
