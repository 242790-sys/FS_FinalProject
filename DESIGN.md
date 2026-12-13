---
name: Smart Content Publishing & Creator Platform
description: An editorial publishing platform with a focused reading feed, writer workspace, and review workflow.
colors:
  canvas-dark: "#171717"
  canvas-light: "#FFFFFF"
  surface-dark: "#1F1F1F"
  surface-light: "#F7F7F7"
  text-primary-dark: "#F2F2F2"
  text-primary-light: "#242424"
  text-muted-dark: "#A6A6A6"
  text-muted-light: "#6B6B6B"
  border-dark: "#383838"
  border-light: "#E5E5E5"
  secondary-green: "#184118"
  accent-green: "#DFF0D8"
typography:
  wordmark:
    fontFamily: "Georgia, 'Times New Roman', serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1
  page-title:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.2
  article-title:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  control: "999px"
  panel: "12px"
  image: "4px"
  avatar: "50%"
spacing:
  feed-gap: "24px"
  section-gap: "32px"
  page-gutter: "32px"
  compact: "8px"
  standard: "16px"
  generous: "24px"
components:
  side-panel:
    backgroundColor: "{colors.secondary-green}"
    textColor: "{colors.text-primary-dark}"
  primary-action:
    backgroundColor: "{colors.accent-green}"
    textColor: "{colors.secondary-green}"
    rounded: "{rounded.control}"
  search-field:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.text-primary-dark}"
    rounded: "{rounded.control}"
---

# Design System: Smart Content Publishing & Creator Platform

## Overview

**Creative North Star: "The Independent Editorial Desk"**

The interface should feel like a working publication, not a generic admin template. Its visual reference is Medium's reading experience: a restrained top bar, a persistent left navigation rail, a central stream of article previews, and a narrower right rail for recommendations or contextual actions. The page gives the writing and reading content the most space. Navigation and supporting information remain present but visually secondary.

Use the dark appearance as the primary reference shown in the supplied screenshot. The main canvas uses near-black and charcoal surfaces; the side panels are the distinct deep green surface. The light appearance uses white and soft off-white main surfaces while retaining the same green side-panel identity. The pale green accent is reserved for selected states and important actions. Do not turn the whole interface green.

The product has three working contexts—reader, writer, and editor—but they should share one visual language. Reader pages prioritize article discovery and reading. Writer pages prioritize drafts, the editor, and performance. Editor pages prioritize review queues, article status, and decision history.

**Key Characteristics:**
- Editorial hierarchy: article title, author, date, excerpt, and engagement are easy to scan.
- Three-column desktop composition: navigation, main feed or workspace, and contextual rail.
- Dark/light neutral canvas with green navigation panels and pale green interaction accents.
- Thin dividers and restrained surfaces instead of a stack of decorative cards.
- Dense enough for frequent publishing work, with generous spacing around article content.

## Colors

The palette is neutral first. Green identifies navigation and brand structure; pale green identifies active controls and selected states. Preserve readable contrast in both themes.

### Primary
- **Dark canvas** (`#171717`): Main page background in dark mode.
- **Light canvas** (`#FFFFFF`): Main page background in light mode.
- **Dark surface** (`#1F1F1F`): Search fields, popovers, and contained surfaces in dark mode.
- **Light surface** (`#F7F7F7`): Search fields and contained surfaces in light mode.
- **Primary text** (`#F2F2F2` dark / `#242424` light): Article titles, navigation labels, and important interface text.
- **Muted text** (`#A6A6A6` dark / `#6B6B6B` light): Dates, metadata, excerpts, and secondary labels.
- **Divider** (`#383838` dark / `#E5E5E5` light): Separates feed items and major regions without creating heavy boxes.

