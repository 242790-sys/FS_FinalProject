---
title: "Sonder — User Tutorial"
subtitle: "How to use Sonder as a Reader, Writer, Editor and Admin"
---

# About this tutorial

Sonder is a content publishing website. Writers draft stories, editors review and publish them, readers read, like and comment on them, and admins look after people, categories and the health of the whole site. An AI helper suggests a category and tags for each story, but **people always make the final decision**.

This tutorial walks you through every screen, one role at a time:

| Chapter | Who it is for |
|---|---|
| Getting started | Everybody: running the site, accounts, the page layout |
| Reading on Sonder | Readers and visitors (no account needed to read) |
| Writing on Sonder | Writers (and admins, who can also write) |
| Editing on Sonder | Editors (and admins) |
| Running Sonder as an admin | Admins only |
| The workflow at a glance | Everybody: who can do what, and when |
| Troubleshooting and FAQ | Everybody |

All button and label names in this guide are written exactly as they appear on screen, in **bold**. Web addresses (routes) are written like `/me/stories` — you can type them after `http://localhost:5173` if you want to jump straight to a page.

> **Tip:** Each role builds on the one before. A Writer can do everything a Reader can; an Admin can do everything a Writer and an Editor can, plus the admin screens.

# Getting started

## Starting the site on your computer

Sonder needs a PostgreSQL database plus three programs that run side by side, each in its own terminal window. The full details are in the project `README.md`; here is the short version.

