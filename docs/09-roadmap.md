# 09 · Roadmap, Traceability & Demo

Order follows the brief's development priority (§10). Each milestone ends with something demonstrable.

## 1. Milestones

| # | Milestone | Scope | Done when |
|---|-----------|-------|-----------|
| M0 | Foundations | Repo, docker-compose (postgres), NestJS + React + FastAPI skeletons, lint/format, tokens.css from DESIGN.md, AppShell with rails and theme toggle | `docker compose up` shows the empty shell in both themes |
| M1 | Auth & roles (P1) | users table + migration, register/login/refresh/logout, guards, ProtectedRoute, role landing, admin user list + role change, seeds | Each seeded role logs in and lands on its home; 401/403 tests pass |
| M2 | Articles & drafts (P2) | categories, tags, articles, TipTap editor, save draft, My stories, cover upload | Writer creates, edits, deletes a draft with cover and tags |
| M3 | Editorial workflow (P3) | WorkflowService, submit, review queue, review workspace, decisions, publish queue, article_reviews | Full DRAFT → PUBLISHED and CHANGES_REQUESTED loop works; all [05 §3](05-editorial-workflow.md#3-rules-that-must-have-tests) tests pass |
| M4 | Versioning & integrity (P4) | article_versions, history UI, diff, restore, transactions, constraints | Restore works; failure-injection test rolls back |
| M5 | Comments & notifications (P5) | public comments + replies, editorial feedback thread, moderation, notifications + bell polling | Writer sees every decision notification; editor hides a comment |
| M6 | AI (P6) | ai-service train/evaluate, /classify, /related, /reindex, suggestion panel, acceptance tracking | Evaluation report generated; suggestions usable and optional; fallback when AI is stopped |
| M7 | Search & discovery (P7) | full-text search, filters, sort, pagination, topic pages, related articles | Search + filters combine correctly; related articles appear |
| M8 | Analytics (P8) | views/likes tracking, writer/editor/admin dashboards with Recharts | Dashboards show seeded data with charts and tables |
| M9 | Logs & polish (P9) | activity log UI, responsive pass, accessibility pass, performance run, backups, deployment | Checklists in [07](07-ui-spec.md#review-checklist) and [08](08-security-and-quality.md#9-security-checklist-before-submission) all ticked |

Activity logging (FR-12) is cheap to wire in from M1 via `ActivityLogService.record()`; only the admin UI waits for M9.

### 1.1 Improvements after M9

| # | Improvement | Status | Scope |
|---|-------------|--------|-------|
| I1 | Comment links and touch size (FR-06) | Done | A comment notification opens the story at that comment, fetching older pages when needed; if the comment is gone it opens the comments section. Comment actions are 44px tall on phones |
| I2 | Optional article summary for editors | Done | On request, a hosted model (Groq, `openai/gpt-oss-120b`) summarises a submitted story in the review workspace. Daily limits, one retry, works without a key, provider kept behind one interface ([06 §10](06-ai-component.md#10-optional-article-summary-for-editors)). The classifier is unchanged |
| I3 | Communities (FR-13) | C1, C2 done; C2 in review | C1 communities, membership, roles, transfer · C2 posts, comments, notifications, search inside a community. Communities stay public. Further phases wait for approval after the C2 review |

Postponed, not part of the current work: C3 private communities, join requests, removing and blocking members · C4 reports on posts and comments · C5 sample data and final pass for communities · upvotes on community posts.

## 2. Advanced-feature coverage (brief §8, needs 4–5)

| Feature | Milestone |
|---------|-----------|
| Image upload | M2 |
| Notifications | M5 |
| Search & filtering | M7 |
| Pagination & sorting | M2 (lists), M7 (search) |
| Analytics dashboard | M8 |
| Activity logs | M1 (backend), M9 (UI) |

## 3. Traceability matrix

| Req | Backend module(s) | Key endpoints | Screens | Tests |
|-----|-------------------|---------------|---------|-------|
| FR-01 | auth, users | `/auth/*` | Login, Register | auth e2e |
| FR-02 | users, common/guards | `/admin/users/*` | Admin › Users | roles e2e |
| FR-03 | articles, uploads, tags | `/articles`, `/me/articles`, `/articles/:id/cover` | My stories, Editor | articles e2e |
| FR-04 | workflow, reviews | `/submit`, `/review`, `/publish`, `/reviews/*` | Review queue, Review workspace, Publish queue | workflow e2e + unit |
| FR-05 | versions | `/articles/:id/versions*` | Version history | versions unit + e2e |
| FR-06 | comments | `/comments`, `/feedback`, `/moderation/*` | Article, Review workspace, Moderation | comments e2e |
| FR-07 | categories, tags, ai | `/categories`, `/tags`, `/ai/suggest` | Editor right rail, Admin › Taxonomy | tags unit |
| FR-08 | articles, ai | `GET /articles`, `/related` | Search, Home, Article | search e2e |
| FR-09 | notifications | `/notifications*` | Bell, Notifications | notifications e2e |
| FR-10 | analytics | `/analytics/*` | Stats pages, Admin dashboard | analytics unit |
| FR-11 | ai, ai-service | `/ai/*`, internal `/classify`, `/related` | AI panel, Admin › AI | pytest + e2e |
| FR-12 | activity-logs | `/admin/activity-logs` | Admin › Activity | logs e2e |
| FR-13 | communities | `/communities*`, `/community-posts*`, `/community-comments*` | Communities, Community, Manage community, New post, Post | communities unit + e2e, community-posts e2e, Communities and Posts tests |

## 4. Demo script

Run against seeded data (≈ 8 minutes):

1. **Reader** browses Home (dark theme), switches to light, searches "machine learning", filters by Technology, opens an article, sees related articles, comments.
2. **Writer** logs in → lands on My stories. Creates "The Future of Artificial Intelligence in Healthcare", clicks **Suggest** → gets Technology + AI / Healthcare / Machine Learning, accepts category and two tags, uploads a cover, saves. Tries to submit with a short body → clear validation message. Completes and submits.
3. **Editor** logs in → Review queue shows it with a notification. Opens it (writer gets "being reviewed"). **Request changes** with feedback.
4. **Writer** sees notification, reads feedback, edits (status returns to Draft), opens version history, compares v1 vs current, resubmits.
5. **Editor** approves and publishes (or "Approve & publish").
6. **Reader** sees the article on Home; likes and comments.
7. **Writer** opens Stats → views and comments appear in the chart.
8. **Admin** opens Dashboard, Activity log (shows the whole chain with from/to statuses), changes a user's role, views AI metrics.
9. **Resilience:** stop the AI container → writer sees "Suggestions are unavailable"; article page still shows tag-based related articles.
10. **Guard check:** with the Writer token, call `POST /articles/:id/review` from a REST client → 403.
