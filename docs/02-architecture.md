# 02 · System Architecture

## 1. Overview

```mermaid
flowchart LR
  B[Browser<br/>React SPA] -- HTTPS / JSON --> API[NestJS API<br/>REST /api/v1]
  API -- TypeORM --> DB[(PostgreSQL)]
  API -- HTTP / JSON<br/>internal only --> AI[AI service<br/>Python FastAPI]
  AI -. optional summaries,<br/>only when an editor asks .-> GROQ[Groq API<br/>hosted model]
  API -- Multer --> FS[(uploads/<br/>image storage)]
  AI -. read-only snapshot of<br/>published articles via API .-> API
```

Three deployable parts plus the database:

| Part | Tech | Responsibility |
|------|------|----------------|
| `frontend/` | React 19 + TypeScript, Vite, React Router, Context API, Recharts, axios | UI for all roles, protected routes, article editor, dashboards |
| `backend/` | NestJS 11 + TypeScript, TypeORM, PostgreSQL 16, Passport-JWT, bcrypt, Multer, class-validator | REST API, auth, RBAC, workflow state machine, versioning, notifications, analytics, logging |
| `ai-service/` | Python 3.15, FastAPI, scikit-learn, pandas | Category/tag classification, related-article similarity, offline evaluation |
| Database | PostgreSQL 16 | Single source of truth |

**[Decision] TypeScript on both sides.** The brief says React.js; TypeScript is React.js with types, and it lets the frontend share the API's enum names (`ArticleStatus`, `Role`).

**[Decision] AI as a separate service.** Keeps Python out of the Node process, lets the API degrade gracefully when AI is down (NFR-09), and makes the "AI never approves or publishes" rule structural: the AI service has no database credentials.

## 2. Repository layout

```
Project/
├── DESIGN.md                 # design system (copy of Design/design.md)
├── README.md
├── docker-compose.yml        # postgres, api, ai, web
├── docs/                     # these documents
├── frontend/
├── backend/
└── ai-service/
```

### 2.1 Backend (NestJS modular architecture — NFR-06)

```
backend/src/
├── main.ts                   # helmet, CORS, global pipes/filters, /api/v1 prefix
├── app.module.ts
├── config/                   # typed config from env (ConfigModule + Joi schema)
├── database/
│   ├── data-source.ts        # TypeORM DataSource for CLI
│   ├── migrations/           # never use synchronize: true outside local dev
│   └── seeds/                # demo users, categories, articles
├── common/
│   ├── decorators/           # @Roles(), @CurrentUser(), @Public()
│   ├── guards/               # JwtAuthGuard (global), RolesGuard
│   ├── filters/              # AllExceptionsFilter → consistent error shape
│   ├── interceptors/         # ClassSerializerInterceptor, logging
│   ├── dto/                  # PaginationQueryDto, PaginatedResponse<T>
│   └── utils/                # slugify, sanitizeHtml, htmlToText
└── modules/
    ├── auth/                 # register, login, refresh, logout, JwtStrategy
    ├── users/                # profile, admin user management
    ├── articles/             # CRUD, search, feed, cover upload
    ├── workflow/             # ArticleWorkflowService: the state machine
    ├── versions/             # snapshots, list, restore
    ├── reviews/              # article_reviews, review queue
    ├── categories/
    ├── tags/
    ├── comments/             # public + editorial, moderation
    ├── communities/          # communities, membership, community roles, posts, comments, post search (FR-13)
    ├── notifications/
    ├── analytics/            # read-only aggregate queries
    ├── activity-logs/        # ActivityLogService.record() used by other modules
    ├── ai/                   # AiClient (HTTP to ai-service), suggestions storage
    └── uploads/              # Multer config, file validation
```

Each module contains `*.module.ts`, `*.controller.ts`, `*.service.ts`, `dto/`, `entities/`. Controllers stay thin: validate input, call one service method, return. Business rules live in services.

**Cross-module rule:** status changes only happen inside `WorkflowService`. `ArticlesService.update()` must never touch `status`. This is how "users cannot change a status directly" (brief §4) is enforced.

### 2.2 Frontend (component-based React — NFR-06)

```
frontend/src/
├── main.tsx
├── App.tsx                   # providers + router
├── routes/                   # route table, <ProtectedRoute roles={[...]}>
├── context/
│   ├── AuthContext.tsx       # user, accessToken (memory), login/logout/refresh
│   ├── ThemeContext.tsx      # dark (default) / light, persisted in localStorage
│   └── NotificationContext.tsx  # unread count, 30 s polling
├── api/                      # axios instance + one file per resource
│                             #   interceptor: attach token, refresh on 401 once
├── components/
│   ├── layout/               # AppShell, TopBar, LeftRail, RightRail, MobileDrawer
│   ├── article/              # FeedItem, ArticleBody, StatusBadge, CoverImage
│   ├── editor/               # RichTextEditor, AiSuggestionPanel, TagInput
│   ├── review/               # ReviewActions, ReviewTimeline, FeedbackThread
│   ├── charts/               # thin Recharts wrappers using design tokens
│   └── ui/                   # Button, Input, Select, Dialog, Tabs, Pagination, EmptyState
├── pages/
│   ├── public/               # Home, Article, Search, Category, Tag, Author, Login, Register
│   ├── writer/               # MyStories, ArticleEditor, VersionHistory, WriterDashboard
│   ├── editor/               # ReviewQueue, ReviewWorkspace, PublishQueue, EditorDashboard, Moderation
│   └── admin/                # AdminDashboard, Users, Categories, Tags, ActivityLogs, Settings
├── hooks/                    # useFetch, usePagination, useDebounce
├── styles/
│   ├── tokens.css            # CSS variables generated from DESIGN.md front matter
│   └── global.css
└── types/                    # shared API types and enums
```

