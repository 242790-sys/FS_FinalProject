# 05 · Editorial Workflow & Status Rules

The article lifecycle is a state machine owned by the backend `WorkflowService`. The UI only shows the actions the server would allow; the server re-checks everything (brief §4: "NestJS Guards and Services should enforce these permissions and transitions").

## 1. State diagram

```mermaid
stateDiagram-v2
  [*] --> DRAFT: create (Writer)
  DRAFT --> UNDER_REVIEW: submit (author)
  UNDER_REVIEW --> APPROVED: approve (Editor/Admin)
  UNDER_REVIEW --> CHANGES_REQUESTED: request changes (Editor/Admin)
  UNDER_REVIEW --> REJECTED: reject (Editor/Admin)
  CHANGES_REQUESTED --> DRAFT: author saves an edit
  APPROVED --> PUBLISHED: publish (Editor/Admin)
  UNDER_REVIEW --> PUBLISHED: approve & publish (Editor/Admin, one action)
  PUBLISHED --> [*]
  REJECTED --> [*]
```

## 2. Transition table

| # | From | Action (endpoint) | To | Allowed actor | Preconditions | Side effects (same transaction) |
|---|------|-------------------|----|---------------|---------------|----------------------------------|
| T1 | — | `POST /articles` | DRAFT | Writer | — | log `ARTICLE_CREATED` |
| T2 | DRAFT | `POST /articles/:id/submit` | UNDER_REVIEW | Author only | title; body ≥ 200 words; category set; ≤ 5 tags | version (`SUBMIT`); `submitted_at`; AI suggestion stored; notify all Editors `NEW_SUBMISSION`; log |
| T3 | UNDER_REVIEW | `POST /articles/:id/review` `{decision:"APPROVED"}` | APPROVED | Editor, Admin — **not the author** | — | review row; `approved_at`; notify author `APPROVED`; log |
| T4 | UNDER_REVIEW | `…/review` `{decision:"CHANGES_REQUESTED", feedback}` | CHANGES_REQUESTED | Editor, Admin — not the author | feedback non-empty | review row; notify author; log |
| T5 | UNDER_REVIEW | `…/review` `{decision:"REJECTED", feedback}` | REJECTED | Editor, Admin — not the author | feedback non-empty | review row; notify author; log |
| T6 | CHANGES_REQUESTED | `PATCH /articles/:id` (content edit) | DRAFT | Author only | — | version (`SAVE`); log |
| T7 | APPROVED | `POST /articles/:id/publish` | PUBLISHED | Editor, Admin | slug generated & unique | version (`PUBLISH`); `published_at`, `published_by`; notify author `PUBLISHED`; log |
| T8 | UNDER_REVIEW | `POST /articles/:id/review` `{decision:"APPROVED", publish:true}` | PUBLISHED (via APPROVED) | Editor, Admin — not the author | as T3 + T7 | T3 and T7 effects together; both logged |

T8 is the brief's "approval and publication combined into one editor action" option. Both steps are still recorded, so analytics and history stay correct.

### Optional: review-started notification

`POST /articles/:id/review/start` (Editor opens the review workspace) does **not** change status. It notifies the author `REVIEW_STARTED` once per review round (FR-09.1) and records which editor is reviewing (`metadata.reviewer_id` in the log). Another editor can still review; the UI shows "Being reviewed by *name*".

## 3. Rules that must have tests

These come straight from the brief plus our decisions. Each is an e2e test in `backend/test/workflow.e2e-spec.ts`.

