import { ReviewDecision } from '../../../common/enums/review-decision.enum';
import { ArticleSummaryDto } from '../../articles/dto/article.dto';
import { ArticleReview } from '../entities/article-review.entity';

export interface UserRefDto {
  id: string;
  name: string;
}

/** One entry of `GET /articles/:id/reviews`. */
export interface ReviewDto {
  id: string;
  decision: ReviewDecision;
  feedback: string | null;
  reviewer: UserRefDto;
  versionNumber: number;
  createdAt: Date;
}

export function toReviewDto(r: ArticleReview): ReviewDto {
  return {
    id: r.id,
    decision: r.decision,
    feedback: r.feedback,
    reviewer: { id: r.reviewerId, name: r.reviewer?.name ?? '' },
    versionNumber: r.versionNumber,
    createdAt: r.createdAt,
  };
}

/** `GET /reviews/queue` item. */
export interface ReviewQueueItemDto extends ArticleSummaryDto {
  /** Editor who most recently opened the review workspace this round, if any. */
  reviewingBy: UserRefDto | null;
}

/** `GET /reviews/publish-queue` item. */
export interface PublishQueueItemDto extends ArticleSummaryDto {
  /** Reviewer of the latest APPROVED decision. */
  approvedBy: UserRefDto | null;
}

/** `POST /articles/:id/review/start` response. */
export interface ReviewStartDto {
  articleId: string;
  reviewingBy: UserRefDto;
  startedAt: Date;
  /** True when this call sent the author the once-per-round REVIEW_STARTED notification. */
  authorNotified: boolean;
}
