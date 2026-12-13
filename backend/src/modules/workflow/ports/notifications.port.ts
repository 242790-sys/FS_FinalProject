import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Role } from '../../../common/enums/role.enum';

/** Notification types the workflow emits (docs/03 notifications.type, FR-09). */
export type WorkflowNotificationType =
  | 'NEW_SUBMISSION'
  | 'REVIEW_STARTED'
  | 'CHANGES_REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PUBLISHED';

/** Every notification type (workflow + comments, M5). Stored as varchar(40). */
export type NotificationType =
  WorkflowNotificationType | 'NEW_COMMENT' | 'COMMENT_REPLY';

export interface NotifyInput {
  /** Explicit recipients (e.g. the author). */
  recipientIds?: string[];
  /** Every active user with this role (e.g. all editors for NEW_SUBMISSION). */
  role?: Role;
  /** Never notify these users (e.g. the actor, when they also hold `role`). */
  excludeIds?: string[];
  /** The user who caused the notification; never notified about their own action. */
  actorId?: string;
  type: NotificationType;
  /** ≤ 140 characters, shown in the bell panel (longer titles are truncated). */
  title: string;
  /** Frontend route, e.g. `/write/:id` or `/editor/review/:id`. */
  link: string | null;
  articleId: string | null;
}

/**
 * Called inside the caller's transaction; anything written with `manager` commits or rolls
 * back with the status change, and a throw aborts the whole transition. Bound to
 * NotificationsService (modules/notifications) in WorkflowModule since M5.
 */
export abstract class NotificationsPort {
  abstract notify(manager: EntityManager, input: NotifyInput): Promise<void>;
}

/** M3 default: does nothing. Kept for tests that want notifications switched off. */
@Injectable()
export class NoopNotificationsPort extends NotificationsPort {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  notify(manager: EntityManager, input: NotifyInput): Promise<void> {
    return Promise.resolve();
  }
}
