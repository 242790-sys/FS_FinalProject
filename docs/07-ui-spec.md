# 07 · UI Specification

Visual rules live in [`DESIGN.md`](../DESIGN.md) ("The Independent Editorial Desk"). This document says **which screens exist, what is on them, and how `DESIGN.md` applies to each**. If the two disagree on looks, `DESIGN.md` wins.

## 1. Brand

- **Name:** Sonder. Tagline (footer lockup): READ • WRITE • DISCOVER.
- **Assets:** `Design/Sonder_Logo_Pack/sonder_logo_pack/svg/` → copy into `frontend/public/brand/`.

| Use | File |
|-----|------|
| Top bar, light theme | `sonder-primary-horizontal.svg` |
| Top bar, dark theme | `sonder-primary-horizontal-dark-bg.svg` |
| Collapsed rail / mobile header | `sonder-quill-mark-white.svg` (on the black rail) or `sonder-monogram.svg` |
| Footer | `sonder-footer-lockup.svg` |
| Favicon / PWA | `sonder-favicon.svg`, `sonder-app-icon.svg` |

- **Palette reconciliation [Decision]:** the interface is monochrome (see `DESIGN.md`). The copies of the logo pack in `frontend/public/brand/` are recoloured to match: forest `#17351F` → ink `#111111`, sage `#B9CBAE` → grey `#9A9A9A`, cream `#F6F2E9` → white. The original green pack in `Design/` stays as the source. Do not add logo colours as extra UI tokens.

## 2. Tokens

Generate `frontend/src/styles/tokens.css` from the `DESIGN.md` front matter:

```css
:root[data-theme="light"] {
  --canvas: #FFFFFF; --surface: #F4F4F4; --text: #111111; --text-muted: #5C5C5C;
  --border: #E0E0E0; --rule: #111111;   --ink: #111111;  --on-ink: #FFFFFF; --rail: #111111;
}
:root[data-theme="dark"] {
  --canvas: #111111; --surface: #1B1B1B; --text: #F2F2F2; --text-muted: #A6A6A6;
  --border: #333333; --rule: #F2F2F2;   --ink: #F2F2F2;  --on-ink: #111111; --rail: #000000;
}
:root {
  --rail-text: #FFFFFF; --rail-text-muted: #A6A6A6;
  --accent: var(--ink); --on-accent: var(--on-ink);   /* .on-rail inverts to white/black */
  --radius-control: 0; --radius-panel: 0; --radius-image: 0; --radius-input: 0;
  --space-1: 8px; --space-2: 16px; --space-3: 24px; --space-4: 32px;
  --font-sans: 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
  --font-display: 'Barlow Condensed', 'Arial Narrow', 'Roboto Condensed', sans-serif;
  --font-heading: var(--font-display);   /* weights: display 800, heading 700, nav 600 */
}
```

The right rail is white: it re-points the `--rail-*` tokens at the canvas values, so components written for "the rail" render black on white there.

**Errors [Decision]:** there is no error hue. `--danger` equals the text colour; validation and failure messages always carry an icon, words and bold weight, and invalid inputs get a 2 px edge.

Black (the dark theme) is the default for every visitor who has not picked a theme, whatever the OS setting. The toggle in the profile menu switches between black and white; the choice is saved in `localStorage` (`sonder-theme`) and restored on later visits. `index.html` applies the saved or default theme and paints the matching background before any stylesheet loads, so there is no white flash.

## 3. App shell

```
┌──────────────────────────────── Top bar ─────────────────────────────────┐
│ ☰  Sonder        [ 🔍 Search Sonder        ]        [Write]  🔔3  (avatar) │
├────────────┬───────────────────────────────────────────┬─────────────────┤
│ Left rail  │ Main column (neutral canvas)               │ Right rail      │
│ (black)    │                                           │ (white)         │
│ Home       │                                           │ contextual      │
│ Library    │                                           │                 │
│ Stories    │                                           │                 │
│ Review…    │                                           │                 │
└────────────┴───────────────────────────────────────────┴─────────────────┘
```

- **Left rail items by role** (current item: white block with black bold text + `aria-current="page"`):

| Reader | Writer adds | Editor adds | Admin adds |
|--------|-------------|-------------|------------|
| Home, Search, Communities, Library (saved stories), Profile | My stories, Stats | Review queue, Publish queue, Moderation, Editorial stats | Dashboard, Users, Categories & tags, Activity log, Settings |

- Visitors see Home and Communities. Screens always say "Community administrator", because the site has admins too.
- **Top bar:** "Write" button (Writer/Admin) uses the primary action style; notification bell with unread count (text count, not just a dot); avatar menu: Profile, Theme, Log out.
- **Responsive:** ≥ 1280 px all three regions; 768–1279 px right rail collapses to a toggleable panel; < 768 px left rail becomes a drawer, right-rail content moves below the main content. No horizontal scrolling.

## 4. Routes and screens

### 4.1 Public / Reader

