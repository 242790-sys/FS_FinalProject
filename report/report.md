---
title: "Sonder — Smart Content Publishing & Creator Platform"
subtitle: "Full Stack Web Development (CS-301L) — Final Project Report"
author:
  - "Group No.: ________"
  - "Members: ________________ (Reg. No. ________), ________________ (Reg. No. ________)"
  - "Instructor: ________________"
  - "Department of Computer Science, Faculty of Computing & Artificial Intelligence, Air University, Islamabad"
date: "December 2026"
---

# Abstract

Small newsrooms, student magazines and community publications often manage writing, editing and publishing through e-mail threads and shared documents. This makes it hard to know which draft is current, who approved a story, and why something was rejected. Sonder is a full-stack content publishing platform that solves this by giving writers, editors, readers and administrators one system with a server-enforced editorial workflow. Writers draft articles in a rich-text editor, request AI suggestions for category, tags and related reading, and submit the article for review. Editors work a review queue in which they can approve, request changes or reject, and then publish. Readers browse a clean editorial feed, search with filters, like and comment. Administrators manage users, roles and taxonomy, and inspect analytics, AI metrics and an append-only activity log. The system is built with React 19 and TypeScript on the frontend, NestJS 11 with TypeORM and PostgreSQL on the backend, and a separate Python FastAPI AI service using a TF-IDF and calibrated Logistic Regression classifier trained on the BBC News dataset (2,225 documents). The classifier reaches 98.9% test accuracy and a macro F1 score of 0.988. The system uses JWT authentication with rotating refresh cookies, role-based access control, DTO validation, rate limiting, database triggers that keep reviews and versions append-only, and full-text search. Quality is supported by 285 backend unit tests, 269 end-to-end API tests against a real database, 277 frontend tests, 65 AI-service tests, 65 scripted API test cases, and a GitHub Actions CI pipeline.

# 1. Introduction

## 1.1 Background
Online publishing is now the main channel for news, blogs and organisational communication. Most simple blogging tools let any author publish directly, which does not suit teams that need editorial review, quality control and accountability.

## 1.2 Problem Statement
Small editorial teams lack an affordable tool that combines (a) a controlled review-and-publish workflow, (b) a version history and audit trail, (c) discovery features for readers, and (d) assistance for writers when classifying and tagging content. Without such a tool, articles are published without review, decisions are not recorded, and content is categorised inconsistently.

## 1.3 Objectives
1. Build a secure, role-based web platform for Readers, Writers, Editors and Admins.
2. Enforce an editorial state machine (Draft → Under Review → Changes Requested / Approved / Rejected → Published) on the server.
3. Keep append-only version, review and activity histories.
4. Provide full-text search, filters, likes, comments and notifications.
5. Integrate a machine-learning service for category prediction, tag extraction and related articles.
6. Provide analytics dashboards per role and an admin AI-metrics view.
7. Deliver the project with automated tests, CI and documentation.

## 1.4 Scope
In scope: web application (desktop and mobile responsive), REST API, PostgreSQL database, AI microservice, in-app notifications, analytics and CI. Out of scope: payments and subscriptions, native mobile apps, e-mail delivery, and multi-tenant hosting.

## 1.5 Target Users
Readers (public audience), Writers (contributors), Editors (review and publishing staff) and Administrators (platform owners).

## 1.6 Expected Outcomes
A working, tested and documented platform demonstrating the full article lifecycle, measurable AI assistance and role-specific dashboards.

# 2. Literature Review / Existing Systems

| System | Strengths | Weaknesses for our target users |
|---|---|---|
| WordPress [1] | Huge plugin ecosystem, mature editor | Editorial workflow needs plugins; complex to secure; no built-in ML assistance |
| Medium [2] | Clean reading experience, discovery | No private editorial review stage; the platform owns the content |
| Ghost [3] | Fast, modern Node.js CMS | Limited multi-step review; analytics focus on newsletters |
| Substack [4] | Simple publishing and subscriptions | Single-author focus, no editor role |

