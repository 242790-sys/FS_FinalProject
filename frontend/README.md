# Sonder — frontend

React 19 + TypeScript (strict) + Vite single-page app for Sonder. Milestones M0 (foundations), M1 (authentication & role management), M2 (articles & drafts), M3 (editorial workflow), M4 (versioning), M5 (comments & notifications), M6 (AI suggestions & related articles), M7 (search & discovery), M8 (analytics dashboards) and M9 (activity log & polish).
Visual rules: [`../DESIGN.md`](../DESIGN.md); screens and routes: [`../docs/07-ui-spec.md`](../docs/07-ui-spec.md).

## Getting started

```powershell
cd frontend
npm install
copy .env.example .env   # optional
npm run dev              # http://localhost:5173
```

If port 5173 is busy, Vite uses the next free port (for example 5174) and prints it. The `/api` proxy works the same on any port.

The dev server proxies `/api` to the NestJS backend at `http://localhost:3000`, so the API base URL defaults to `/api/v1`. Set `VITE_API_URL` to point somewhere else (for example a deployed API).

## Scripts

| Command                           | What it does                                                                |
| --------------------------------- | --------------------------------------------------------------------------- |
| `npm run dev`                     | Vite dev server on port 5173 with the `/api` proxy                          |
| `npm run build`                   | Type-check (`tsc -b`) and build to `dist/`                                  |
| `npm run preview`                 | Serve the production build locally                                          |
| `npm run lint`                    | ESLint (typescript-eslint, react-hooks, react-refresh, prettier-compatible) |
| `npm run format` / `format:check` | Prettier write / check                                                      |
| `npm test`                        | Vitest + React Testing Library, single run                                  |
| `npm run test:watch`              | Vitest in watch mode                                                        |
| `npm run typecheck`               | TypeScript only                                                             |

## Layout

```
src/
├── api/          axios instance (client.ts: token + single-flight refresh-on-401), one file per resource
├── context/      AuthProvider / ThemeProvider / NotificationProvider (+ useAuth / useTheme / useNotifications)
├── routes/       AppRoutes, ProtectedRoute + GuestOnlyRoute, role landing, left-rail items per role
├── components/
│   ├── layout/   AppShell, TopBar, LeftRail, RightRail (+ RightRailContent slot), MobileDrawer, AvatarMenu, SearchField
│   ├── search/   SearchFilters (filter row), AuthorFilter (combobox), Highlight (« » → <mark>)
│   ├── ai/       AiSuggestionPanel (editor rail), RelatedStories (article rail), AiContextNote and SummaryHelper (review rail)
│   ├── charts/   GroupedBarChart, LineChart, BarChart (Recharts wrappers), ChartTableFallback, StatFigure, RangeSwitch, DashboardParts (skeleton, error, section)
│   ├── articles/ FeedItem, ArticleFeed (Load more), StatusBadge, CoverImage, ArticleBody, TagInput, PopularTags, LikeButton
│   ├── comments/ CommentsSection, CommentComposer (2000-char counter), CommentHeader/CommentBody, FeedbackThread
│   ├── notifications/ NotificationBell (badge + desktop popover), NotificationItem
│   ├── editor/   RichTextEditor (TipTap), LeaveGuard (unsaved-changes prompt)
│   ├── reviews/  ReviewTimeline, ReviewActions (sticky decision bar), FeedbackDialog
│   ├── versions/ VersionDiff (word-level compare with the current story)
│   └── ui/       Button, Input/TextArea/Select, ConfirmDialog, EmptyState, Pagination, Spinner, Toast, TabNav, UnavailableAction
├── pages/        public/, writer/, editor/, admin/, account/
├── hooks/        useFocusTrap, useMediaQuery, useDebounce, useNow, useSlashShortcut, useRange (`?range=`), useRangeData (abortable dashboard loads)
├── lib/          validation and formatting helpers; articles.ts (status labels, cover checks, media URLs); reviews.ts (decision labels, waiting time); versions.ts (reason labels, restore rules, HTML → text, word diff); comments.ts (limits, error messages, placeholders); notifications.ts (type labels, safe links, bell label); ai.ts (50-word rule, percent, acceptance payload, review context line); search.ts (URL ↔ search state, sort defaults, active filters, date-range check, headline parsing); analytics.ts (ranges, change-vs-previous wording, time-in-review wording, chart dates, table sorting, activity phrases)
├── styles/       tokens.css (from DESIGN.md), global.css, table.css
└── types/        API types (UserDto, Paginated, ActivityLog, error shape)
```