**[Decision] Rich text editor:** TipTap (headless, styled with our tokens). Body stored as sanitized HTML; plain text derived server-side for search and AI.

**[Decision] State:** Context API for auth, theme and notifications (as the brief recommends). Page data is fetched per page with small hooks; no Redux.

### 2.3 AI service

```
ai-service/
├── app/
│   ├── main.py               # FastAPI app: /health, /classify, /related, /reindex
│   ├── model.py              # load pipeline, predict
│   ├── tags.py               # keyword extraction + tag matching
│   └── similarity.py         # TF-IDF index of published articles
├── training/
│   ├── train.py              # trains and saves models/classifier.joblib
│   └── evaluate.py           # writes reports/evaluation.md + confusion matrix PNG
├── data/                     # dataset (git-ignored if large) + README on source
├── models/
├── reports/
└── tests/
```

## 3. Key runtime flows

### 3.1 Login and role routing

```mermaid
sequenceDiagram
  participant U as User
  participant W as React
  participant A as API
  participant D as DB
  U->>W: email + password
  W->>A: POST /auth/login
  A->>D: find user by email
  A->>A: bcrypt.compare
  A-->>W: 200 {accessToken, user} + Set-Cookie refresh (httpOnly)
  W->>W: AuthContext stores token in memory
  W->>U: redirect by role (Reader→/, Writer→/me/stories, Editor→/editor/queue, Admin→/admin)
```

### 3.2 Submit for review (one transaction — NFR-03)

```mermaid
sequenceDiagram
  participant W as Writer UI
  participant A as WorkflowService
  participant D as DB
  participant AI as AI service
  W->>A: POST /articles/:id/submit
  A->>A: check author, status ∈ {DRAFT}, required fields
  A->>AI: classify(title, text)  (timeout 3 s, failure tolerated)
  A->>D: BEGIN
  A->>D: insert article_versions (snapshot)
  A->>D: update articles.status = UNDER_REVIEW, submitted_at = now()
  A->>D: insert ai_suggestions (if AI answered)
  A->>D: insert notifications for all editors
  A->>D: insert activity_logs (ARTICLE_SUBMITTED)
  A->>D: COMMIT
  A-->>W: 200 article
```

The AI call happens **before** the transaction so a slow AI service never holds a DB lock.

### 3.3 Reader opens an article

1. `GET /articles/slug/:slug` → only PUBLISHED (others 404 for readers).
2. `POST /articles/:id/views` fire-and-forget; server de-duplicates the same viewer within 30 minutes.
3. `GET /articles/:id/related` → API asks AI `/related`; on failure falls back to shared-tag query.
4. `GET /articles/:id/comments?page=1`.

## 4. Configuration (`backend/.env.example`)

```
NODE_ENV=development
PORT=3000
DATABASE_URL=postgres://sonder:sonder@localhost:5432/sonder
JWT_ACCESS_SECRET=change-me
JWT_ACCESS_TTL=15m
JWT_REFRESH_SECRET=change-me-too
JWT_REFRESH_TTL=7d
CORS_ORIGIN=http://localhost:5173
UPLOAD_DIR=./uploads
UPLOAD_MAX_BYTES=5242880
AI_SERVICE_URL=http://localhost:8000
AI_TIMEOUT_MS=3000
AI_SERVICE_TOKEN=shared-internal-token
```

Hosting only (unset locally): `UPLOAD_STORAGE=supabase` with `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_BUCKET`; `DATABASE_CA_CERT` for verified database TLS; `DATABASE_POOL_MAX` (connections per process, default 10; 3 on Vercel). The web app accepts cover images up to 4 MB whatever `UPLOAD_MAX_BYTES` says, so uploads fit Vercel's 4.5 MB request limit. See [10 Deployment](10-deployment.md).

Frontend: `VITE_API_URL=http://localhost:3000/api/v1`; `VITE_WAKE_CHECK=true` only for hosted builds (waits for a sleeping server).

## 5. Deployment

- **Local:** `docker compose up` starts postgres, api, ai, web. API runs migrations and seeds on first start in development only.
- **Hosted (free):** web app on Vercel, API and AI on Render (or all three on Vercel when Render is not an option), Postgres and image storage on Supabase; HTTPS terminated by the hosts (NFR-02). Setup, limits and checks: [10 Deployment](10-deployment.md).
- **Backups (NFR-03/09):** nightly `pg_dump` to a separate volume/bucket, 7 daily + 4 weekly kept. A restore drill is part of the final checklist.
- **Health:** `GET /api/v1/health` (DB and AI ping), `GET /api/v1/health/live` (process only, for the host's checks) and `GET ai:8000/health`.