**Gap:** none of these provide a lightweight, self-hostable system with a *server-enforced* multi-role review workflow, append-only audit trails and built-in, measurable AI classification. Sonder targets this gap. Text classification with TF-IDF and linear models is a well-established, strong baseline for news categorisation [5][6].

# 3. Requirements Analysis

## 3.1 Functional Requirements

| ID | Requirement |
|---|---|
| FR-01 | Users can register (as Reader or Writer), log in, log out and refresh the session |
| FR-02 | Role-based access control for Reader, Writer, Editor and Admin |
| FR-03 | Writers can create, edit, autosave and delete drafts with a rich-text editor and cover image upload |
| FR-04 | Writers can submit for review; the server validates completeness (title, ≥200 words, category) |
| FR-05 | Editors can start a review, approve, request changes (with feedback) or reject |
| FR-06 | Editors can publish approved articles; published articles appear in the public feed |
| FR-07 | Every save creates a version; writers can compare versions and restore one |
| FR-08 | Readers can like and comment; editors moderate comments |
| FR-09 | In-app notifications for workflow events, comments and likes |
| FR-10 | Full-text search with category, author, tag, date and sort filters |
| FR-11 | AI suggestion of category, tags and related articles; related stories on article pages |
| FR-12 | Analytics dashboards for writers, editors and admins; admin user, taxonomy, activity-log and AI-metrics pages |

## 3.2 Non-Functional Requirements

| ID | Requirement | How it is met |
|---|---|---|
| NFR-01 Security | Passwords hashed, tokens protected | bcrypt; short-lived JWT in memory; httpOnly SameSite=Strict rotating refresh cookie; helmet; throttling |
| NFR-02 Performance | p95 < 500 ms for core reads | Measured p95: feed 345 ms, search 256 ms, facets 146 ms |
| NFR-03 Usability | Consistent, simple UI | Design system (DESIGN.md), light/dark themes |
| NFR-04 Accessibility | WCAG AA basics | Labels, focus states, keyboard shortcuts, vitest-axe tests |
| NFR-05 Reliability | Consistent data | Transactions, state machine, DB triggers, backups |
| NFR-06 Maintainability | Modular code | NestJS modules, typed API layer, lint + tests in CI |
| NFR-07 Scalability | Stateless API | JWT auth, separate AI service, indexed queries |
| NFR-08 Availability | Degrades gracefully | Related articles fall back to tags/category if AI is down |
| NFR-09 Responsiveness | Mobile support | Responsive app shell with a collapsible rail |
| NFR-10 Auditability | Who did what | Append-only activity log with an admin viewer |

## 3.3 Hardware and Software Requirements
**Hardware:** any 64-bit PC with 8 GB RAM and 5 GB disk. **Software:** Node.js 24, PostgreSQL 16+, Python 3.15, a modern browser, Git.

## 3.4 Feasibility Study
- **Technical:** all technologies are open source and well documented; the team has JavaScript and Python experience.
- **Economic:** no licence cost; it can be hosted on a single small VPS.
- **Operational:** the workflow mirrors how real editorial teams work, so training needs are low.
- **Schedule:** delivered in 10 milestones (M0–M9) within the semester.

# 4. System Design

## 4.1 Architecture
Sonder uses a three-tier architecture with an extra AI microservice. The React single-page application talks to the NestJS REST API (`/api/v1`) over JSON. The API owns all business rules and persists data in PostgreSQL through TypeORM. For AI features the API calls the internal FastAPI service with a shared `X-Internal-Token`; the browser never talks to the AI service directly.

![System architecture](diagrams/01-system-architecture.png)

