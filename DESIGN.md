---
name: Smart Content Publishing & Creator Platform
description: An editorial publishing platform with a focused reading feed, writer workspace, and review workflow.
colors:
  canvas-light: "#FFFFFF"
  canvas-dark: "#111111"
  surface-light: "#F4F4F4"
  surface-dark: "#1B1B1B"
  text-primary-light: "#111111"
  text-primary-dark: "#F2F2F2"
  text-muted-light: "#5C5C5C"
  text-muted-dark: "#A6A6A6"
  border-light: "#E0E0E0"
  border-dark: "#333333"
  rule-light: "#111111"
  rule-dark: "#F2F2F2"
  ink-light: "#111111"
  ink-dark: "#F2F2F2"
  rail-light: "#111111"
  rail-dark: "#000000"
  rail-text: "#FFFFFF"
  rail-text-muted: "#A6A6A6"
typography:
  page-title:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "2.75rem"
    fontWeight: 800
    lineHeight: 1
    textTransform: uppercase
  article-title:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "1.875rem"
    fontWeight: 800
    lineHeight: 1.05
  section-head:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.15
  nav:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    letterSpacing: "0.04em"
    textTransform: uppercase
  body:
    fontFamily: "'Inter', system-ui, 'Segoe UI', Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "'Inter', system-ui, 'Segoe UI', Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
  kicker:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 700
    letterSpacing: "0.12em"
    textTransform: uppercase
rounded:
  control: "0"
  panel: "0"
  image: "0"
  input: "0"
  avatar: "50%"
spacing:
  feed-gap: "24px"
  section-gap: "32px"
  page-gutter: "32px"
  compact: "8px"
  standard: "16px"
  generous: "24px"
components:
  left-rail:
    backgroundColor: "{colors.rail-light}"
    textColor: "{colors.rail-text}"
    activeBackground: "{colors.rail-text}"
    activeText: "{colors.rail-light}"
  right-rail:
    backgroundColor: "{colors.canvas-light}"
    textColor: "{colors.text-primary-light}"
  primary-action:
    backgroundColor: "{colors.ink-light}"
    textColor: "{colors.canvas-light}"
    rounded: "{rounded.control}"
  search-field:
    backgroundColor: "{colors.canvas-light}"
    border: "1px solid {colors.rule-light}"
    rounded: "{rounded.input}"
---

# Design System: Smart Content Publishing & Creator Platform

## Overview

**Creative North Star: "The Black-and-White Broadsheet"**

Sonder should look like a printed publication: white paper, black ink, strong headlines and hard rules. The structure stays the familiar reading layout — a top bar, a persistent left navigation rail, a central stream of stories and a narrower right rail for context — but every surface is monochrome and every shape is square.

The palette has no hue. White is the page, ink (`#111111`) is the type and the key interface, and a few neutral greys carry secondary text and quiet dividers. The left rail is a solid black column; the right rail is white, part of the page. A dark theme is the same system inverted, and it is the default: black is what every visitor sees until they switch to white, which is then remembered.

Reader, writer, editor and admin screens share one visual language. Reader pages prioritise discovery and reading, writer pages the editor and drafts, editor pages the queues and decisions, admin pages tables and metrics.

**Key characteristics:**
- Editorial hierarchy: heavy condensed headline, compact metadata, grey excerpt, quiet engagement row.
- Three-column desktop composition: black navigation, white feed or workspace, white context rail.
- Monochrome only: no accent hue, no colourful backgrounds in the interface chrome.
- A static, translucent checkerboard texture under the whole interface (the only gradient in the system).
- Restrained white light: a soft glow on page titles, headlines, key section heads and the logo, and on controls while hovered.
- Blocky geometry: square corners, hard rules, rectangles rather than pills and cards.
- Divider-first: thin grey lines between stories, heavy ink rules under section heads.

## Colors

All colour lives in `frontend/src/styles/tokens.css`. Components use the tokens only; no hard-coded colours.