| Rule | Expected response |
|------|-------------------|
| A Writer cannot set status to APPROVED (no endpoint accepts `status` in a body; `PATCH` with `status` is stripped by `whitelist`/rejected by `forbidNonWhitelisted`) | 400 |
| A Writer calling `/review` | 403 |
| A Reader calling `/publish` | 403 |
| An Editor approving an article that is DRAFT / CHANGES_REQUESTED / APPROVED / PUBLISHED / REJECTED | 409 `INVALID_TRANSITION` |
| Publishing an article that is not APPROVED | 409 `INVALID_TRANSITION` |
| An Editor reviewing their own article | 403 `CANNOT_REVIEW_OWN_ARTICLE` |
| A Writer editing another writer's article | 403 (or 404 to avoid leaking existence) |
| A Writer editing an article in UNDER_REVIEW / APPROVED / PUBLISHED / REJECTED | 409 `ARTICLE_LOCKED` |
| Request changes / reject without feedback | 400 |
| Submit with missing fields | 422 with `details: [{field, message}]` |
| Two editors deciding concurrently | first 200, second 409 |
| A failure mid-transaction (e.g. notification insert throws) | nothing persisted; status unchanged |

## 4. Implementation sketch

```ts
// backend/src/modules/workflow/transitions.ts
export const TRANSITIONS = {
  SUBMIT:            { from: ['DRAFT'],             to: 'UNDER_REVIEW',      roles: ['WRITER', 'ADMIN'], authorOnly: true },
  APPROVE:           { from: ['UNDER_REVIEW'],      to: 'APPROVED',          roles: ['EDITOR', 'ADMIN'], notAuthor: true },
  REQUEST_CHANGES:   { from: ['UNDER_REVIEW'],      to: 'CHANGES_REQUESTED', roles: ['EDITOR', 'ADMIN'], notAuthor: true, feedback: true },
  REJECT:            { from: ['UNDER_REVIEW'],      to: 'REJECTED',          roles: ['EDITOR', 'ADMIN'], notAuthor: true, feedback: true },
  REOPEN_ON_EDIT:    { from: ['CHANGES_REQUESTED'], to: 'DRAFT',             roles: ['WRITER', 'ADMIN'], authorOnly: true },
  PUBLISH:           { from: ['APPROVED'],          to: 'PUBLISHED',         roles: ['EDITOR', 'ADMIN'] },
} as const;
```

`WorkflowService.transition(articleId, action, actor, payload)`:
1. Load article (404 if missing or soft-deleted).
2. Look up the rule; check role, author/not-author, `from` status, payload.
3. Open a transaction; `UPDATE articles SET status = :to … WHERE id = :id AND status = :from`; if 0 rows → 409.
4. Run side effects (version, review row, notifications, log) using the same `EntityManager`.
5. Commit; return the updated article DTO.

`RolesGuard` handles the coarse role check at the controller; `WorkflowService` handles ownership and state, because those need the article row.

## 5. Editing rules by status

| Status | Author can edit content | Author can delete | Editor can edit content | Visible to readers |
|--------|------------------------|-------------------|-------------------------|--------------------|
| DRAFT | Yes | Yes (soft) | No | No |
| UNDER_REVIEW | No (locked) | No | No — feedback only **[Decision]** | No |
| CHANGES_REQUESTED | Yes (moves to DRAFT) | No **[Decision]** | No | No |
| APPROVED | No | No | No | No |
| PUBLISHED | No | No | No | **Yes** |
| REJECTED | No | No | No | No |

Admins can soft-delete any article in any status (logged).

## Published articles

**[Decision]** Published articles are immutable in this version. Correcting a published article (a new version going back through review) is a documented future extension, not part of the course scope.

## 6. Writer-facing status language

The UI shows plain-language labels with an icon and text, never colour alone (`DESIGN.md`):

| Status | Label | Helper text shown to the writer |
|--------|-------|---------------------------------|
| DRAFT | Draft | Only you can see this. |
| UNDER_REVIEW | In review | An editor will review it. You can't edit it until they're done. |
| CHANGES_REQUESTED | Changes requested | Read the editor's notes, make changes, then resubmit. |
| APPROVED | Approved | Approved and waiting to be published. |
| PUBLISHED | Published | Live for readers since *date*. |
| REJECTED | Not accepted | Read the editor's notes for the reason. |