## 4.2 Technology Justification
- **React + TypeScript + Vite:** component model, type safety, fast builds.
- **NestJS:** modular structure, dependency injection, guards and pipes for auth and validation.
- **PostgreSQL:** relational integrity, triggers, and built-in full-text search (`tsvector`, `websearch_to_tsquery`).
- **FastAPI + scikit-learn:** a simple, fast and well-tested ML stack.

# 5. Use Case Modeling

![Use case diagram](diagrams/02-use-case.png)

**Actors:** Visitor/Reader, Writer, Editor, Admin, AI Service (secondary).

**Main use cases:** Register/Login; Browse & Search; Read, Like & Comment; Create/Edit Draft; Request AI Suggestion; Submit for Review; Review (Approve / Request Changes / Reject); Publish; Moderate Comments; View/Restore Versions; View Notifications; View Analytics; Manage Users & Roles; Manage Categories & Tags; View Activity Log; View AI Metrics.

**UC-01 Submit Article for Review**

| Field | Description |
|---|---|
| Actor | Writer |
| Preconditions | Writer is logged in; article is in DRAFT or CHANGES_REQUESTED |
| Main flow | 1. Writer opens the draft. 2. Clicks *Submit*. 3. System validates title, ≥200 words and category. 4. Status becomes UNDER_REVIEW; a version and activity log entry are written. 5. Editors are notified. |
| Alternate flow | 3a. Validation fails → 422 with field details shown next to the fields. |
| Postconditions | Article appears in the editor review queue. |

**UC-02 Review Article**

| Field | Description |
|---|---|
| Actor | Editor |
| Preconditions | Article is UNDER_REVIEW |
| Main flow | 1. Editor opens the review queue. 2. Opens the article (review started, others see "being reviewed"). 3. Chooses Approve, Request changes (feedback required) or Reject (reason required). 4. System records an append-only review and notifies the writer. |
| Alternate flow | Invalid transition → 409 conflict. |
| Postconditions | Status is APPROVED, CHANGES_REQUESTED or REJECTED. |

**UC-03 Request AI Suggestion**

| Field | Description |
|---|---|
| Actor | Writer (primary), AI Service (secondary) |
| Preconditions | Draft has text |
| Main flow | 1. Writer clicks *Suggest*. 2. API sends clipped title and text to `/classify`. 3. AI returns a category with confidence, alternatives and tags. 4. Suggestion is stored; the panel shows it. 5. Writer accepts or ignores it; acceptance is recorded for metrics. |
| Alternate flow | Confidence < 0.65 → "No confident category suggestion" with alternatives; AI down → 503 with a friendly message. |

**UC-04 Publish Article** — Editor; precondition APPROVED; the editor clicks *Publish* in the publish queue, the article becomes PUBLISHED, is indexed for related-article search, and the writer is notified.

# 6. Data Flow Diagrams

![Context-level DFD](diagrams/04-dfd-context.png)


**Context level:** external entities Reader, Writer, Editor, Admin and AI Service exchange data with the Sonder system (credentials, articles, reviews, comments, search queries, suggestions, analytics).

![Level 1 DFD](diagrams/05-dfd-level1.png)

**Level 1 processes:** 1 Authenticate (D1 Users); 2 Manage articles (D2 Articles/Versions); 3 Editorial workflow (D2, D3 Reviews); 4 Comments & likes (D4); 5 Notifications (D5); 6 Search & discovery (D2); 7 AI suggestion (D6 AI suggestions, AI Service); 8 Analytics (D8 Views); 9 Administration (D1, D7 Activity logs).

# 7. Database Design

## 7.1 Entities and Relationships

![Entity relationship diagram](diagrams/03-erd.png)

Main tables: `users`, `articles`, `article_versions`, `article_reviews`, `categories`, `tags`, `article_tags`, `comments`, `article_likes`, `notifications`, `ai_suggestions`, `activity_logs`, `article_views`.