### Secondary
- **Publication green** (`#184118`): Background for the left navigation panel and right contextual panel. Use the same green consistently across both side panels so they read as one structural layer.
- **Pale green accent** (`#DFF0D8`): Selected navigation states, primary action surfaces, focus indicators, and subtle status highlights. Pair with publication green for text and icons.
- **Green on canvas:** Use publication green for links or small indicators only when contrast against the active canvas is sufficient. Do not use pale green for long body text.

### Named Rules

**The Green Belongs to the Rails Rule.** Keep the two side panels green. The central reading and writing canvas remains neutral.

**The Pale Accent Is a Signal Rule.** Use pale green to show selection, focus, or a primary action—not as a decorative fill on every component.

**The Neutral Reading Rule.** Long-form article text and article previews sit on neutral backgrounds to protect readability.

## Typography

Use a clean sans-serif stack for the application interface and article feed, with a serif wordmark to preserve the editorial character of the reference. Prefer system fonts over loading a decorative typeface.

- **Wordmark:** Georgia or a comparable serif, bold. Large enough to anchor the top bar, but do not reuse this treatment for every heading.
- **Page titles:** Sans-serif, bold, approximately 28px on desktop. Use for dashboard and section headings.
- **Article titles:** Sans-serif, bold, approximately 24px on desktop with tight line height. These are the strongest elements inside feed items.
- **Body and excerpts:** Sans-serif, approximately 16px with comfortable line height. Keep article excerpts muted but readable.
- **Metadata:** Sans-serif, approximately 14px. Author, publication, date, reading time, and engagement counts should be visually quieter than the title.
- **Navigation labels:** Sans-serif, approximately 16px. Use medium weight and clear icon-to-label alignment.

Avoid using several font families or mixing decorative serif headings into every section. The wordmark is the only prominent serif element in the application shell.

## Layout

### Desktop structure

Use a three-region layout beneath a single horizontal top bar:

1. **Left navigation rail:** Fixed-width panel containing the product wordmark area or compact brand mark, primary navigation, library/profile links, and writer/editor destinations. Its background is publication green.
2. **Main content region:** Flexible central column. On the reader home page, show a feed with a tab row and vertically stacked article previews. On writer and editor pages, use the same central column for drafts, review queues, or the article editor.
3. **Right contextual rail:** Narrower panel for recommendations, staff picks, quick links, writing prompts, article information, or contextual statistics. Its background is also publication green.

Keep the top bar visually separate with a fine bottom divider. It contains the menu control, wordmark, search field, and account-level actions. The search field should be prominent but not wider than the main content needs.

### Feed composition

Each article preview is a horizontal row on wide screens:
- Author avatar, author/publication name, and date at the top.
- Article title and a short excerpt in the text column.
- Optional thumbnail aligned to the right.
- Engagement actions and counts beneath the content.
- A thin divider between adjacent previews.

Do not wrap every preview in a raised card. The feed should read as a continuous publication stream. Use spacing and dividers to separate stories.

### Spacing and alignment

Use a consistent 8px spacing rhythm. Keep the main feed comfortably inset from its region edges. Article rows need enough vertical separation to distinguish stories without making the feed feel sparse. Align navigation icons and labels to a shared vertical axis. Align the right rail content to a consistent inset.

### Responsive behavior

- **Wide desktop:** Show all three regions and the full top bar.
- **Tablet:** Keep the main content dominant. Collapse or narrow the right rail before compressing article text; retain access to its content through a secondary panel or section.
- **Mobile:** Replace the persistent left rail with a menu or compact navigation drawer. Hide the right rail from the primary reading flow and move its useful content below the feed or into dedicated screens. Article previews become single-column; thumbnails may sit below or beside the title only when there is enough width.
- Keep search, account access, and the primary writing action reachable at narrow widths. Avoid horizontal page scrolling.

## Elevation & Depth

The interface is flat by default. Use tonal differences, panel backgrounds, and thin borders to establish hierarchy. Avoid large drop shadows and floating-card stacks. Popovers, menus, and dialogs may use a subtle shadow only when they must separate from nearby content. The central canvas should remain visually calm; the green rails provide the strongest surface contrast.

