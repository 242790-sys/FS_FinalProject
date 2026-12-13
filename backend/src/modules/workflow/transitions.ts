import { HttpStatus } from '@nestjs/common';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { Role } from '../../common/enums/role.enum';
import {
  AppException,
  ErrorDetail,
} from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { countWords } from '../../common/utils/html';
import { articleNotFound } from '../articles/article-rules';

/**
 * The article state machine (docs/05-editorial-workflow.md §4). This table is the single
 * source of truth for who may move an article from which status to which; WorkflowService
 * is the only code that writes `articles.status`.
 */
export const TRANSITIONS = {
  SUBMIT: {
    from: [ArticleStatus.DRAFT],
    to: ArticleStatus.UNDER_REVIEW,
    roles: [Role.WRITER, Role.ADMIN],
    authorOnly: true,
  },
  APPROVE: {
    from: [ArticleStatus.UNDER_REVIEW],
    to: ArticleStatus.APPROVED,
    roles: [Role.EDITOR, Role.ADMIN],
    notAuthor: true,
  },
  REQUEST_CHANGES: {
    from: [ArticleStatus.UNDER_REVIEW],
    to: ArticleStatus.CHANGES_REQUESTED,
    roles: [Role.EDITOR, Role.ADMIN],
    notAuthor: true,
    feedback: true,
  },
  REJECT: {
    from: [ArticleStatus.UNDER_REVIEW],
    to: ArticleStatus.REJECTED,
    roles: [Role.EDITOR, Role.ADMIN],
    notAuthor: true,
    feedback: true,
  },
  REOPEN_ON_EDIT: {
    from: [ArticleStatus.CHANGES_REQUESTED],
    to: ArticleStatus.DRAFT,
    roles: [Role.WRITER, Role.ADMIN],
    authorOnly: true,
  },
  PUBLISH: {
    from: [ArticleStatus.APPROVED],
    to: ArticleStatus.PUBLISHED,
    roles: [Role.EDITOR, Role.ADMIN],
  },
} as const satisfies Record<string, TransitionRule>;

export interface TransitionRule {
  from: readonly ArticleStatus[];
  to: ArticleStatus;
  roles: readonly Role[];
  authorOnly?: boolean;
  notAuthor?: boolean;
  feedback?: boolean;
}

export type WorkflowAction = keyof typeof TRANSITIONS;

export const ALL_WORKFLOW_ACTIONS = Object.keys(
  TRANSITIONS,
) as WorkflowAction[];

export function ruleFor(action: WorkflowAction): TransitionRule {
  return TRANSITIONS[action];
}

// ------------------------------------------------------------------ errors

const STATUS_SENTENCE: Record<ArticleStatus, string> = {
  [ArticleStatus.DRAFT]: 'This article is a draft.',
  [ArticleStatus.UNDER_REVIEW]: 'This article is already in review.',
  [ArticleStatus.CHANGES_REQUESTED]:
    "This article is waiting for the writer's changes.",
  [ArticleStatus.APPROVED]: 'This article is already approved.',
  [ArticleStatus.PUBLISHED]: 'This article is already published.',
  [ArticleStatus.REJECTED]: 'This article was not accepted.',
};

const REVIEW_VERB: Partial<Record<WorkflowAction, string>> = {
  APPROVE: 'approving',
  REQUEST_CHANGES: 'requesting changes',
  REJECT: 'rejecting',
};

/** Human message naming the current status and what would make the action possible. */
export function invalidTransitionMessage(
  action: WorkflowAction,
  current: ArticleStatus,
): string {
  const lead = STATUS_SENTENCE[current];
  switch (action) {
    case 'APPROVE':
    case 'REQUEST_CHANGES':
    case 'REJECT':
      if (current === ArticleStatus.DRAFT) {
        return `${lead} Submit it for review before ${REVIEW_VERB[action]}.`;
      }
      return `${lead} Only articles in review can be reviewed.`;
    case 'PUBLISH':
      return `${lead} Only approved articles can be published.`;
    case 'SUBMIT':
      if (current === ArticleStatus.CHANGES_REQUESTED) {
        return `${lead} Edit it to address the editor's notes, then submit it again.`;
      }
      return `${lead} Only drafts can be submitted for review.`;
    case 'REOPEN_ON_EDIT':
      return `${lead} Only articles with changes requested can be reopened.`;
  }
}