- A user writes many articles (1:N); an article belongs to one category (N:1).
- Articles and tags are M:N through `article_tags`.
- An article has many versions, reviews, comments, likes, views and AI suggestions (1:N each).
- A user receives many notifications; activity logs reference the acting user.

## 7.2 Constraints and Keys

![Database schema](diagrams/06-database-schema.png)

UUID primary keys; foreign keys with `ON DELETE` rules; `CHECK` on status and role enums; `UNIQUE` on user email (citext), category/tag slugs and (article, user) likes; triggers block UPDATE/DELETE on `article_versions`, `article_reviews` and `activity_logs` (append-only); a GIN index on the article search vector; composite indexes for feeds, dashboards and the activity log.

## 7.3 Normalisation
- **1NF:** all attributes are atomic; tags are stored in `article_tags` instead of a comma list.
- **2NF:** junction tables have composite keys and no partial dependencies (e.g. tag names live in `tags`, not `article_tags`).
- **3NF:** no transitive dependencies — author names live only in `users`, category names only in `categories`; counts are computed or stored only as documented denormalised counters.

# 8. User Interface Design

The interface follows a custom design system (dark green and sage palette, light and dark themes) with an app shell of top bar, left navigation rail, main content and a right rail.

![Home feed](screenshots/01-home-dark.jpg)

![Search with filters and highlighted matches](screenshots/02-search.jpg)

![Article page with related stories and article info](screenshots/03-article.jpg)

![Login](screenshots/04-login.jpg)

![Registration with role choice](screenshots/05-register.jpg)

Additional role screens (writer editor with the AI panel, version diff, review queue, publish queue, moderation, admin dashboard, users, taxonomy, AI metrics, activity log) are demonstrated live.

# 9. Frontend Implementation

![Frontend navigation and component structure](diagrams/07-frontend-navigation.png)


- **Structure:** `src/pages` (per role), `src/components`, `src/api` (typed axios client per resource), `src/context` (Auth, Theme, Notifications), `src/hooks`, `src/routes`.
- **Routing:** React Router with `ProtectedRoute` and `RoleRoute` wrappers; public, writer, editor, admin and account sections.
- **State:** Context API for auth/theme/notifications; local state for forms; the access token is held in memory only.
- **API integration:** an axios interceptor attaches the bearer token and performs a single-flight refresh on 401.
- **Forms:** client validation mirrors server rules; server 422 field errors are mapped onto fields.
- **Editor:** TipTap rich text with autosave, cover upload, AI suggestion panel and version diff.
- **Charts:** Recharts for dashboards (7/30/90-day ranges).
- **Responsive and accessible:** collapsible rail on mobile, keyboard shortcut "/" for search, axe tests.

# 10. Backend Implementation

![Editorial workflow state machine](diagrams/10-workflow-state.png)


- **Modules:** auth, users, articles, workflow, reviews, versions, categories, tags, comments, likes, notifications, uploads, search, ai, analytics, activity-log, health.
- **Pipeline:** helmet → CORS → cookie-parser → ThrottlerGuard → JwtAuthGuard → RolesGuard → ValidationPipe (whitelist DTOs) → controller → service → TypeORM repository.
- **Business logic:** `WorkflowService` holds a transition table; each transition runs in a transaction that updates the article, writes a review/version, logs activity and creates notifications.
- **Errors:** `AllExceptionsFilter` returns `{ statusCode, code, message, details? }` without stack traces in production.
- **Uploads:** Multer with type/size checks; images are re-encoded with sharp.
- **Migrations and seeds:** TypeORM migrations; a seed script creates demo users, stories, comments and views.

# 11. API Design and Documentation

![API request flow](diagrams/08-api-flow.png)


Base URL `/api/v1`. A complete Postman collection is in `docs/postman/` and a full endpoint reference in `report/api/api-reference.md`.