| Route | Screen | Main column | Right rail |
|-------|--------|-------------|------------|
| `/` | Home feed | Tabs: **Latest · Popular · {category}**; feed items (avatar, author, date → title → excerpt → thumbnail right → reading time, likes, comments); pagination "Load more" | Popular tags, Top writers, "Start writing" prompt for Readers |
| `/article/:slug` | Article | Cover, title, author line, body at max ~70ch, tags, like and save buttons, comments (one-level replies; `#comment-<id>` opens the page at that comment, marked with an ink line). A 3 px ink line under the top bar shows progress through the body only; hidden when the body fits on screen | Author card, Related articles (AI), article info |
| `/library` | Library (logged in) | The reader's saved stories, last saved first: feed items with a Saved toggle, numbered pages. A story removed here stays until reload so it can be saved again. Empty state: "No saved stories yet. Choose Save on a story to keep it here." | — |
| `/search?q=` | Search | Search field + filter row (Category, Tags, Author, Date range, Sort), results reuse feed item, result count, empty state with suggestions | Active filters summary |
| `/category/:slug`, `/tag/:slug` | Topic pages | Feed filtered | Related tags; on categories also a link to the communities on that topic |
| `/communities` | Communities | Search, topic filter, **All · Joined · Posts** tabs (Joined when logged in; Posts searches posts by keyword with a community filter and sort), flat rows: name, description, topic, members, Private / Archived / Joined in words. Site admins get **New community**, which opens a form on the page | How it works, privacy |
| `/communities/:slug` | Community | Name, description, topic, members, posts; **Join**, **Leave** (confirm) or **Log in to join**; **New post** for members; **Manage** for the community administrator and site admins; tabs **Posts** (search, sort, paged feed) and **Members** (for members) | Who runs it, privacy |
| `/communities/:slug/new` | New post | Title and text with character counts; the button is disabled while sending | — |
| `/communities/:slug/posts/:id` | Post | Title, author, date, "Edited", text; Edit and Delete for the author, Hide/Restore and Delete for moderators; the article comment section reused (replies one level deep). `#comment-<id>` scrolls to that comment | — |
| `/communities/:slug/manage` | Manage community | Tabs **Members** (Make moderator, Remove as moderator, Hand over with confirm) and **Details** (edit; archive and reopen for site admins) | Roles |
| `/@:userId` | Author profile | Bio, published articles | — |
| `/login`, `/register` | Auth | Centred form on neutral canvas, no rails; register asks name, email, password, "I want to: Read / Write" | — |
| `/notifications` | Notifications (mobile; desktop uses a popover) | List, unread first marker, "Mark all as read" | — |

### 4.2 Writer

| Route | Screen | Notes |
|-------|--------|-------|
| `/me/stories` | My stories | Tabs by status: Drafts · In review · Changes requested · Published · Not accepted. Rows: title, status label, last updated, views (published). Actions per row depend on status (Edit, View feedback, View). Empty state: "No drafts yet. Write your first story." + Write button |
| `/write`, `/write/:id` | Article editor | Toolbar: save state ("Saved · 2 min ago" / "Saving…" / "Unsaved changes"), Preview, Version history, **Submit for review**. Central: title field, excerpt, TipTap body, cover upload. Right rail: **Category** select, **Tags** input (max 5), **AI suggestions** panel, editor feedback thread when status was CHANGES_REQUESTED. Read-only banner when locked ("In review — you can't edit until an editor responds.") |
| `/write/:id/versions` | Version history | List left (vN, reason, author, date), selected version preview, "Compare with current" diff, **Restore this version** (with confirm dialog) |
| `/me/stats` | Writer dashboard | Range switch 7/30/90 days; totals row (Views, Comments, Likes); views-over-time line chart; per-article table sortable by views |

**AI suggestion panel** (right rail, writer editor):
- Button **Suggest category & tags** (disabled until title + ~50 words).
- Result: "Suggested category: **Technology** (87%)" + [Use] ; alternatives as small text links; tag chips each with "+"; [Dismiss].
- Low confidence: "No confident suggestion. Closest: Technology (38%), Business (31%)."
- Unavailable: "Suggestions are unavailable right now. You can still choose a category yourself."
- Small note: "Suggestions are optional. Editors decide what gets published."

**Submit validation:** submitting an incomplete article shows an inline list at the top of the editor ("Add a category", "Body needs at least 200 words — currently 143") and focuses the first problem field.

### 4.3 Editor

| Route | Screen | Notes |
|-------|--------|-------|
| `/editor/queue` | Review queue | Rows: title, author, category, submitted (relative time), waiting time, "Being reviewed by …" if claimed. Sort oldest first. Count in page title |
| `/editor/review/:id` | Review workspace | Main: article as readers would see it. Right rail: author, status, version reviewed, AI suggestion (context), optional AI summary, review history timeline, editorial feedback thread. Sticky action bar: **Approve**, **Approve & publish**, **Request changes**, **Reject**. Request changes / Reject open a dialog with a required feedback field. Reject dialog states it can't be undone |
| `/editor/publish` | Publish queue | APPROVED articles; **Publish** with confirm |
| `/editor/moderation` | Comment moderation | Recent comments with article link; Hide / Restore / Delete |
| `/editor/stats` | Editorial dashboard | Pending reviews, average time in review, decisions per week (bar chart), recent activity list |