export function invalidTransition(
  action: WorkflowAction,
  current: ArticleStatus,
): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'INVALID_TRANSITION',
    invalidTransitionMessage(action, current),
  );
}

export function cannotReviewOwnArticle(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    'CANNOT_REVIEW_OWN_ARTICLE',
    'You wrote this article, so another editor needs to review it.',
  );
}

export function feedbackRequired(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    'FEEDBACK_REQUIRED',
    'Add feedback so the writer knows what to change or why it was not accepted.',
    [{ field: 'feedback', message: 'Feedback is required for this decision.' }],
  );
}

// ------------------------------------------------------------------- checks

export interface TransitionSubject {
  authorId: string;
  status: ArticleStatus;
}

export interface TransitionPayload {
  feedback?: string | null;
}

/**
 * Pure rule check, in the order of docs/05 §4: role, author / not-author, from-status,
 * payload. Throws the AppException the API returns; returns the rule on success.
 *
 * Non-authors without staff rights get 404 (never leak that someone else's article exists);
 * an admin acting on an author-only transition gets 403 NOT_ARTICLE_AUTHOR.
 */
export function assertTransitionAllowed(
  action: WorkflowAction,
  actor: AuthUser,
  article: TransitionSubject,
  payload: TransitionPayload = {},
): TransitionRule {
  const rule = ruleFor(action);
  const isAuthor = article.authorId === actor.id;

  if (!rule.roles.includes(actor.role)) {
    if (!isAuthor && actor.role === Role.WRITER) throw articleNotFound();
    throw new AppException(
      HttpStatus.FORBIDDEN,
      'FORBIDDEN',
      'You do not have permission to do that.',
    );
  }
  if (rule.authorOnly && !isAuthor) {
    if (actor.role === Role.ADMIN) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'NOT_ARTICLE_AUTHOR',
        'Only the author can do that.',
      );
    }
    throw articleNotFound();
  }
  if (rule.notAuthor && isAuthor) throw cannotReviewOwnArticle();
  if (!rule.from.includes(article.status)) {
    throw invalidTransition(action, article.status);
  }
  if (rule.feedback && !(payload.feedback ?? '').trim()) {
    throw feedbackRequired();
  }
  return rule;
}

// --------------------------------------------------------- submit checks

export const MIN_SUBMIT_WORDS = 200;
export const MAX_TAGS = 5;

export interface SubmitCandidate {
  title: string;
  bodyText: string;
  categoryId: string | null;
  tagCount: number;
}

/** T2 preconditions; returns one detail per problem (empty = ready to submit). */
export function submitProblems(article: SubmitCandidate): ErrorDetail[] {
  const problems: ErrorDetail[] = [];
  if (!article.title?.trim()) {
    problems.push({ field: 'title', message: 'Add a title.' });
  }
  const words = countWords(article.bodyText);
  if (words < MIN_SUBMIT_WORDS) {
    problems.push({
      field: 'bodyHtml',
      message: `Body needs at least ${MIN_SUBMIT_WORDS} words — currently ${words}.`,
    });
  }
  if (!article.categoryId) {
    problems.push({ field: 'categoryId', message: 'Add a category.' });
  }
  if (article.tagCount > MAX_TAGS) {
    problems.push({
      field: 'tags',
      message: `Use at most ${MAX_TAGS} tags — currently ${article.tagCount}.`,
    });
  }
  return problems;
}

export function articleIncomplete(details: ErrorDetail[]): AppException {
  return new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'ARTICLE_INCOMPLETE',
    'This article is not ready for review yet. Fix the items listed and submit again.',
    details,
  );
}