**The Divider-First Rule.** Separate feed rows and regions with fine lines and spacing before reaching for shadows.

## Shapes

Use restrained geometry. The page itself is square-edged; controls and small interactive elements may be more rounded.

- **Search and pill actions:** Fully rounded ends, matching the compact control language in the reference.
- **Context panels:** Slightly rounded corners only when the panel is a contained module rather than a full-height rail.
- **Article thumbnails:** Minimal corner rounding; imagery should feel editorial, not like app tiles.
- **Avatars:** Circular.
- **Inputs and menus:** Clear outlines or tonal boundaries, with a visible focus state.
- **Dividers:** Straight, thin, and low contrast.

Avoid applying the same large radius to every container. Do not place icons inside decorative rounded-square tiles unless the icon is itself a control.

## Components

### Top bar
- Maintain a single horizontal row on desktop.
- Keep the wordmark prominent and the search field visually distinct from the canvas.
- Group account actions on the right: primary writing action, notifications, and profile/avatar.
- On smaller screens, reduce secondary actions before allowing the bar to wrap.

### Side navigation
- Both left and right side panels use the publication green surface.
- Left navigation contains clearly labeled destinations with simple line icons.
- Show the current destination using the pale green accent, not a different unrelated hue.
- Group related destinations with spacing and subtle separators.
- The right rail is contextual, not a second primary navigation menu.

### Article feed item
- Show author and publication metadata before the headline.
- Make the headline the dominant element.
- Keep the excerpt short and visually secondary.
- Place thumbnail imagery to the right on desktop when available.
- Keep engagement actions compact and aligned consistently.
- Use a divider below each item rather than a card border around it.

### Search
- Use a pill-shaped field with a search icon and a short placeholder.
- Support clear focus, empty, and populated states.
- Search results should reuse the article feed pattern and add visible filter controls where needed.

### Buttons and actions
- Primary actions use the pale green surface with publication-green text.
- Secondary actions remain neutral or transparent with a clear border or hover state.
- Icon-only actions require accessible labels and a sufficiently large click target.
- Destructive actions must be clearly distinguished by wording and confirmation, not by introducing a new decorative accent palette.

### Writer workspace
- Keep the article title and body editor central and uncluttered.
- Place save state, preview, and submit-for-review actions in a predictable toolbar.
- Show draft status and last-saved information as compact metadata.
- AI category and tag suggestions appear beside or below the relevant fields; they must be optional and editable.

### Editor review workspace
- Present the article, author details, current status, and review history together.
- Make Approve, Request Changes, and Reject distinct actions with clear labels.
- Show editorial feedback in a readable conversation or timeline.
- Never rely on color alone to communicate article status.

### Dashboards and analytics
- Use charts sparingly and keep them subordinate to the data they explain.
- Reuse the same neutral surfaces, dividers, typography, and green action states.
- Avoid turning every metric into a separate decorative card. Group related metrics into clear sections.

## Do's and Don'ts

### Do
- Keep the central reading and writing areas neutral in both themes.
- Use the specified green consistently for both side panels.
- Use pale green for active states, focus, and primary actions.
- Preserve a strong typographic hierarchy between title, excerpt, metadata, and engagement.
- Prefer dividers and whitespace over nested cards.
- Keep reader, writer, and editor screens recognizably part of the same product.
- Make all status changes explicit and accessible.

### Don't
- Do not use green as the background for the entire application.
- Do not introduce gradients, glow effects, glassmorphism, or neon accents.
- Do not put every section inside a rounded card.
- Do not use oversized decorative icons or generic dashboard illustrations.
- Do not make metadata compete with article titles.
- Do not rely on color alone for selected states, editorial status, or validation errors.
- Do not add visual elements that do not help users read, write, review, publish, or understand performance.