1. **Database.** Make sure PostgreSQL is running and the `sonder` database has been created (the README's `scripts/setup-local-db.ps1` does this once). The backend settings live in `backend/.env`, copied from `backend/.env.example`.
2. **Backend (port 3000).** In the `backend` folder run:

    ```powershell
    npm install
    npm run migration:run
    npm run seed          # demo users, stories, comments and views
    npm run start:dev
    ```

3. **AI service (port 8000).** In the `ai-service` folder, after creating the virtual environment and training the model as the README describes, run:

    ```powershell
    .venv\Scripts\python -m uvicorn app.main:app --port 8000
    ```

4. **Frontend (port 5173).** In the `frontend` folder run:

    ```powershell
    npm install
    npm run dev
    ```

5. Open **http://localhost:5173** in your browser.

> **Note:** If the AI service is not running, the rest of Sonder still works. The only difference is that the AI suggestion panel tells you suggestions are unavailable and you pick the category yourself.

## Demo accounts

The seed step creates ready-made accounts for every role:

| Role | Email |
|---|---|
| Writer | `writer1@sonder.test` |
| Editor | `editor1@sonder.test` |
| Admin | `admin@sonder.test` |
| Reader | `reader1@sonder.test` |

All demo accounts share one password: the value of `SEED_PASSWORD` in `backend/.env`. Ask whoever set up the project for it — it is deliberately not printed in this guide.

> **Tip:** Use a normal browser window for one role and a private/incognito window for another (for example, writer and editor). You can then watch a story move through the workflow from both sides at once.

## Creating an account

![The Create account page](../report/screenshots/05-register.jpg)

1. Click **Create account** (on the home page) or go to `/register`.
2. Fill in **Name**, **Email** and **Password**.
   - The password must be long enough and contain at least one letter and one digit. If it is not, the form tells you exactly what is missing.
3. Under **I want to**, pick one of two cards:
   - **Read** — "Read stories, like them and join the conversation."
   - **Write** — "Write stories and submit them for editorial review."
4. Click **Create account**. You will see "Account created. Welcome to Sonder." and you are logged in straight away.

> **Note:** You cannot sign yourself up as an Editor or Admin. Only an admin can give someone those roles (see *Managing users and roles*).

If the email is already in use you will see "An account with this email already exists. Log in instead." Use the **Log in** link under the form.

## Logging in and out

![The Log in page](../report/screenshots/04-login.jpg)

**To log in:**

1. Go to `/login` (or click a **Log in** link anywhere on the site).
2. Enter your **Email** and **Password**.
3. Click **Log in**.

If you were sent to the login page from a protected page, Sonder takes you back to that page after you log in.

Possible messages:

- "Email or password is incorrect." — check for typos.
- "This account has been deactivated. Contact an admin to restore access."
- "Your session expired. Log in again to keep going." — you were logged out because your session ran out; simply log in again.

**To log out:**

1. Click your round **avatar** (your initials or picture) at the top right.
2. Choose **Log out**. You are taken back to the home page.

## Finding your way around the screen

Every page (except Log in and Create account) uses the same three-column layout.

![Sonder home page in dark theme, showing the top bar, left rail and right rail](../report/screenshots/01-home-dark.jpg)

**Top bar (across the top)**

- The **Menu** button (left) collapses or expands the left rail. On a phone it opens the menu as a drawer.
- The Sonder **logo** takes you home.
- The **Search** box searches published stories.
- **Write** (writers and admins only) starts a new story.
- The **notifications bell** shows your latest notifications, with a badge for unread ones.
- The button to **Show side panel / Hide side panel** toggles the right rail.
- Your **avatar** opens the account menu.

**Left rail (down the left side)** — the main navigation. What you see depends on your role:

| Group | Items | Who sees it |
|---|---|---|
| (top) | **Home**, **Search**, **Library**, **Profile** | Everyone who is logged in |
| **Writing** | **My stories**, **Stats** | Writers and admins |
| **Editorial** | **Review queue**, **Publish queue**, **Moderation**, **Editorial stats** | Editors and admins |
| **Admin** | **Dashboard**, **Users**, **Categories & tags**, **Activity log**, **AI metrics**, **Settings** | Admins only |

**Right rail (down the right side)** — context for the current page: the "About Sonder" box, popular tags, related information, and on many pages a short help box (for example "What the statuses mean" or "How reviewing works"). Hide it with **Hide side panel** if you want more room.

## The account menu, light and dark theme

Click your avatar to open the account menu. It shows your name and email and three options:

- **Profile** — opens **Profile settings** (`/settings/profile`).
- **Switch to dark theme** / **Switch to light theme** — flips the colour theme. Sonder remembers your choice.
- **Log out**.

You can also use the keyboard: press the down arrow on the avatar to open the menu, the arrow keys to move, and Escape to close it.

## Profile settings

On **Profile settings** you can:

1. Change your **Name** and **Bio** under **Profile** and click **Save changes** ("Your name and bio appear on your stories and comments.").
2. Change your password under **Change password**: enter **Current password**, **New password** and **Confirm new password**, then click **Change password**. You stay logged in on this device.

The page also shows your **Email**, **Role** and **Member since** date. Only an admin can change your role.

## The search shortcut

Press the **/** (slash) key on any page to jump straight into the search box. Type your words and press Enter to open the Search page.

## Notifications

Sonder tells you when something happens to your work — for example, when an editor starts reviewing your story, requests changes, approves, rejects or publishes it, or when someone comments.

1. Click the **notifications bell** in the top bar. A small panel lists your latest notifications. Unread ones are highlighted and the bell shows a count.
2. Click a notification to go to the story or page it is about.
3. Click **See all notifications** to open the full **Notifications** page (`/notifications`).
4. On that page, use the filter tabs (all / **Unread**) and click **Mark all as read** to clear the badge.

When there is nothing new you will see "You're all caught up."

# Reading on Sonder

You do not need an account to read. Visitors can browse, search and read every published story. To **like** a story or **comment**, you need to log in (any role can do this).

## Browsing the home feed

1. Open the home page (`/`, or **Home** in the left rail).
2. Use the **Feeds** tabs at the top of the list:
   - **Latest** — newest published stories first.
   - **Popular** — the most-read stories (`/?feed=popular`).
3. Each item in the feed shows the author, title, excerpt, cover image, category, reading time and counts. Click the title to read the story.
4. Scroll to the bottom and use the page numbers to see older stories.

If you are logged out, the right rail shows a **Start writing** box with **Get started** / **Create account**. Writers see **Write a story** instead ("Have an idea? Start a draft — only you can see it until you submit it.").

## Category and tag pages

- Click a **category** name on any story to open `/category/<name>`. It lists every published story in that category, with **Latest** / **Popular** sorting and **Related tags** in the right rail.
- Click a **tag** to open `/tag/<name>` — the same layout, for stories with that tag.
- Click an **author's name** to open their author page (`/author/<id>`), with their bio, **Published stories**, and a **Search their stories** link.

## Reading a story

![A published story](../report/screenshots/03-article.jpg)

The story page shows:

- The title, author and cover image.
- The full story text.
- The **tags** — click one to see more stories with that tag.
- An **Article info** box with **Category**, **Published** date, **Reading time**, **Views**, **Likes** and **Comments**.
- **About the author**.
- **Related stories** — similar published stories, picked by the AI service from the story's category and tags (if the AI service is off, Sonder falls back to stories sharing a tag or category).

> **Note:** Each time someone reads a story its view count goes up. An author's own visits are not counted.

## Liking a story

1. Log in.
2. On a story page, click **Like**. The count goes up and the button changes to **Liked**.
3. Click it again to remove your like.

If you are logged out, the button says "Log in to like this story".

## Commenting

1. Log in and scroll to the comments at the bottom of a story.
2. Type in **Add a comment** ("What did you think?") and click **Post comment**.
3. To answer someone, click **Reply** under their comment, type, and click **Post reply**.

You can delete your own comments. A comment removed by an editor shows "Removed by a moderator"; a deleted one shows "Comment deleted". Logged-out visitors see "Log in to join the conversation".

## Searching

![The Search page with results](../report/screenshots/02-search.jpg)

1. Press **/** or click the **Search** box ("Search Sonder") in the top bar, or open **Search** in the left rail.
2. Type a word or phrase and press Enter. Sonder searches titles, excerpts and story text, and highlights the best matches first.
3. Click **Filters** to narrow the results. You can combine:
   - **Category** — one category, or **All categories**.
   - **Tags** — one or more tags. Tick **Match all tags** to only show stories that have every selected tag (off = stories with any selected tag).
   - **Author** — start typing a name and pick from **Matching authors**.
   - **From** and **To** — a publish-date range. If From is after To you will be asked to "Check the dates".
   - **Sort by** — **Relevance** (only when you typed words), **Newest**, **Oldest** or **Popular**.
4. Active filters appear as chips under **Active filters**. Click the × on a chip to remove one, or **Clear all filters** to start again.
5. **Clear search** empties the search words.

> **Tip:** The search address (URL) contains your words and filters, so you can bookmark or share a search.

# Writing on Sonder

This chapter is for **Writers**. Admins can do all of this too. Log in as `writer1@sonder.test` to follow along.

## My stories

Click **My stories** in the left rail (`/me/stories`). This is your home base: "Drafts, submissions and published stories."

The **Story status** tabs split your stories into five groups:

| Tab | Statuses shown | What it means |
|---|---|---|
| **Drafts** | Draft | Only you can see these. Keep writing. |
| **In review** | Under review, Approved | An editor has it, or it is approved and waiting to be published. |
| **Changes requested** | Changes requested | The editor wants changes. Read their feedback and resubmit. |
| **Published** | Published | Live for readers. This tab also shows **Views**. |
| **Not accepted** | Rejected | The editor did not accept it. It cannot be resubmitted. |

The table shows **Title**, **Status** (a labelled badge) and **Last updated**, plus actions:

- **Edit** — open the story in the editor (drafts and stories needing changes).
- **View** — opens the live article for published stories, or a read-only view otherwise.
- **View feedback** — for **Changes requested** and **Not accepted** stories, jumps to the editor's notes.
- **Delete** — drafts only. You are asked "Delete draft?" and then the draft is removed ("Draft deleted").

The right rail explains **What the statuses mean**.

## Writing a new story

1. Click **Write** in the top bar (or `/write`). The editor opens with "New draft".
2. Type a **Title** at the top. A title is needed before Sonder can save anything ("Add a title to save").
3. Type an **Excerpt** — "A sentence or two that appears in feeds". If you leave it empty Sonder uses the first ~200 characters of your story.
4. Write the **Story** in the big text area. Use the **Formatting** toolbar above it:

   | Button | What it does |
   |---|---|
   | **Bold**, **Italic** | Emphasis |
   | **Heading**, **Subheading** | Section titles |
   | **Bulleted list**, **Numbered list** | Lists |
   | **Quote** | A block quote |
   | **Code block** | Monospaced code |
   | **Divider** | A horizontal line |
   | **Undo**, **Redo** | Step back/forward |

   Normal keyboard shortcuts such as Ctrl+B and Ctrl+I also work.

5. In the **Details** panel, choose a **Category** from **Choose a category**. It says "Required before you submit for review."
6. Add **Tags**: type a tag and press Enter. Existing tags are suggested as you type. You can have at most **5** tags. Remove one with its ×.
7. Add a **Cover image**: click **Choose cover image** and pick a JPG, PNG or WebP file up to 5 MB. A preview appears. **Remove selected image** takes it away again. The cover uploads when the draft saves.

> **Note:** Messages you may see for covers: "That file type isn't supported. Use a JPG, PNG or WebP image." or "That image is larger than 5 MB. Choose a smaller one."

## Saving and autosave

You never need to worry about losing work:

- Sonder **autosaves** about **3 seconds** after you stop typing.
- The status next to the buttons shows **Saving…**, **Unsaved changes**, or **Saved · just now** (or "Saved · 2 min ago").
- You can also click **Save draft** at any time.
- After the first save, the address changes from `/write` to `/write/<id>`, so you can bookmark it.
- If you try to leave with unsaved changes you are warned: "You have changes that haven't been saved yet. If you leave now, they'll be lost."

If a save fails you see "Couldn't save your changes. They're still here — try again." Your text stays in the editor.

## AI suggestions for category and tags

The **AI suggestion panel** sits beside the editor. It helps you pick a category and tags — but nothing is applied unless you click it.

1. Click **Suggest category & tags**. ("Your draft is saved first." — the button briefly says **Saving draft…**.)
2. After a moment the panel shows:
   - **Suggested category:** the best match and its **confidence** as a percentage, e.g. "Suggested category: **Technology** (87%)". Click **Use** to set it as your category. Once applied it shows **In use**.
   - **Other options:** other likely categories you can click instead.
   - **Suggested tags:** chips for likely tags. Click the **+** on a chip to add it. Added chips show a tick.
   - **Similar published stories:** links (opening in a new tab) to related stories already on Sonder, so you can check you are not repeating something.
3. If the AI is not sure, it does not pretend to be: you see "No confident suggestion. Closest: …" with the closest guesses as buttons, or "No category suggestion for this story." Pick a category yourself.
4. If a suggested label does not match a Sonder category yet, you see "This label doesn't match a Sonder category yet, so it can't be used. Choose a category yourself."
5. If you already have 5 tags, you are told to remove one before adding a suggested tag.

> **Note:** "Suggestions are optional. Editors decide what gets published." The AI never approves, rejects or publishes anything. If the AI service is down you see "Suggestions are unavailable right now. You can still choose a category yourself."

> **Tip:** Write most of your story before asking for suggestions. The more text there is, the better the guess.

## Submitting for review

When the story is ready:

1. Click **Submit for review** ("Your changes are saved first.").
2. A dialog asks **Submit for review?** and explains an editor will review the story and that it will be locked while in review. Click **Submit for review** to confirm.
3. The status changes to **Under review** and the story moves to the **In review** tab.

Before it is accepted, Sonder checks the story. If something is missing, the editor shows the problems next to the fields and moves you to the first one:

| Message | What to do |
|---|---|
| "Add a title." | Type a title. |
| "Body needs at least 200 words — currently N." | Write more; a story must have **at least 200 words**. |
| "Add a category." | Choose a category (or use the AI suggestion). |
| "Use at most 5 tags — currently N." | Remove some tags. |

> **Note:** While a story is **Under review** or **Approved** you cannot edit it. The editor shows it read-only. This makes sure the editor reviews exactly what you sent.

## What happens in each status

- **Draft** — only you see it. Edit freely, delete it, or submit it.
- **Under review** — an editor is looking at it. You get a notification when an editor opens it. You can still chat with editors in **Notes with the editor**.
- **Changes requested** — the editor wants changes. You get a notification. Open the story: the **Editor's feedback** box at the top shows their note. Edit the story and submit again.
- **Approved** — the editor accepted it. It now waits in the publish queue; you cannot edit it.
- **Published** — live for everyone. It appears in feeds, search and category pages, and you start collecting views, likes and comments. Published stories can't be edited or unpublished.
- **Rejected (Not accepted)** — the editor did not accept it and gave a reason. It cannot be resubmitted. You can read the reason with **View feedback**.

## Editing after changes are requested

1. Open **My stories → Changes requested**, or click the notification.
2. Click **Edit** (or **View feedback**). The **Editor's feedback** box shows the latest note. Older decisions are under **Review history (N)**.
3. A banner says "You're editing after the editor's notes. Submit for review again when you're ready."
4. Make the changes. If you try to resubmit without changing anything, you are told: "Make your changes first, then submit it again."
5. Click **Submit for review** again. The story goes back to the editor.

**Notes with the editor** — under the story there is a private thread: "Ask a question or reply to the editor's notes. Only you and editors can see them." Type and post to talk with the editor without leaving the page.

## Version history

Every save keeps a **version** of your story. Nothing is ever lost.

1. In the editor, click **Version history** (if the story has never been saved: "Save the draft first to start its version history."). Or go to `/write/<id>/versions`.
2. The **Versions** list on the left shows every version with its number and time. The newest is marked **Current**.
3. Click a version to see it as it was: title, excerpt, category, tags and text.
4. Click **Compare with current** to see a side-by-side difference. Added words are highlighted/underlined and removed words are struck through. The **Category and tags** section shows what changed ("Same in both versions." if nothing).
5. To bring an old version back, click **Restore this version**, then confirm **Restore vN?**. "Your current text will be kept as a version too." — restoring copies the old version in as a *new* version; nothing is deleted.
6. Use **Back to the editor** to return.

> **Note:** You can only restore while you can edit the story (Draft or Changes requested). Otherwise you see "This story can't be changed right now (it may have been submitted for review), so nothing was restored."

## Your stats dashboard

Click **Stats** in the left rail (`/me/stats`): "How your stories are doing with readers."

1. Choose a range at the top: **7 days**, **30 days** or **90 days** (30 days is the default).
2. The totals row shows **Views**, **Likes**, **Comments** and **Published** for that range, compared with the previous period.
3. **Views over time** is a line chart of daily views. Use **Show as table** to see the numbers instead.
4. **Your stories** lists each story with its status and counts (**Views**, **Likes**, **Comments**), plus **All-time views**.

Until you have published something you see "You haven't published a story yet. Stats appear here once one is live." with **Go to My stories**.

## Notifications for writers

As a writer you are notified when:

- an editor starts reviewing your story,
- an editor requests changes, approves or rejects it,
- your story is published,
- someone comments on your published story, or an editor adds a note.

Click the bell, then the notification, to go straight to the story.

# Editing on Sonder

This chapter is for **Editors** (admins can do all of it too). Log in as `editor1@sonder.test`. Your left rail has an **Editorial** group: **Review queue**, **Publish queue**, **Moderation** and **Editorial stats**.

## The review queue

Click **Review queue** (`/editor/queue`). The heading shows how many stories are waiting, e.g. **Review queue (4)**: "Stories waiting for a decision, oldest first."

The table shows **Title**, **Author**, **Category**, **Submitted** and **Waiting** (how long the story has been waiting). Click **Refresh** to reload it. When it is empty you see "Nothing waiting for review."

The right rail summarises **How reviewing works**:

- Open a story to review it. The writer is told an editor has started.
- Approve, approve and publish, request changes, or reject.
- Requesting changes or rejecting needs a note for the writer.
- Your own stories aren't listed. Another editor reviews them.

## Starting a review — the review workspace

1. Click a story title in the queue. The **review workspace** opens (`/editor/review/<id>`).
2. Opening it records that you have started the review and sends the writer a notification.
3. The page shows the full story as the reader will see it: title, cover, tags and body.
4. The side panel shows **Status**, **Submitted**, **Version reviewed**, the **Author**, and the **Review history** ("No decisions yet. This is the first review." the first time).
5. **View version history** opens the story's versions so you can compare what changed since the last review — very useful on resubmissions.
6. **Notes with the author** is a private thread: "Only the author and editors can see these notes."

At the bottom is the **Review decision** area with four buttons.

## Approving

- **Approve** → confirm **Approve article?** → **Approve article**. You see "Approved. It's in the publish queue." The story becomes **Approved** and waits in the publish queue.
- **Approve & publish** → confirm **Approve and publish?** → **Approve & publish**. The story is approved and goes live in one step. A **View the live article** link appears.

## Requesting changes

1. Click **Request changes**.
2. A dialog **Request changes?** opens with a **Feedback for the writer** box. "The writer gets your notes and can edit [the story], then resubmit it."
3. Write clear, specific feedback. **Feedback is required** — if you leave it empty you see "Write feedback for the writer before you continue."
4. Click **Request changes**. You see "Changes requested". The story goes to **Changes requested**, the writer is notified and can edit it.

## Rejecting

1. Click **Reject**.
2. The **Reject article?** dialog warns: "This can't be undone." The story will be marked **Not accepted** and can't be resubmitted.
3. Write the reason in **Feedback for the writer** (required).
4. Click **Reject article**. You see "Article rejected".

> **Note:** You cannot review a story you wrote: "You wrote this story, so another editor needs to review it." If two editors decide at the same time, the second one sees "Another editor has already made a decision on this story, so yours wasn't saved." and the page refreshes to the current status.

## The publish queue

Click **Publish queue** (`/editor/publish`): "Approved stories waiting to go live."

1. The table lists **Title**, **Author**, **Category** and **Last updated**.
2. Click a title to read the approved version first.
3. Click **Publish** next to a story.
4. Confirm **Publish article?** — "[title] goes live for readers straight away." — by clicking **Publish now**.
5. A message with a **View article** link appears. The writer is notified.

> **Note:** "Published stories can't be edited or unpublished." Check carefully before publishing.

If someone else published the story first, you see "This story isn't waiting to be published any more. Someone may have published it already. The list has been refreshed."

## Comment moderation

Click **Moderation** (`/editor/moderation`): "Recent comments on published stories, newest first."

1. Use the **Filter comments** tabs to show all, **Visible**, **Hidden** or **Deleted** comments.
2. Each comment shows the author, the story it is on, its state and the text.
3. Choose an action:
   - **Hide** — replaces the comment for readers with "Removed by a moderator". You see "Comment hidden". It can be brought back.
   - **Restore** — makes a hidden comment visible again ("Comment restored").
   - **Delete** — confirm **Delete comment?** → **Delete comment**. This removes it for good and shows "Comment deleted".
4. You can also **Reply** to a comment from here.

Every hide and restore is recorded in the activity log. Editors can also hide or restore comments directly under a story.

## Editorial stats

Click **Editorial stats** (`/editor/stats`): "What's waiting, how long reviews take, and recent decisions."

1. Choose a range: **7 days**, **30 days** or **90 days**.
2. The **Editorial desk** figures show **Pending reviews** (with **Open review queue**), **Awaiting publish** (with **Open publish queue**), **Average time in review** and **Your decisions**.
3. **Decisions per week** is a stacked bar chart of **Approved**, **Changes requested** and **Not accepted** decisions by every editor. **Show as table** gives the numbers.
4. **Recent activity** lists the latest decisions on the desk.

# Running Sonder as an admin

Admins can do everything Writers and Editors can, plus the **Admin** group in the left rail. Log in as `admin@sonder.test`.

## The admin dashboard

Click **Dashboard** (`/admin`): "People, content and engagement across Sonder."

1. Pick a range: **7 days**, **30 days** or **90 days**.
2. **All-time totals** at the top: **Users**, **Published stories**, **Views** and **Comments**.
3. Three sections of charts follow:
   - **People** — **Registrations per week** and **Users by role**, with a **Manage users** link.
   - **Content** — **Published per week**, **Stories by status** and **Top categories**.
   - **Engagement** — **Views per week** and **Comments per week**.
4. Every chart has **Show as table** so you can read exact numbers (and screen readers can too).

## Managing users and roles

Click **Users** (`/admin/users`): "Change roles and deactivate accounts. Every change is recorded in the activity log."

**Finding a user**

1. Type in **Search** ("Name or email").
2. Narrow with **Role** (**All roles** or one role) and **Status** (**All statuses**, **Active**, **Deactivated**).
3. **Clear filters** resets them.

The table shows **Name**, **Role**, **Status**, **Joined** and **Last login**.

**Changing someone's role**

1. Use the **Role** dropdown in that user's row and pick Reader, Writer, Editor or Admin.
2. Confirm **Change role?** → **Change role**.

**Deactivating or reactivating an account**

1. Click **Deactivate** in the row and confirm **Deactivate account?** → **Deactivate account**. The person can no longer log in ("This account has been deactivated. Contact an admin to restore access.").
2. To undo it, click **Reactivate** → **Reactivate account**.

> **Note:** Changing a role or deactivating an account signs that person out. You can't change your own role or status — ask another admin.

## Categories and tags

Click **Categories & tags** (`/admin/taxonomy`): "Manage the categories writers choose from and clean up tags."

**Categories**

1. The **Categories** table shows **Name**, **AI label**, **Articles** (how many use it) and actions.
2. To add one, fill in the form: **Name**, **Description** ("Optional. Shown on the category page.") and **AI label** ("Optional. The model label this category maps to, e.g. "tech"."). Click **Add category**.
3. To change one, click **Edit**, change the fields, click **Save** (or **Cancel**).
4. To remove one, click **Delete** → **Delete category**. A category can only be deleted when no articles use it; otherwise you see "This category still has articles, so it can't be deleted. Move those articles to another category first."

> **Tip:** The **AI label** links the AI's guess to a Sonder category. If the model says "tech" and your category "Technology" has AI label `tech`, writers can click **Use** on that suggestion. A category without an AI label can never be suggested.

**Tags**

1. The **Tags** table shows each **Tag** and how many stories it is **Used in**. With no search it shows the most used tags; with a search, up to 20 matches.
2. Use the **Find tags** search to look one up.
3. **Rename** fixes a spelling (press Escape to cancel).
4. **Delete** → **Delete tag** removes the tag from every article. Saved versions keep the name.

## AI metrics

Click **AI metrics** (`/admin/ai`): "How the category and tag suggestions are doing with writers."

- **Model** — the **Model version** in use and **Suggestions made**.
- **Live acceptance** — **Category acceptance** (how often writers used the suggested category), **Tag acceptance** (suggested tags added out of all suggested) and **Agreement with final category** (submitted stories whose final category matches the suggestion).
- **By label** — a bar chart and table per label showing **Suggested**, **Used by writer** and **Agreed** with the final category.

Before anyone asks for suggestions you see "No suggestions yet. Numbers appear once writers ask for suggestions." The right rail reminds you: **The AI never decides** — writers choose whether to use a suggestion, and editors decide what gets published.

## The activity log

Click **Activity log** (`/admin/activity`): "A read-only record of who did what, and when."

1. The table shows **Time**, **Who**, **Did what** and **Target**. Automatic actions show **System** as the actor.
2. Click **Details** on a row to expand it: **When**, **Actor email**, **IP (hashed)**, **Details** (for example a status moving from Draft to In review) and **More**.
3. Filter the log with:
   - the **actor** filter — type a name and choose from **Matching people**,
   - **Choose actions** — pick one or more action types,
   - **Entity** — what kind of thing was changed (or **Everything**),
   - **From** / **To** dates.
4. **Clear filters** resets them. Filters are kept in the address, so you can share a filtered view.

Entries are added automatically and can't be edited or deleted.

## Settings and Library

**Settings** (`/admin/settings`) and **Library** (`/library`) appear in the left rail but are placeholders — they show "Coming in a later milestone." with a **Go to Home** button.

# The workflow at a glance

Every story follows the same path. The status can only change through the buttons described in this guide, and the server checks every move.

![Story status workflow](../report/diagrams/10-workflow-state.png)

1. A **Writer** creates a **Draft** and clicks **Submit for review** → **Under review**.
2. An **Editor** decides:
   - **Approve** → **Approved** → later **Publish** → **Published**;
   - **Approve & publish** → **Published** straight away;
   - **Request changes** → **Changes requested** → writer edits and resubmits → **Under review** again;
   - **Reject** → **Rejected** (Not accepted). This is final.

## Who can do what in each status

| Status | Writer (author) | Editor | Admin | Readers |
|---|---|---|---|---|
| **Draft** | Edit, autosave, AI suggestions, delete, submit | Cannot see it | Can act as writer on own drafts | Cannot see it |
| **Under review** | Read-only; notes with the editor | Approve, Approve & publish, Request changes, Reject (not own story) | Same as editor | Cannot see it |
| **Changes requested** | Read feedback, edit, restore versions, resubmit | Can read history and notes | Same as editor | Cannot see it |
| **Approved** | Read-only | Publish from the publish queue | Same as editor | Cannot see it |
| **Published** | View stats; cannot edit | Moderate comments | Moderate, see analytics | Read, like, comment |
| **Rejected** | Read the reason; cannot resubmit | Can read history | Same as editor | Cannot see it |

Every change of status is saved as a review record, notifies the people involved, and is written to the activity log.

# Troubleshooting and FAQ

**The AI panel says "Suggestions are unavailable right now."**
The AI service (port 8000) is not running or not reachable. Start it as described in *Getting started*, or simply choose a category yourself — everything else works.

**"Your draft couldn't be saved, so there's nothing to suggest from yet."**
Suggestions run on the saved story. Add a title and let the draft save, then try again.

**I was sent to the login page with "Your session expired."**
Your login session ran out. Log in again and Sonder takes you back to the page you were on.

**I see "You don't have access to this page".**
Your role doesn't include that screen (for example a writer opening `/editor/queue`, or anyone but an admin opening `/admin`). "Ask an admin if you think it should." An admin can change your role on the **Users** page.

**I can't edit my story / the editor is read-only.**
The story is **Under review**, **Approved**, **Published** or **Rejected**. You can only edit **Draft** and **Changes requested** stories. If you were editing when it got locked, you see "This story can't be edited any more, so your changes weren't saved."

**Submit for review shows "Body needs at least 200 words".**
Stories must have at least 200 words, a title and a category, and at most 5 tags.

**"Make your changes first, then submit it again."**
After changes are requested you must actually change the story before resubmitting.

**I'm an editor but my own story isn't in the review queue.**
That's on purpose: editors can't review their own stories. Another editor (or an admin) must review it.

**I can't change my own role as an admin.**
By design. Ask another admin.

**I can't delete a category.**
Move its articles to another category first; only unused categories can be deleted.

**Where did a hidden comment go?**
Readers see "Removed by a moderator". Editors can find it under **Moderation → Hidden** and click **Restore**.

**A page says "Coming in a later milestone."**
That screen (**Library** or admin **Settings**) has not been built yet.

**Nothing loads and I see "Check your connection and try again."**
Make sure the backend is running on port 3000 and the frontend on 5173, then click **Try again**.