| Method | Endpoint | Role | Purpose |
|---|---|---|---|
| POST | /auth/register | Public | Create a Reader or Writer account |
| POST | /auth/login | Public | Log in, returns access token + refresh cookie |
| POST | /auth/refresh | Cookie | Rotate refresh token |
| GET | /auth/me | Any | Current user |
| GET | /articles | Public | Published feed (paging, category, sort) |
| POST | /articles | Writer | Create draft |
| PATCH | /articles/:id | Author | Update draft |
| DELETE | /articles/:id | Author/Admin | Soft delete |
| POST | /articles/:id/submit | Writer | Submit for review |
| POST | /articles/:id/review/approve | Editor | Approve |
| POST | /articles/:id/review/request-changes | Editor | Request changes |
| POST | /articles/:id/publish | Editor | Publish |
| GET | /articles/:id/versions | Author/Editor | Version history |
| POST | /articles/:id/comments | Reader+ | Comment |
| POST | /articles/:id/like | Reader+ | Like |
| GET | /search | Public | Full-text search with facets |
| POST | /articles/:id/ai/suggest | Author | AI category/tags |
| GET | /articles/:id/related | Public | Related articles |
| GET | /analytics/writer, /editor, /admin | Role | Dashboards |
| GET | /admin/users, /admin/activity-logs, /admin/ai/metrics | Admin | Administration |
| GET | /health | Public | API, DB and AI status |

Errors: 400 validation, 401 unauthenticated, 403 forbidden, 404 not found, 409 invalid transition, 422 incomplete article, 429 rate limited, 503 AI unavailable.

# 12. Testing and Quality Assurance

## 12.1 Test Summary

| Suite | Tool | Result |
|---|---|---|
| Backend unit | Jest | 285 / 285 pass |
| Backend end-to-end (real PostgreSQL) | Jest + Supertest | 14 suites, 269 / 269 pass |
| Frontend unit/component/a11y | Vitest + Testing Library + vitest-axe | 47 files, 277 / 277 pass |
| AI service | pytest | 65 pass |
| Scripted live API cases | Node script (`report/api/run-api-tests.mjs`) | 65 / 65 pass |
| Lint and type checks | ESLint, tsc | Clean |

## 12.2 Selected Test Cases

| ID | Test | Input | Expected | Actual | Status |
|---|---|---|---|---|---|
| TC-01 | Valid login | writer credentials | 200 + token | 200 | Pass |
| TC-02 | Invalid login | wrong password | 401 INVALID_CREDENTIALS | 401 | Pass |
| TC-03 | Missing field | register without email | 400 VALIDATION_ERROR | 400 | Pass |
| TC-04 | No token | GET /auth/me | 401 | 401 | Pass |
| TC-05 | Tampered/expired token | forged JWT | 401 | 401 | Pass |
| TC-06 | Forbidden | writer → /admin/users | 403 | 403 | Pass |
| TC-07 | Forbidden | reader → POST /articles | 403 | 403 | Pass |
| TC-08 | Unknown ID | random UUID | 404 | 404 | Pass |
| TC-09 | CRUD | create → read → update → delete draft | 201/200/200/204 | as expected | Pass |
| TC-10 | Status injection | PATCH with `status` | 400 (whitelist) | 400 | Pass |
| TC-11 | Incomplete submit | short draft | 422 with field details | 422 | Pass |
| TC-12 | AI suggestion | complete draft | 200 with category + tags | 200 | Pass |
| TC-13 | AI metrics | writer / admin | 403 / 200 | 403 / 200 | Pass |
| TC-14 | Analytics range | range=5d | 400 | 400 | Pass |
| TC-15 | Append-only | UPDATE on reviews | DB error | blocked by trigger | Pass |

## 12.3 Bugs Found and Fixed
- Append-only trigger logic short-circuited incorrectly → rewritten and covered by e2e tests.
- Unlike read a `[rows, count]` tuple as rows → fixed.
- Exception filter hid custom 5xx messages → fixed.
- AI metrics shape mismatch between backend and frontend → adapter `toAiMetrics()` added with tests.
- Oversized text rejected by the AI service → input clipped to 300/100k characters.
- "/" shortcut swallowed by a hidden mobile field → focus check added.