### Light theme (the reference)
- **Canvas** (`#FFFFFF`): page background, top bar, right rail, popovers and dialogs.
- **Surface** (`#F4F4F4`): hover fills, code blocks, image placeholders. Never a card background.
- **Text** (`#111111`): headlines, body, labels, icons.
- **Muted text** (`#5C5C5C`, ≈ 6.7:1 on white): excerpts, dates, hints, secondary labels.
- **Border** (`#E0E0E0`): thin dividers between stories, rows and quiet regions.
- **Rule / control border** (`#111111`): inputs, outlined labels, dialog and popover edges, heavy section rules.
- **Ink / on-ink** (`#111111` / `#FFFFFF`): primary buttons, the selected state, the focus ring.
- **Rail** (`#111111`) with **rail text** (`#FFFFFF`) and **rail muted** (`#A6A6A6`, ≈ 7.9:1): the left navigation column.

### Dark theme
The same system inverted: canvas `#111111`, surface `#1B1B1B`, text and ink `#F2F2F2`, muted `#A6A6A6`, border `#333333`, rule `#F2F2F2`. The left rail is `#000000` with a hairline edge so it stays separate from the near-black canvas.

### How selection works
`--accent` / `--on-accent` mean "the selected or primary fill". On the canvas they are ink on white. Inside `.on-rail` they invert to white with black text, so the current left-rail item is a white block. The right rail re-points the `--rail-*` tokens at the canvas values, so anything written for "the rail" renders black on white there.

### Named rules

**The No Hue Rule.** The interface uses white, ink and greys only. Real content (cover images, user avatars) keeps its own colours; the chrome around it does not add any.

**The Ink Is a Signal Rule.** A solid ink fill marks the primary action or the selected item. Don't use it as decoration.

**The Never Colour Alone Rule.** Errors, statuses and selections are monochrome, so they are always told apart by an icon, words, weight, an underline or a heavier edge. `--danger` equals the text colour; errors carry an icon, words and bold weight, and invalid inputs get a 2 px edge.

## Typography

Two families, both under the SIL Open Font License (free to embed on the web), loaded from Google Fonts with `display=swap` in `frontend/index.html`. If the fonts are slow or blocked, text shows at once in the fallback (`Arial Narrow` for display, the system sans for body). No serif anywhere in the interface.

- **Display — Barlow Condensed ExtraBold (800):** heavy, condensed, block-like letters in the spirit of industrial poster type. Used only for page titles, headlines and big figures.
  - **Page titles (`h1`):** 44 px (36 px on phones), uppercase, line height 1.
  - **Headlines:** feed titles (26–30 px), article titles (48 px, 36 px on phones), preview and version titles. Sentence case so long headlines stay readable; the weight carries the presence.
  - **Figures:** dashboard and AI-metric numbers.
- **Headings — Barlow Condensed Bold (700):** section heads (`h2`, `h3`), article sub-heads and the Start writing block (uppercase).
- **Navigation — Barlow Condensed SemiBold (600):** left-rail items and tabs, uppercase, 0.04 em tracking; the current item steps up in weight.
- **Kickers — Barlow Condensed Bold:** 13 px uppercase, 0.08–0.12 em tracking. Rail section heads, table headers, status badges, the feed category and page kickers.
- **Body — Inter (400, 500 for names, 600–700 for buttons and labels):** 16 px, line height 1.6. Excerpts, metadata, forms, buttons, comments and article text. Excerpts are muted grey.
- **Wordmark:** the Sonder logo SVG, unchanged (recoloured copies live in `frontend/public/brand/`).

Keep the split strict: condensed for display, headings and navigation; Inter for everything people read at length. Never set body copy in the condensed face.

## Layout

### Desktop structure

1. **Left rail:** fixed width (240 px; 72 px collapsed), solid black, white labels and line icons. Groups are separated by a thin translucent white rule and a small uppercase label.
2. **Main column:** white, flexible. The home page shows a tab row (underline tabs) and the editorial list of stories. Writer, editor and admin pages use the same column for editors, queues and tables.
3. **Right rail:** 300 px, white, separated from the main column by a thin grey line. Holds popular tags, the Start writing block, related stories, article info, review context and AI helpers.