## M2 screens (articles & drafts)

| Route                           | Screen            | Notes                                                                                                                                                    |
| ------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                             | Home feed         | Tabs Latest · Popular · one per category (`?feed=popular`, `?category=slug`); "Load more"; right rail popular tags + "Start writing"                     |
| `/article/:slug`                | Reader view       | Cover, title, author line, body (~70ch), tags; rail: author card + article info. like button and comments (see M5 below); related stories (see M6 below) |
| `/category/:slug`, `/tag/:slug` | Topic feeds       | Latest/Popular sort tabs; rail: tags                                                                                                                     |
| `/author/:id`                   | Author profile    | See M7 below                                                                                                                                             |
| `/me/stories`                   | My stories        | Status tabs (`?tab=drafts\|review\|changes\|published\|rejected`); "In review" also lists APPROVED; Edit / View / Delete draft                           |
| `/write`, `/write/:id`          | Article editor    | See below                                                                                                                                                |
| `/admin/taxonomy`               | Categories & tags | Category CRUD with AI label (409 `CATEGORY_IN_USE` shown in the dialog); tag rename/delete                                                               |

**Editor behaviour**

- One route `write/:id?`: the first save creates the draft (`POST /articles`) and replaces the URL with `/write/:id` without remounting.
- Save state in the toolbar: "New draft" → "Unsaved changes" → "Saving…" → "Saved · 2 min ago", or "Couldn't save" with the reason inline. Autosave runs 3 s after the last edit; a draft needs a title before it can be saved.
- Cover image: checked on the client (JPG/PNG/WebP, ≤ 4 MB, under Vercel's 4.5 MB request limit), previewed locally, uploaded with the next save; it can be removed before then. Server 413/415 errors are shown next to the field.
- Locked statuses (In review, Approved, Published, Not accepted) or someone else's story: read-only banner, disabled fields, no autosave. A 409 `ARTICLE_LOCKED` on save reloads the story and switches to read-only.
- Leaving with unsaved changes: browser prompt on reload/close, and a "Leave without saving?" dialog for in-app navigation (`useBlocker`; this is why `App.tsx` uses `createBrowserRouter`).
- **Version history** opens `/write/:id/versions` (see M4 below); before the first save it is unavailable with a tooltip. The AI suggestions panel is described under M6 below. Submit for review: see M3 below.
- TipTap (StarterKit + Link + Image + Placeholder) is lazy-loaded with the editor route only.

## M3 screens (editorial workflow)

API calls live in `src/api/reviews.ts` (submit, review queue, review/start, review decision, review history, publish queue, publish).

| Route                | Screen            | Notes                                                                                                                                                                                           |
| -------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/write/:id`         | Submit / feedback | **Submit for review** opens a confirm dialog (the story locks while in review). Unsaved changes are saved first. On success: toast "Submitted for review" → My stories "In review"              |
| `/editor/queue`      | Review queue      | UNDER_REVIEW rows: title, author, category, submitted (relative), waiting time, "Being reviewed by …". Oldest first; count in the heading; "Nothing waiting for review."                        |
| `/editor/review/:id` | Review workspace  | Calls `review/start` once on open (only when in review and not your own). Article rendered as readers see it; rail: author, status, version reviewed, AI suggestion (context only, M6), history |
| `/editor/publish`    | Publish queue     | APPROVED rows with **Publish** + confirm; success toast links to the live article                                                                                                               |

**Submit for review**

- A 422 `ARTICLE_INCOMPLETE` shows "Fix these before you submit" at the top of the editor: one item per `details` entry, ordered title → body → category → tags. Each item is a button that focuses its field, and the first problem field gets focus straight away. Fixing a field removes its item.
- A CHANGES_REQUESTED story must be edited before it can be resubmitted (the first edit moves it to DRAFT on the server), so the button is unavailable with a reason until then.
- When an editor asked for changes (or didn't accept the story) the right rail shows **Editor's feedback** first: helper text from docs/05 §6, the latest decision, reviewer, date and note, and the full review history collapsed in a `<details>`. The notes stay visible after the first edit turns the story back into a draft. My stories links here with "View feedback" (`/write/:id#feedback`, which moves focus to the section).

**Review workspace decisions**

- Sticky bar with four distinct actions: **Approve** and **Approve & publish** (confirm dialogs; the latter sends `publish: true`), **Request changes** and **Reject** (dialog with a required feedback field, checked inline; Reject says it can't be undone).
- 409 `INVALID_TRANSITION` (another editor decided first): the dialog closes, a message explains what happened and the story and history reload. 403 `CANNOT_REVIEW_OWN_ARTICLE`: "You can't review your own story…". Other errors stay in the dialog.
- When the story isn't UNDER_REVIEW, or it's your own, the buttons are disabled and an explanation (linked with `aria-describedby`) says why, with a link to the publish queue or live article where relevant.
- After a decision the editor returns to the review queue with a short toast.

Toasts can carry one link (`toast(message, { action: { label, to } })`); those stay for 10 s instead of 4 s.

Tests can render pages with a stand-in right rail: `renderWithProviders(ui, { withRail: true })`.

## M4 screens (versioning)

API calls live in `src/api/versions.ts` (list, snapshot, restore). `ArticleSummary`/`ArticleDetail` carry `currentVersion`; review rows carry `versionNumber`. Word diffs use the [`diff`](https://www.npmjs.com/package/diff) package.

| Route                 | Screen          | Notes                                                                                                                                                                     |
| --------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/write/:id/versions` | Version history | Writer (own), Editor, Admin. List of versions + selected version's preview; **Compare with current**; **Restore this version**. Stacked (list, then preview) below 768 px |

- **List**: `vN`, a plain reason ("First saved", "Saved", "Submitted for review", "Restored from v3", "Published"), who and when (relative; full date on hover). The current version says "Current" in text. Each row is a button with `aria-pressed`; ↑/↓/Home/End move between rows. Selecting a row loads its snapshot once (`GET …/versions/:n`) and keeps it.
- **Preview**: category, title, excerpt, body (`ArticleBody`), tags, status at the time.
- **Compare with current** (toggle, `aria-pressed`): title, excerpt and story text (HTML → plain text, one paragraph per block) diffed word by word. Additions are `<ins>` (underlined), removals `<del>` (struck through), each with visually hidden "[added: …]" / "[removed: …]" labels; category and tag changes are listed as "old → new". No colour fills.
- **Restore this version** shows only when the server would allow it: the author while the story is a Draft or Changes requested, or an Admin. Otherwise a sentence says why (editors: only the author; locked: which status). Confirm dialog "Restore v3? Your current text will be kept as a version too." On success: toast "Restored v3. It's now v5." and back to the editor (authors) or the review workspace (editors/admins who aren't the author), which loads fresh data. A 409 `ARTICLE_LOCKED` closes the dialog, explains it, and reloads the story.
- **Editor link**: the editor's **Version history** button saves unsaved changes first, then opens the history (if the save fails you stay put and see the error). Read-only stories go straight there.
- **Editors** reach the history from the review workspace's right rail ("View version history"). The rail shows "Version reviewed: Version N" from `currentVersion`, and each review in `ReviewTimeline` shows "Version N".

## M5 screens (comments & notifications)

API calls live in `src/api/comments.ts` (public comments, editorial feedback, delete, moderate, moderation list), `src/api/notifications.ts` (list, unread count, mark read, mark all) and `likeArticle` / `unlikeArticle` in `src/api/articles.ts`.

| Route / place        | Screen                | Notes                                                                                                                                                                             |
| -------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top bar              | Notification bell     | Text count badge ("3", "9+"), name "Notifications, 3 unread". ≥ 768 px: popover; below: link to `/notifications`                                                                  |
| `/notifications`     | Notifications         | All · Unread tabs (`?filter=unread`), numbered pages, **Mark all as read**; clicking an item marks it read and opens its link                                                     |
| `/article/:slug`     | Like + comments       | Like toggle and comments section under the story (see below)                                                                                                                      |
| `/write/:id`         | Notes with the editor | `FeedbackThread` in the right rail once a story has been submitted; the latest decision summary and `ReviewTimeline` stay above it. Posting is off once the story is published    |
| `/editor/review/:id` | Notes with the author | Same `FeedbackThread` under the review history                                                                                                                                    |
| `/editor/moderation` | Moderation            | Editors/Admins. All · Visible · Hidden · Deleted (`?state=`), divided list with story link, author, time, state in text, body; **Hide** / **Restore** inline, **Delete** confirms |

**Notifications**

- `NotificationProvider` (inside `AuthProvider`) fetches `GET /notifications/unread-count` on login, then every 30 s while the tab is visible. The timer stops when `document.hidden` and restarts with an immediate fetch when the tab returns; window focus also refreshes. Logged out: no requests, count 0.
- Popover: newest first, type icon, title, relative time; unread items say "Unread" next to a dot (not colour alone). Esc closes and returns focus to the bell; clicking outside or tabbing away closes it. **Mark all as read**, **See all notifications**.
- Notification links are followed only when they are in-app paths (`/…`).

**Likes**

- `aria-pressed` button, label "Like"/"Liked" plus the count. Updates straight away, rolls back with an inline message if the request fails. Logged-out visitors get "Log in to like this story" (`/login?next=…`).
- The article reloads once the session check settles (and when the user changes) so `likedByMe` is right.

**Comments**

- Count in the heading; composer for logged-in users with a live "n / 2,000 characters" count (empty and too-long checked before posting).
- Newest first, **Load more comments**. One level of replies: **Reply** (`aria-expanded`) opens an inline composer on top-level visible comments only.
- **Delete** on your own comments (editors/admins: any) with a confirm dialog; the comment becomes "Comment deleted" and its replies stay. Editors/admins get inline **Hide** / **Restore**; hidden comments show "Removed by a moderator" (moderators also see the hidden text, labelled, if the server sends it).
- 429: "You're commenting too quickly…". 409 `COMMENTS_CLOSED`: "Comments are closed on this story." and the composer goes away. 400 `INVALID_PARENT`: plain message under the field.
- Logged out: "Log in to join the conversation" link with `next=`.

Test helpers for M5: `src/test/comments.ts` (`makeComment`, `makeNotification`). Components that use `useNotifications()` without a provider get a zero count and no-op actions, so older tests need no wrapper.

## M6 screens (AI suggestions & related articles)

API calls live in `src/api/ai.ts` (suggest, record use, latest suggestion, related, admin metrics); types are `AiSuggestion`, `AiCategoryGuess`, `RelatedArticles`, `AiMetrics` in `src/types`. Charts use [`recharts`](https://recharts.org), which only loads with `/admin/ai`.

| Route / place        | Screen                  | Notes                                                                                                                                                                   |
| -------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/write/:id?`        | AI suggestions panel    | Right rail under Category and Tags (see below)                                                                                                                          |
| `/article/:slug`     | Related stories         | Right rail between the author card and article info: title, author, reading time from `GET /articles/:id/related`. Hidden when empty or on error. No AI branding        |
| `/editor/review/:id` | AI suggestion (context) | "AI suggested: Technology, 87% · tags …" from `GET /articles/:id/ai/latest`. Hidden on 404 (or any error). No actions                                                   |
| `/editor/review/:id` | AI summary (optional) | `SummaryHelper`: shows the stored summary or **Summarise story** (`/articles/:id/ai/summary`). Not on drafts. Errors are one sentence; the review actions are unaffected |
| `/admin/ai`          | AI metrics              | Admin rail item "AI metrics". Model version, suggestions made, pointer to `ai-service/reports/evaluation.md`; the three live rates as text; per-label bar chart + table |

**AI suggestions panel** (`components/ai/AiSuggestionPanel.tsx`, docs/07 §4.2)

- **Suggest category & tags** is disabled until the story has a title and 50 words; a hint under it (linked with `aria-describedby`) says what's missing and the current word count.
- Suggestions run on the saved story: a new draft, or one with unsaved changes, is saved first ("Saving draft…", then "Suggesting…"). If the save fails, the panel says so and the toolbar shows the save error.
- Result: "Suggested category: **Technology** (87%)" + **Use**; other options as small underlined text buttons ("Business (7%)"); tag chips (pills) each with a "+" button; **Dismiss**. Nothing changes the form until the writer clicks.
- **Use** sets the Category select; "+" adds the tag through the same form state TagInput uses. A tag already on the story shows a check and "(added)"; at 5 tags the "+" buttons are disabled with a sentence saying why.
- Low confidence (or no top category): "No confident suggestion. Closest: Technology (38%), Business (31%)." — the names are still clickable.
- A label with no matching Sonder category (`categoryId: null`) shows the raw label, but **Use** is disabled and a sentence explains why (map it in `/admin/taxonomy`).
- 503 `AI_UNAVAILABLE` or no connection: "Suggestions are unavailable right now. You can still choose a category yourself." Other errors show the server's message.
- "Similar published stories" lists `related` links (open in a new tab so the draft stays open).
- Always shown: "Suggestions are optional. Editors decide what gets published." Read-only stories show no button.
- **Acceptance**: after each save (autosave, Save draft, or the save before submitting) the panel compares what the writer used with the saved story and sends `PATCH /ai/suggestions/:id { acceptedCategory, acceptedTags }` 1 s later (several saves → one request; unchanged payloads aren't resent). `acceptedCategory` is true only when the writer clicked Use on the top suggestion and it is still the saved category; `acceptedTags` are tags added with "+" that are still saved. Anything queued is sent when the editor closes (e.g. after submitting). Failures are ignored and retried after the next save; saving never waits for it.

**Admin AI metrics**: rates show as "71%" or "No data yet". The chart (`role="img"` with a description) plots Suggested (muted grey) vs Agreed (pale green on dark, publication green on light) per label; the table below it has the same numbers plus "Used by writer". The test setup stubs `ResizeObserver` for Recharts.

## M7 screens (search & discovery)

API calls live in `src/api/search.ts` (`searchArticles` → `GET /articles?q=…`, `getSearchFacets` → `GET /search/facets`, `searchAuthors` → `GET /authors?q=`) and `getUserProfile` in `src/api/users.ts`. `listArticles` takes an `AbortSignal` and `tagMode`. Types: `SearchResult`, `SearchResults`, `SearchFacets`, `AuthorOption`, `UserProfile`, `SearchSort`, `TagMode`.

| Route / place                   | Screen         | Notes                                                                                                                                       |
| ------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `/search`                       | Search         | Search field, filter row, result count, results (FeedItem + highlighted headline), numbered pages; rail: active filters with remove buttons |
| `/author/:id`                   | Author profile | Avatar, name, bio, "12 stories · Joined March 2026", **Search their stories**; published stories with Load more; "Author not found" on 404  |
| `/category/:slug`, `/tag/:slug` | Topic feeds    | **Search within {topic}** links to `/search?category=…` / `/search?tags=…`                                                                  |
| Top bar                         | SearchField    | "/" focuses it (not while typing in a field or editor); Esc clears; Enter → `/search`, keeping the filters when already on the search page  |

**Search page** (`pages/public/SearchPage.tsx`, helpers in `lib/search.ts`)

- **All state is in the query string**: `q`, `category`, `tags` (comma-separated slugs), `tagMode=all`, `author` (id), `from`/`to` (YYYY-MM-DD), `sort`, `page`. Defaults are left out, so links are short and shareable; Back/Forward restores the filters. Typing replaces the history entry (no entry per letter); every other change pushes one and goes back to page 1.
- **Sort**: Relevance (default with a query, and only offered then), Newest (default without one), Oldest, Popular. A default sort follows the query; a sort the reader picked is kept.
- **Fetching**: changes to the query text wait 300 ms; filter, sort and page changes run at once. Each new request aborts the previous one (`AbortController`); facets load the same way.
- **Filters**: Category select with counts from the facets (all categories from `GET /categories`, counts from `/search/facets`); Tags as toggle chips (`aria-pressed`, pale green + check icon when selected) with **Match all tags** once two or more are chosen; Author combobox (`GET /authors?q=`, debounced, ↑/↓/Enter/Esc) that becomes a removable chip; From/To date inputs — a backwards range shows a message next to "To" and in the results, and nothing is fetched (a server 400 `INVALID_DATE_RANGE` shows the same message); Sort.
- **Results**: "134 results for “ai”" heading (also announced in a status region). Each result is a `FeedItem`; when the API sends `headline`, it replaces the excerpt and the text between « » is wrapped in `<mark>` (bold, underlined, neutral tint — not colour alone). The headline is split as plain text, never set as HTML. Page changes scroll to the top and move focus to the results heading.
- **States**: loading spinner (stale results stay dimmed while a new page loads), error + **Try again**, empty state "No stories match “x”. Check the spelling or remove a filter." with **Clear filters** (keeps the query).
- **Below 768 px**: the filter row is replaced by a **Filters (n)** button that opens a focus-trapped panel (Esc closes, focus returns to the button; footer "Show 134 results"); results come first and the active-filters summary sits below them.

## M8 screens (analytics dashboards)

API calls live in `src/api/analytics.ts` (`recordArticleView`, `getWriterAnalytics`, `getEditorAnalytics`, `getAdminAnalytics`, each taking `range` = `7d | 30d | 90d` and an `AbortSignal`); types are `WriterAnalytics`, `EditorAnalytics`, `AdminAnalytics` in `src/types`. All three pages are lazy-loaded, so Recharts stays in its own chunk and out of the main bundle.

| Route / place    | Screen              | Roles         | Notes                                                                                                                                                                                                                   |
| ---------------- | ------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/me/stats`      | Stats               | Writer, Admin | Totals (Views, Comments, Likes, Published) with the change vs the previous period; daily views line chart; most popular story; per-story table sortable by views/comments/likes. Empty state until a story is published |
| `/editor/stats`  | Editorial stats     | Editor, Admin | Pending reviews, awaiting publish (with queue links), average time in review ("1.5 days", "6 hours", "—"), your decisions; decisions per week stacked bars; recent activity with relative times and links               |
| `/admin`         | Dashboard (landing) | Admin         | All-time totals, then sections divided by rules: People (users by role + registrations line), Content (stories by status + published per week bars), Engagement (views, comments per week), Top categories table        |
| `/article/:slug` | View count          | Everyone      | `POST /articles/:id/view` once per visit (see below)                                                                                                                                                                    |

**Range**: `RangeSwitch` is a segmented control built from native radios (radiogroup semantics, arrow keys move). The value lives in `?range=`; the default 30 days is left out of the URL. A new range aborts the previous request and shows the skeleton again. Errors show the message and **Try again**.

**Charts** (`components/charts/`, docs/07 §5): `LineChart` (one series over days or weeks) and `BarChart` (weekly, one series or stacked). Neutral grid, muted axes, no gradients; the series is publication green on light and pale green on dark (`--chart-accent`). Every colour is a CSS variable used directly in the SVG, so a theme switch repaints without re-rendering. Dates read "Mar 4" on the axis and "March 4, 2026" / "Week of Mar 2" in tooltips and tables (calendar days are read in UTC so they never shift). Animation is 200 ms and off with `prefers-reduced-motion`. Several series get a text legend, and the third tone is a diagonal hatch (decisions: Approved = green, Changes requested = grey, Not accepted = hatched), so series never differ by colour alone. Each chart is `role="img"` with a description and carries a **Show as table** toggle (`ChartTableFallback`): the table is always in the accessibility tree (visually hidden until opened) and scrolls in its own box on narrow screens.

**StatFigure**: label, big tabular number, and the change in words — "Up 12% vs previous 30 days", "Down 8% …", "No change …", "Up from 0 in the previous 30 days", "No earlier data to compare" — with an arrow icon that only repeats the words. No colour coding.

**Sorting**: column headers are buttons inside `<th aria-sort>`; a new column sorts biggest first, clicking again flips it. Ties keep their order.

**View counting**: after a story loads on `/article/:slug`, the page sends `POST /articles/:id/view` once (fire and forget, errors ignored). Not sent for the author reading their own story or for anything that isn't Published. A ref keyed by article id stops a second request from StrictMode's double effect or the reload after the session check; the server also de-duplicates with a cookie.

## M9 — activity log & polish

**Activity log** (`/admin/activity`, Admin, lazy-loaded). The API calls are `listActivityLogs(query, signal)` and `listActivityActions()` in `src/api/admin.ts`. Formatting and URL helpers are in `src/lib/activity.ts`.

- **Filters**, all kept in the URL so a filtered view can be shared:
  - Actor: a combobox over `GET /admin/users?search=`, shown as a removable chip once chosen. Uses `?actor=&actorName=`.
  - Action: a multi-select built from `GET /admin/activity-logs/actions`, grouped into Stories, Comments, Categories & tags, People and Other. Esc closes it. Uses `?action=A,B`.
  - Entity type, and an optional `?entityId=` that comes from "All activity for this story".
  - Date range `?from=&to=`. Whole local days are sent as ISO, and "From" after "To" shows an error.
  - Any filter change resets the page to 1.
- **Table** (it scrolls inside its own box, and below 768 px each row becomes a stack of label/value pairs):
  - Time: relative, with the absolute time on hover.
  - Who: name and role, plus the hashed IP when there is one.
  - Did what: a plain phrase ("submitted a story for review") and the status change ("Draft → In review").
  - Target: a link. A published story opens `/article/:slug`, any other story opens `/editor/review/:id`, a user opens `/admin/users?q=` (the Users page now reads `?q=`), a comment opens its story's review page, and categories and tags open `/admin/taxonomy`. If the entity was deleted, the target is shown as text without a link.
  - **Details** expands a key/value list of the entry's metadata. No raw JSON is shown.
- Pagination offers 20, 50 or 100 rows per page. There are empty states (one for no filters, one for filters with no results) and an error state with **Try again**. A new filter aborts the request that is still running.
- **Backend shape:** the backend sends `{ id, at, actor{id,name,role}, action, entityType, entityId, entityTitle, meta, ip }`. `normalizeActivity` also accepts the older `createdAt` / `metadata` / `actor.email` fields.

**Polish:**

- **Focus:** after a route change, focus moves to `<main>` and the page scrolls to the top (`AppShell`).
- **Logout:** the app goes to `/` before it clears the session, so logging out no longer sends you to `/login?next=<protected page>`.
- **Submit errors:** the server names fields `bodyHtml` / `categoryId` in 422 submit errors. These are now mapped to the editor's Story and Category fields.
- **Comment count:** `CommentsSection` no longer calls the parent's setter inside a state updater, which removes React's "Cannot update a component while rendering" warning.
- **CSS order:** `global.css` is now imported before `App`, so component styles win over base styles of equal specificity.
- **Mobile touch targets:** controls are at least 44 px on screens ≤ 767 px.
- **Inputs:** they use a new `--control-border` token so their edge passes the 3:1 contrast needed for non-text UI.
- **Rail buttons:** a primary button inside the right rail keeps `--on-accent` text.
- **Small fixes:**
  - Icons no longer shrink in tight flex rows.
  - The logged-out top bar fits at 375 px.
  - The search filter column is wider.
  - Images in the story body and avatars load lazily.

**Accessibility tests:** `vitest-axe` runs through `expectNoAxeViolations()` (`src/test/axe.ts`) in the main page tests. The `color-contrast` rule is turned off in jsdom; contrast is checked against the tokens instead.

**Checklist:** [`UI-CHECKLIST.md`](UI-CHECKLIST.md) goes through the docs/07 review checklist with evidence. It also has the contrast table and the bundle sizes: the main chunk is 156.9 kB gzip, against a 250 kB target.

## Auth model

- The access token is kept **in memory only** (`api/tokenStore.ts`), never in `localStorage`.
- On load the app calls `POST /auth/refresh` (httpOnly cookie) to restore the session; screens wait quietly until it settles.
- The axios interceptor attaches `Authorization: Bearer …`. On a 401 it runs **one shared refresh** for all failing requests and retries each once. If the refresh fails the user is cleared and sent to `/login?next=…`.
- After login, users go to a safe same-origin `next` path, or their role landing page: Reader `/`, Writer `/me/stories`, Editor `/editor/queue`, Admin `/admin`.
- Hiding links is not access control — the API enforces every permission.

## Brand assets

`public/brand/` holds the logo files the app uses, copied from `Design/Sonder_Logo_Pack` and recoloured to the monochrome palette (see `docs/07-ui-spec.md` §1). The favicon is `sonder-favicon.svg`. `public/intro/` holds the first-visit feather animation (see `DESIGN.md` → First-visit intro).
