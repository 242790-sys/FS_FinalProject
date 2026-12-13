import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { CommentState } from '../../../common/enums/comment.enum';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { COMMENT_BODY_MAX, normalizeCommentBody } from '../comment-rules';

export class CreateCommentDto {
  /** Plain text, 1–2000 characters after trimming; control characters are removed. */
  @Transform(({ value }: { value: unknown }) => normalizeCommentBody(value))
  @IsString({ message: 'Comment must be text.' })
  @MinLength(1, { message: 'Write something before posting.' })
  @MaxLength(COMMENT_BODY_MAX, {
    message: `Comments can be at most ${COMMENT_BODY_MAX} characters.`,
  })
  body: string;

  /** Reply to this top-level comment (one level of replies). */
  @IsOptional()
  @IsUUID('all', { message: 'parentId must be a comment id.' })
  parentId?: string;
}

export const MODERATION_STATES = [
  CommentState.HIDDEN,
  CommentState.VISIBLE,
] as const;

export class ModerateCommentDto {
  @IsIn(MODERATION_STATES, { message: 'state must be HIDDEN or VISIBLE.' })
  state: CommentState.HIDDEN | CommentState.VISIBLE;
}

export class ModerationQueryDto extends PaginationQueryDto {
  /** Filter by state. Without it: VISIBLE and HIDDEN (deleted ones are left out). */
  @IsOptional()
  @IsIn(Object.values(CommentState), {
    message: 'state must be VISIBLE, HIDDEN or DELETED.',
  })
  state?: CommentState;
}