The top bar is white with a 1 px ink rule underneath. It holds the menu button, the black Sonder logo, a square search field with a thin ink border, and on the right the black Write button, the notification bell and the avatar.

### Feed composition

Each story is a row in an editorial list, never a card:
- Metadata line: avatar, author, uppercase category kicker, date.
- Condensed ExtraBold headline, then a grey excerpt clamped to three lines.
- Rectangular thumbnail on the right on wide screens, with a thin grey border and square corners.
- Reading time and engagement counts with simple line icons.
- A thin grey divider below each story.

### Responsive behaviour

- **Desktop (≥ 1280 px):** all three columns.
- **Laptop / tablet (768–1279 px):** the right rail becomes a panel that slides in from the right (toggle in the top bar) with a 2 px ink edge.
- **Mobile (< 768 px):** the left rail becomes a black drawer; the right rail stacks under the main content behind a heavy ink rule; thumbnails sit under the headline; touch targets are at least 44 px; no horizontal page scroll.

## Elevation & Depth

Flat, with two restrained exceptions: the checkerboard texture and a soft white light. No drop shadows on panels (`--shadow-popover` is `none`), no glass. Popovers, menus, dialogs, toasts and tooltips are solid rectangles with a 1–2 px ink border. Hierarchy comes from rules, weight and whitespace.

### Checkerboard texture
- One static grid drawn with a CSS `conic-gradient` (no images) on the body, top bar, main column, both rails and the mobile drawer. It is fixed to the viewport, so every region shares the same continuous grid.
- Cells are 32 px (24 px on phones). Alternate cells are lifted by a translucent tint (`--checker-ink`): white at 2.2 % on the dark canvas (charcoal on lighter charcoal), black at 2.2 % on white, white at 3.2 % in the black left rail.
- It never moves or animates. Solid controls, inputs, popovers and images sit on top of it, so text contrast is unchanged.

### Light
- **Title glow (`--title-glow`):** `0 0 16px` white at 16 % behind page titles (`h1`), feed and article headlines, version titles, section heads in the main column and the Start writing heading. Never on paragraphs, metadata, labels or navigation text at rest.
- **Logo glow (`--logo-glow`):** a 6 px white drop-shadow on the logo.
- **Hover glow (`--hover-glow`):** `0 0 14px` white at 20–22 % around buttons, left-rail items, tags, the avatar, the search box and inputs, plus a brighter edge (`--edge-hover`) and a slightly brighter fill for primary buttons (`--accent-hover`). Tabs get a matching soft text glow. Transitions are 180 ms, one-shot; no pulsing or looping.
- **Light theme:** white light does not show on white, so the title and logo glows are off and the hover glow becomes a soft ink halo at 16 %. Inside the black left rail the hover glow stays white in both themes.

**The Divider-First Rule.** Separate stories and rows with thin grey lines; separate sections with a heavy ink rule under a kicker heading.

## Shapes

- Every radius token is `0`: buttons, inputs, tags, badges, panels, images and menus are square.
- Avatars are the only round element.
- Icon buttons are square hit areas (at least 40 px, 44 px on phones).

## Components

### First-visit intro
- On a visitor's first visit to the home page, a full-screen black stage plays the feather GIF (`frontend/public/intro/sonder-feather-intro.gif`, a copy of `Design/SONDER Feather Glow Reveal.gif` with its loop flag removed, so it plays once): SONDER stays still while the small glowing feather circles beneath it and comes to rest.
- 16 frames x 110 ms (1.76 s), a 0.45 s hold on the last frame, then the whole screen fades out over 0.9 s to reveal the real home page, which has been loading underneath.
- Shown once: `localStorage['sonder-intro-seen']` is set as soon as it starts, so a refresh or a later visit goes straight to the page. Skipped entirely for `prefers-reduced-motion`, on any page other than `/`, or when storage is blocked.
- A quiet "Skip intro" button and the Escape key end it early. The page behind is inert while it plays. If the GIF has not arrived within 4 s, the black screen fades instead.
- The stage is `--intro-stage` (pure black, to match the GIF) in both themes; the GIF is shown at its native 299 x 317 px (78 vw on phones) and is never upscaled.

