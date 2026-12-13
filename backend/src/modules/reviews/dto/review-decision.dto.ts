import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ReviewDecision } from '../../../common/enums/review-decision.enum';

export const FEEDBACK_MAX = 5000;

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * `POST /articles/:id/review`. Feedback presence is a workflow rule (FEEDBACK_REQUIRED), so
 * it is optional here; `publish: true` is only valid with APPROVED (checked in the service).
 */
export class ReviewDecisionDto {
  @IsEnum(ReviewDecision, {
    message: 'decision must be APPROVED, CHANGES_REQUESTED or REJECTED.',
  })
  decision: ReviewDecision;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_o, v) => v !== null)
  @IsString({ message: 'Feedback must be text.' })
  @MaxLength(FEEDBACK_MAX, {
    message: `Feedback can be at most ${FEEDBACK_MAX} characters.`,
  })
  feedback?: string | null;

  @IsOptional()
  @IsBoolean({ message: 'publish must be true or false.' })
  publish?: boolean;
}