# 13. Security Implementation

- **Authentication:** bcrypt password hashes; short-lived JWT access token kept in memory; refresh token in an httpOnly, Secure (production), SameSite=Strict cookie, rotated on every refresh with reuse detection.
- **Authorisation:** `RolesGuard` on every protected route; ownership checks in services (writers only see their own drafts).
- **Input validation:** class-validator DTOs with `whitelist` and `forbidNonWhitelisted`; malformed JSON returns 400 `MALFORMED_JSON`.
- **Injection:** parameterised TypeORM queries only; rich text is sanitised on the server.
- **XSS/CSRF:** sanitised HTML, helmet headers, SameSite=Strict cookie, CORS allow-list.
- **Rate limiting:** throttler on auth and write endpoints.
- **Secrets:** stored in `.env` (git-ignored); only `.env.example` is committed; the AI service requires an internal token.
- **Uploads:** MIME/size checks and re-encoding.
- **Auditing:** append-only activity log with hashed IPs.
- **Dependencies:** `npm audit` reviewed (3 moderate, upstream TypeORM fix is breaking — documented).

# 14. Performance Optimization
- Indexes on feed, search (GIN), dashboard and activity-log queries; the writer dashboard query dropped from 150 ms to 4 ms.
- Pagination on all list endpoints; facets computed in a single query.
- View counting with a 30-minute dedupe per visitor (HMAC cookie) to keep writes low.
- Vite production build with code splitting; model loaded once at AI-service start-up.
- Measured p95 latency: feed 345 ms, search 256 ms, facets 146 ms, 0 errors.

# 15. AI Component

**15.1 Problem:** writers categorise and tag articles inconsistently, which harms discovery.

**15.2 Dataset:** BBC News dataset [6] — 2,225 articles in 5 categories (business, entertainment, politics, sport, tech); used for research purposes and not redistributed in the repository.

**15.3 Preprocessing:** lowercasing, English stop-word removal, TF-IDF with sublinear term frequency; vocabulary settings chosen with 5-fold cross-validation; stratified 80/20 train/test split.

**15.4 Model:** Logistic Regression on TF-IDF features, probability-calibrated with `CalibratedClassifierCV` (sigmoid). Compared with Multinomial Naive Bayes and Linear SVM; Logistic Regression was chosen for accuracy and calibrated probabilities. Tags are extracted from the highest-weighted TF-IDF terms; related articles use cosine similarity over TF-IDF vectors.

**15.5 Evaluation (held-out test set, 445 articles):**

| Metric | Value |
|---|---|
| Accuracy | 0.9888 |
| Macro F1 | 0.9884 |
| Low-confidence threshold | 0.65 |
| Coverage at threshold | 436 / 445 suggestions kept |
| Accuracy on kept suggestions | 99.5% |

![AI component flow](diagrams/09-ai-flow.png)

**15.6 Integration:** NestJS `AiClient` calls `/classify`, `/related`, `/reindex` and `/health` with an internal token; suggestions and acceptances are stored in `ai_suggestions` and shown on the admin AI-metrics page (acceptance and agreement rates by label). Published articles are reindexed automatically.

**15.7 Limitations:** only five news categories; English only; TF-IDF does not capture meaning beyond word overlap. Future work: sentence-embedding models and retraining on platform data.

# 16. Deployment and DevOps

![Deployment and CI/CD](diagrams/11-deployment-cicd.png)