### Top bar
- White, ink bottom rule, one row on desktop.
- Search: square field, thin ink border, ink search icon.
- Write: solid black button with white text and a pen icon (icon only on phones).
- Notification bell and avatar stay minimal; the unread count is a small ink block with a white number.

### Left rail
- Black background, white text and icons.
- Current destination: white block with black bold text and `aria-current="page"`.
- Hover: a faint white tint. Groups separated by a thin rule and an uppercase label.
- Keep every existing destination for every role.

### Right rail
- White, thin grey left border.
- Section heads are uppercase kickers over a 2 px ink rule.
- Popular tags are rectangular outlined labels (1 px ink border). Hover adds the surface fill, a brighter edge and the hover glow.
- **Start writing:** a rectangle with a 2 px ink border, an uppercase condensed heading, a muted line of copy and a black call-to-action button.

### Buttons
- **Primary:** solid ink, contrasting text; hover brightens the fill and edge slightly and adds the hover glow.
- **Secondary:** transparent with an ink border; hover adds the surface grey, a brighter edge and the hover glow.
- **Danger:** like secondary with a 2 px border; always explicit wording and a confirm dialog.
- **Ghost:** square icon button with an accessible label.

### Tabs, pagination, filters
- Tabs are text with a 3 px ink underline and bold weight on the current item, over a 1 px ink rule.
- The current page and pressed filter chips are solid ink blocks with white text, plus `aria-current` / `aria-pressed` and a check icon where one exists.

### Forms
- Inputs are white with a 1 px ink border and square corners; invalid inputs get a 2 px edge.
- Field errors are bold with an icon; form-level errors are a white box with an ink border and a 4 px left rule.
- Labels are always visible.

### Status badges
- Uppercase kicker type with an icon and words. Published/Approved use a solid ink fill; every other status uses an ink outline.

### Writer workspace
- Title and body editor central and uncluttered; toolbar buttons square.
- Save state, preview and submit actions in a predictable toolbar; AI suggestions sit in the white right rail as outlined chips and are always optional.

### Editor review workspace
- Article, author, current status and review history together.
- Approve, Request changes and Reject are distinct labelled buttons; the timeline uses rules, not coloured dots.

### Dashboards and analytics
- Charts are ink on white: the main series is solid ink, the secondary series mid grey, the third a diagonal hatch, so they are distinguishable without colour. Always offer the data as a table.
- Tables use uppercase kicker headers over a 2 px ink rule and thin grey row dividers.
- Group metrics into sections with rules; don't scatter them into decorative cards.

## Do's and Don'ts

### Do
- Keep the interface strictly white, ink and grey in both themes.
- Use Barlow Condensed for titles, headlines, headings, navigation and kickers; Inter for body text and controls.
- Use square corners and hard rules for structure.
- Use solid ink for the primary action and the selected item, and invert to white inside the black rail.
- Mark every status, selection and error with words, icons, weight or edges.
- Keep reader, writer, editor and admin screens recognisably one product.

### Don't
- Don't add any accent hue, glassmorphism or neon, and no gradients beyond the checkerboard.
- Don't make the glow strong, coloured or animated, and don't put it on body text or metadata.
- Don't let the checkerboard read as a racing flag: keep it low contrast and static.
- Don't round containers, buttons or inputs, and don't use pills.
- Don't wrap stories or sections in shadowed cards.
- Don't add decorative animation; keep motion to short functional slides and fades (≤ 200 ms) and respect `prefers-reduced-motion`.
- Don't let metadata compete with headlines.
- Don't rely on colour, or the absence of it, to communicate anything.