**AI summary panel** (right rail, review workspace, not on drafts): heading "AI summary (optional)", a sentence saying the story's title and text go to an outside AI service, and **Summarise story**. While it runs: "Summarising…". The result shows the summary, key points, the model and time, and "It can be wrong, so check it against the story"; focus moves to it. If the story changes later: "The story has changed since this summary was written" with **Summarise again**. Errors are one sentence under the button; the review actions are never blocked. The button is 44px tall on phones.

### 4.4 Admin

| Route | Screen | Notes |
|-------|--------|-------|
| `/admin` | Platform dashboard | Sections (not one card per number): People (users by role, registrations chart), Content (articles by status, published per week), Engagement (views, comments per week), Top categories |
| `/admin/users` | Users | Search, role filter; change role (select + confirm), deactivate/reactivate. Own row cannot be demoted |
| `/admin/taxonomy` | Categories & tags | Categories table with AI label mapping; tags list with usage counts, rename, delete |
| `/admin/activity` | Activity log | Filters: actor, action, entity, date; table with timestamp, actor, action, target, details (from/to status) |
| `/admin/ai` | AI metrics | Model version, offline evaluation summary, live acceptance rates |
| `/admin/settings` | Settings | Site name, default theme, comments on/off, max tags |

**First-visit intro [Decision]:** the first visit to `/` shows the feather GIF on a black screen once, then fades into the home page; see `DESIGN.md` → First-visit intro. It is `components/intro/FirstVisitIntro.tsx`, mounted next to `<App />` in `main.tsx`; it changes no route.

## 5. Shared components

| Component | Behaviour notes |
|-----------|-----------------|
| `FeedItem` | Divider below, no card. Title is the strongest element. Thumbnail right on ≥ 768 px, below title on mobile. Whole title is the link; engagement icons have `aria-label`s |
| `StatusBadge` | Icon + text label from [05 §6](05-editorial-workflow.md#6-writer-facing-status-language). Published/Approved use a solid ink fill; others an ink outline. Never colour alone |
| `Button` | Variants: `primary` (solid ink block, inverts on hover), `secondary` (transparent, border), `danger` (neutral with explicit wording + confirm dialog), `ghost` (icon only, needs `aria-label`, ≥ 40×40 px target) |
| `SearchField` | Square, thin ink border, icon, placeholder "Search Sonder"; `/` focuses it; Enter goes to `/search` |
| `Pagination` | Feed: "Load more"; tables: numbered pages with page size |
| `EmptyState` | One sentence + one action; no illustrations |
| `ConfirmDialog` | Used for Reject, Publish, Restore, Delete, role changes. Title says the action; button repeats the verb ("Reject article") |
| `Chart*` | Recharts wrappers: neutral grid, `--text-muted` axes, single series in `--accent` on dark / `--rail` on light; tooltips; table fallback |
| `Toast` | Short confirmations ("Submitted for review"); errors stay inline next to what failed |

## 6. Copy rules

- Use plain verbs: "Submit for review", "Request changes", "Publish now".
- Errors say what happened and what to do: "Your session expired. Log in again to keep editing." — not "Error 401".
- Avoid filler marketing language on app screens. Keep marketing-style copy to the landing and empty states only.

## 7. Accessibility

- WCAG 2.1 AA contrast for text on canvas and on the black rail (muted `#5C5C5C` on white ≈ 6.7:1; `#A6A6A6` on `#111111` ≈ 7.9:1).
- Visible focus ring: 2 px `--focus-ring` (ink on the canvas, white in the black rail) outline + offset, on every interactive element.
- Keyboard: full navigation; dialogs trap focus and close on Esc; drawer returns focus to the menu button.
- Landmarks: `header`, `nav` (left rail), `main`, `aside` (right rail).
- Form fields have visible labels; errors linked with `aria-describedby`.
- Respect `prefers-reduced-motion`; motion is limited to short fades/slides (≤ 200 ms).

## Review checklist

Before a screen is "done":
- [ ] Monochrome only: black left rail, white canvas and right rail, no hue anywhere in the chrome.
- [ ] Square geometry; ink fills only on selection, focus and primary actions.
- [ ] No cards around feed items; dividers instead. No glass or neon; the only gradient is the static low-contrast checkerboard, and glow stays soft (titles, logo, hovered controls).
- [ ] Title > excerpt > metadata hierarchy holds.
- [ ] Statuses and errors have text, not only colour.
- [ ] Works at 375, 768, 1280, 1440 px; no horizontal scroll.
- [ ] Keyboard-only pass and visible focus.
- [ ] Empty, loading, error states exist.
