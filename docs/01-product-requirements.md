# 01 · Product Requirements

**Product:** Sonder — Smart Content Publishing & Creator Platform
**Source:** `Requirements/Smart_Content_Publishing_Platform_Requirements_and_Workflow.pdf` (course brief). Requirement IDs (FR-xx, NFR-xx) match the brief so grading can be traced directly. Anything marked **[Decision]** is a choice this project made where the brief was silent or offered options.

---

## 1. Product summary

Sonder is a CMS for writers, editors and readers. Writers draft articles, an AI component suggests a category, tags and related articles, editors review and approve, and readers discover, read and comment on published work. Every status change goes through a backend-enforced editorial workflow.

### 1.1 Goals

| # | Goal | Measured by |
|---|------|-------------|
| G1 | Demonstrate a complete full-stack workflow: write → AI classify → review → publish → read | Demo script in [09-roadmap.md](09-roadmap.md#4-demo-script) runs end-to-end without manual DB edits |
| G2 | Enforce role-based access and valid status transitions on the server | Every rule in [05-editorial-workflow.md](05-editorial-workflow.md) has a passing test |
| G3 | Provide an evaluated AI classification feature | Reported accuracy, precision, recall, F1 on a held-out test set |
| G4 | Meet the design system in `DESIGN.md` across reader, writer and editor screens | UI review checklist in [07-ui-spec.md](07-ui-spec.md#review-checklist) |

### 1.2 Out of scope

- Payments, subscriptions, paywalls.
- Real-time collaborative editing (two people typing in one article).
- Email delivery of notifications (in-app only). **[Decision]**
- Unpublishing or editing an already published article (see [05](05-editorial-workflow.md#published-articles)). **[Decision]**
- Social login / OAuth.
- Multiple AI features beyond classification and recommendation (the brief explicitly advises one primary AI feature). The one exception is the optional article summary for editors ([06 §10](06-ai-component.md#10-optional-article-summary-for-editors)): a small helper that nothing else depends on.

---

## 2. Users and roles

| Role | Who | Can do | Cannot do |
|------|-----|--------|-----------|
| **Reader** | Anyone with an account | Read published articles, search/filter, comment, like, save to a private Library, view notifications | Create articles, review, publish |
| **Writer** | Content creator | Everything a Reader can, plus create/edit/delete own drafts, accept AI suggestions, submit for review, view own versions and analytics | Approve, reject or publish anything; edit others' articles |
| **Editor** | Reviewer | Everything a Reader can, plus review queue, approve / request changes / reject, publish approved articles, moderate comments, editorial analytics | Review **their own** articles **[Decision]**; manage users |
| **Admin** | Platform operator | Everything, plus manage users and roles, categories, tags, settings, view activity logs and platform analytics | — |

- Visitors who are not logged in can browse and read published articles **[Decision]**; they must log in to comment, like or save.
- Public registration creates a **Reader** or **Writer** account (user chooses). Editor and Admin roles are granted only by an Admin. **[Decision]**
- A user has exactly one role. **[Decision]** (keeps guards simple; Editors and Admins inherit Reader abilities through the permission table, not through multiple roles.)

---

## 3. Functional requirements

Priority uses MoSCoW: **M** = Must (brief says "shall" and is in the Essential tier), **S** = Should, **C** = Could.

### FR-01 User Registration and Authentication — M

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-01.1 | Register with name, email, password | Email unique (case-insensitive); password ≥ 8 chars with a letter and a digit; 201 response returns the user without password hash |
| FR-01.2 | Log in / log out | Valid credentials return an access token; invalid return 401 with a generic message (no "email not found" leak); logout invalidates the refresh token |
| FR-01.3 | Passwords hashed | bcrypt, cost 12; plaintext never logged or returned |
| FR-01.4 | JWT sessions | Short-lived access JWT (15 min) + httpOnly refresh cookie (7 days) **[Decision]** |
| FR-01.5 | Role-based access | Every protected endpoint declares allowed roles; a disallowed role gets 403 |
| FR-01.6 | Role-based landing | After login, Reader → Home feed, Writer → My Stories, Editor → Review Queue, Admin → Admin Dashboard |

### FR-02 User Role Management — M

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-02.1 | Four roles: ADMIN, WRITER, EDITOR, READER | Stored as a Postgres enum on `users.role` |
| FR-02.2 | Admin manages users | Admin can list, search, change role, deactivate/reactivate users. An Admin cannot demote or deactivate themselves |
| FR-02.3 | Admin manages categories and settings | CRUD on categories; a category with articles cannot be deleted, only renamed or merged |
| FR-02.4 | Access restricted by role | Enforced by `RolesGuard` on the server; the UI hiding a button is not the control |
| FR-02.5 | Deactivated users | Cannot log in; their published articles stay visible |

### FR-03 Article Management — M

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-03.1 | Create article | Writer creates with at least a title; status starts as DRAFT |
| FR-03.2 | Edit / delete own drafts | Only the author, only while status is DRAFT or CHANGES_REQUESTED. Delete is a soft delete **[Decision]** |
| FR-03.3 | Save without publishing | "Save draft" persists without changing status |
| FR-03.4 | Fields | Title (≤ 150), subtitle/excerpt (≤ 300), body (rich text), cover image, one category, 0–5 tags **[Decision: limits]** |
| FR-03.5 | Submit for review | Requires title, body ≥ 200 words **[Decision]**, and a category. Server returns 422 listing the missing fields otherwise |

### FR-04 Editorial Workflow — M

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-04.1 | Statuses: DRAFT, UNDER_REVIEW, CHANGES_REQUESTED, APPROVED, PUBLISHED, REJECTED | Postgres enum; the only way to change status is through the workflow endpoints |
| FR-04.2 | Editors review submissions | Review queue lists UNDER_REVIEW articles, oldest first |
| FR-04.3 | Approve / reject / request changes | Each decision creates an `article_reviews` row. Request-changes and reject require a feedback note |
| FR-04.4 | Writer updates and resubmits | Writer edits a CHANGES_REQUESTED article and resubmits it |
| FR-04.5 | Only approved articles publish | Publishing anything not APPROVED returns 409 |

Full transition table: [05-editorial-workflow.md](05-editorial-workflow.md).

### FR-05 Content Versioning — M

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-05.1 | Maintain versions | A version snapshot (title, excerpt, body, category, tags) is saved on: manual save that changed content, submit, restore, publish **[Decision]** |
| FR-05.2 | Version records date and author | `article_versions.created_at`, `created_by` |
| FR-05.3 | View previous versions | Author, Editors and Admins can list versions and open any one read-only, with a diff against the current content **[S]** |
| FR-05.4 | Restore | Author (while editable) or Admin can restore; restoring copies the snapshot into `articles` and records a new version "Restored from vN". History is never rewritten |

### FR-06 Comments and Collaboration — S

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-06.1 | Readers comment on published articles | Logged-in users only; 1–2000 chars; one level of replies **[Decision]** |
| FR-06.2 | Editorial feedback between writer and editor | Separate `EDITORIAL` comment type, visible only to the author, Editors and Admins, allowed on non-published articles |
| FR-06.3 | View comments | Public comments paginated on the article page, newest first |
| FR-06.4 | Moderation | Editors and Admins can hide or delete any public comment; authors can delete their own comment. Hidden comments show "Removed by a moderator" |

### FR-07 Categorization and Tagging — M

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-07.1 | Assign a category | Exactly one category per article **[Decision]** |
| FR-07.2 | Writers add tags | Free-text tags normalised to lowercase slug; new tags created on the fly |
| FR-07.3 | Multiple tags | Up to 5 per article via `article_tags` |
| FR-07.4 | AI suggests category and tags | See FR-11 |

### FR-08 Search and Discovery — S

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-08.1 | Search published articles | Postgres full-text search on title, excerpt, body; results ranked by relevance |
| FR-08.2 | Filter | By category, tag(s), author, publication date range; combinable with search |
| FR-08.3 | Related articles | Up to 4 on each article page, from the AI similarity endpoint, falling back to shared-tag matching when AI is unavailable |
| FR-08.4 | Pagination and sorting | `page`, `limit` (default 10, max 50), `sort` = `newest` / `oldest` / `popular` / `relevance` |
| FR-08.5 | Saved stories (Library) | Any logged-in user can save published articles and see them, last saved first, in a private, paginated Library |

### FR-09 Notifications — S

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-09.1 | Notify writer when review starts | Editor opening an article in review workspace sends "An editor is reviewing *X*" once per review round |
| FR-09.2 | Notify on decision | Changes requested, approved, rejected — each with a link to the article and the feedback |
| FR-09.3 | Notify on publish | Writer is notified when the article goes live |
| FR-09.4 | Notification panel | Bell icon with unread count in the top bar; panel lists newest first; mark one / all as read |
| FR-09.5 | Editors notified of new submissions | All Editors get "New submission: *X*" **[Decision — from workflow Step 4]** |

Delivery is polling every 30 s **[Decision]**; Server-Sent Events are a stretch goal.

### FR-10 Analytics and Dashboard — S

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-10.1 | Writer analytics | Total views, comments, likes; per-article table; views-over-time line chart (7/30/90 days); most popular article |
| FR-10.2 | Editor analytics | Pending reviews count, average time-in-review, approved / rejected / changes-requested counts per period, recent editorial activity |
| FR-10.3 | Admin analytics | Users by role, new registrations over time, articles by status, published per week, comments per week, top categories |
| FR-10.4 | Charts | Recharts; every chart also has its numbers available in a table or tooltip |

### FR-11 AI-Based Content Classification — S

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-11.1 | Analyse content | Title + plain-text body sent to the AI service on demand ("Suggest") and automatically on submit |
| FR-11.2 | Suggest category and tags | Top category with confidence, up to 3 alternative categories, up to 5 tags |
| FR-11.3 | Recommend related articles | Up to 4 published articles by content similarity |
| FR-11.4 | Accept / modify / ignore | Suggestions are shown as chips; nothing is applied until the writer clicks. Acceptance is recorded for evaluation |
| FR-11.5 | Never auto-approves or publishes | AI service has no write access to the database and no workflow endpoint calls it for decisions |

Details: [06-ai-component.md](06-ai-component.md).

### FR-12 Activity Logging — C (Additional tier in brief, but cheap to build early)

| ID | Requirement | Acceptance criteria |
|----|-------------|---------------------|
| FR-12.1 | Record key actions | Article create, update, submit, approve, request changes, reject, publish, restore, delete; user login, role change, deactivate; comment moderation |
| FR-12.2 | Timestamp and user | `activity_logs.actor_id`, `action`, `entity_type`, `entity_id`, `metadata` JSON, `created_at` |
| FR-12.3 | Admin view | Filterable by actor, action, entity and date; paginated; read-only (no update/delete endpoint) |

### FR-13 Topic-Based Communities — C (added after the brief)

Small discussion groups inside Sonder, each about one category. Built in phases ([09 §1.1](09-roadmap.md#11-improvements-after-m9)); only the rows marked Done exist.

| ID | Requirement | Acceptance criteria | Status |
|----|-------------|---------------------|--------|
| FR-13.1 | Communities | Site admins create them (name, description, topic). Anyone can browse, search by name or description and filter by topic. A site admin can archive and reopen one; nothing is ever deleted through the app | Done |
| FR-13.2 | Membership | Any logged-in user joins or leaves a public community. Repeating either changes nothing. Only members and site admins see the member list | Done |
| FR-13.3 | Community roles | Community administrator (exactly one), Moderator, Member. Separate from the site roles and checked on the server on every request | Done |
| FR-13.4 | Transfer | The community administrator or a site admin hands the community to another active member; the previous one becomes a moderator. The community administrator cannot leave or be demoted before that | Done |
| FR-13.5 | Posts and comments | Active members write plain-text posts (title up to 150, text up to 5,000 characters) and comments with one level of replies. Authors edit and delete their own; the community administrator, moderators, site admins and (in public communities) site editors hide, restore and delete others'. Feeds are paged (newest or recently active). Sending the same text again within 5 minutes counts once. Archived communities are read-only | Done (C2) |
| FR-13.5a | Post notifications | A reply notifies the parent comment's author; a comment notifies the post's author (once, never yourself, only active members). The link opens the exact comment. Notifications never quote the post or comment. Sonder has no notification settings, so there are no preferences to respect yet | Done (C2) |
| FR-13.5b | Post search | Keyword search over visible posts (title weighted above text), optional community filter, best match, newest or recently active, paged. Only communities the reader may open are searched, using the same rule as opening one | Done (C2) |
| FR-13.6 | Private communities | Joining by request, removing and blocking members. Posts never reach non-members: not by address, API, search, notification or preview | Postponed (C3). Until then the API refuses to create one; every community is public |
| FR-13.7 | Reports | Members report posts and comments; moderators handle them | Postponed (C4) |

**Privacy.** Joining shows your name to the other members. Site administrators can open every community, including private ones, for moderation and safety; site editors cannot. The Communities pages say this.

---

## 4. Non-functional requirements

| ID | Requirement | How we meet it | Verified by |
|----|-------------|----------------|-------------|
| NFR-01 Performance | Pages < 3 s, API < 2 s, concurrent users | Indexes on status, author, category, published_at; GIN index for search; pagination everywhere; route-level code splitting | k6/autocannon run of 50 virtual users against feed and search: p95 < 2 s |
| NFR-02 Security | Hashing, JWT + RBAC, backend validation, HTTPS | bcrypt; guards; global `ValidationPipe` with whitelist; HTTPS in deployment; see [08](08-security-and-quality.md) | Security checklist + e2e tests for 401/403 |
| NFR-03 Reliability | Consistent data, transactions, no crashes, backups | Workflow actions run in one DB transaction; global exception filter; nightly `pg_dump` | Tests for rollback on failure; restore drill |
| NFR-04 Usability | Simple UI, clear navigation, clear forms, clear errors | `DESIGN.md`; errors say what went wrong and how to fix it | UI review checklist |
| NFR-05 Scalability | Growth in users/articles, extendable schema, modular backend | One NestJS module per domain; UUID keys; AI as a separate service | Architecture review |
| NFR-06 Maintainability | React components, NestJS modules, reusable code | Folder structure in [02](02-architecture.md) | Lint + structure review |
| NFR-07 Compatibility | Chrome, Firefox, Edge; desktop/tablet/mobile | Responsive layout rules in `DESIGN.md`; tested at 375, 768, 1280, 1440 px | Manual cross-browser pass |
| NFR-08 Data integrity | PK/FK, constraints, historical consistency | FKs with explicit `ON DELETE`; CHECK constraints; versions and reviews are append-only | Schema review; tests |
| NFR-09 Availability | Graceful recovery, backups | API keeps working if AI service is down (suggestions disabled, tag-based related articles); DB reconnect; health endpoints | Kill AI container during demo |
| NFR-10 AI accuracy | Relevant suggestions, manual override, no auto-publish, evaluated | Evaluation report with accuracy / precision / recall / F1 and confusion matrix; suggestion acceptance rate | `ai-service/reports/evaluation.md` |

---

## 5. Advanced features (brief requires 4–5)

All six recommended features are planned: Image Upload, Notifications, Search & Filtering, Pagination & Sorting, Analytics Dashboard, Activity Logs. Each maps to an FR above.

## 6. Assumptions

- Single language (English) content and UI.
- Single-tenant: one publication, not many.
- Up to ~10k articles and ~1k concurrent users is the design target for a course project.
- The AI model is trained on a public labelled news dataset and the platform's categories are aligned to that dataset's labels at launch (see [06](06-ai-component.md#categories)).