- **Repository:** GitHub with `main` and `develop` branches and conventional commits.
- **CI (GitHub Actions):** backend job (PostgreSQL service, lint, unit, e2e, build); frontend job (lint, test, build, artifact upload); AI-service job (pytest).
- **Deployment architecture:** a reverse proxy serves the frontend build and forwards `/api` to the Node NestJS process; PostgreSQL and the uvicorn AI service run on the private network; uploads are stored on a persistent volume.
- **Environment variables:** documented in `.env.example` files.
- **Backups:** `scripts/backup-db.ps1` (pg_dump custom format) and `scripts/restore-db.ps1`.

# 17. Project Management (Agile)

| Sprint | Milestone | Deliverables |
|---|---|---|
| 1 | M0 | Documentation, repository, tooling |
| 2 | M1 | Authentication and roles |
| 3 | M2 | Articles, drafts, uploads |
| 4 | M3 | Editorial workflow, reviews, versions |
| 5 | M4 | Comments, likes, notifications |
| 6 | M5 | Search and discovery |
| 7 | M6 | AI service and integration |
| 8 | M7 | Analytics dashboards |
| 9 | M8 | Admin, activity log, hardening |
| 10 | M9 | Performance, security review, CI, report |

Tasks were tracked as a backlog per milestone; each milestone ended with passing tests and a demo.

# 18. Results and Discussion
All functional requirements FR-01 to FR-12 were implemented and verified by automated tests and live demonstration. The workflow cannot be bypassed from the client, histories are immutable at the database level, and the AI component reaches near-99% accuracy with an honest low-confidence fallback. Challenges included keeping backend and frontend contracts aligned (solved with adapters and shared tests) and making AI confidence meaningful (solved with calibration and a tuned threshold).

# 19. Limitations
- English-only content and five AI categories.
- In-app notifications use polling rather than WebSockets; no e-mail notifications.
- Autosave creates many versions; minor UI duplication in the review rail.
- Not yet deployed to a public host; three moderate npm advisories await an upstream fix.

# 20. Future Enhancements
Embedding-based AI and recommendation; WebSocket real-time notifications; e-mail digests; scheduled publishing; multi-language support; containerised cloud deployment with monitoring; a mobile app.

# 21. Conclusion
Sonder delivers a secure, tested and documented content publishing platform with a server-enforced editorial workflow, rich discovery features, role-specific analytics and an integrated, evaluated AI component. The project shows full-stack skills across React, NestJS, PostgreSQL, Python machine learning, security and DevOps.

# References
[1] WordPress.org, "WordPress Documentation," https://wordpress.org/documentation/, accessed Dec. 2026.
[2] Medium, "Medium Help Center," https://help.medium.com/, accessed Dec. 2026.
[3] Ghost Foundation, "Ghost Documentation," https://ghost.org/docs/, accessed Dec. 2026.
[4] Substack, "Substack Help," https://support.substack.com/, accessed Dec. 2026.
[5] F. Pedregosa et al., "Scikit-learn: Machine Learning in Python," *JMLR*, vol. 12, pp. 2825–2830, 2011.
[6] D. Greene and P. Cunningham, "Practical Solutions to the Problem of Diagonal Dominance in Kernel Document Clustering," *Proc. ICML*, 2006 (BBC News dataset).
[7] NestJS, "Documentation," https://docs.nestjs.com/. [8] React, "React Docs," https://react.dev/. [9] PostgreSQL Global Development Group, "PostgreSQL Documentation: Full Text Search," https://www.postgresql.org/docs/. [10] OWASP, "OWASP Top 10," https://owasp.org/Top10/.

# Appendices
- **A. Source code:** https://github.com/242790-sys/FS_FinalProject
- **B. API collection:** `docs/postman/Sonder.postman_collection.json`; full API test log `report/api/api-test-results.md`.
- **C. Setup guide:** see `README.md` (database, backend, AI service, frontend, tests, backups).
- **D. Design documents:** `docs/01`–`docs/09`, `DESIGN.md`, `backend/SECURITY-CHECKLIST.md`, `frontend/UI-CHECKLIST.md`, `ai-service/reports/evaluation.md`.
