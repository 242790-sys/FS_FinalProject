import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { CommentState } from '../../../common/enums/comment.enum';
import {
  COMMENT_BODY_MAX,
  normalizeCommentBody,
} from '../../comments/comment-rules';
import { CommentAuthorDto, CommentDto } from '../../comments/dto/comment.dto';
import { whenSent } from './community.dto';

export const POST_TITLE_MAX = 150;
export const POST_BODY_MAX = 5000;

/** Plain text with the same cleaning as comments; a title is one line. */
const cleanBody = ({ value }: { value: unknown }) =>
  normalizeCommentBody(value);
const cleanTitle = ({ value }: { value: unknown }) => {
  const text = normalizeCommentBody(value);
  return typeof text === 'string' ? text.replace(/\s+/g, ' ') : text;
};

export class CreatePostDto {
  @Transform(cleanTitle)
  @IsString({ message: 'Title must be text.' })
  @MinLength(3, { message: 'Title needs at least 3 characters.' })
  @MaxLength(POST_TITLE_MAX, {
    message: `Title can be at most ${POST_TITLE_MAX} characters.`,
  })
  title: string;

  @Transform(cleanBody)
  @IsString({ message: 'Post must be text.' })
  @MinLength(1, { message: 'Write something before posting.' })
  @MaxLength(POST_BODY_MAX, {
    message: `Posts can be at most ${POST_BODY_MAX} characters.`,
  })
  body: string;
}

export class UpdatePostDto {
  @whenSent()
  @Transform(cleanTitle)
  @IsString({ message: 'Title must be text.' })
  @MinLength(3, { message: 'Title needs at least 3 characters.' })
  @MaxLength(POST_TITLE_MAX, {
    message: `Title can be at most ${POST_TITLE_MAX} characters.`,
  })
  title?: string;

  @whenSent()
  @Transform(cleanBody)
  @IsString({ message: 'Post must be text.' })
  @MinLength(1, { message: 'Write something before posting.' })
  @MaxLength(POST_BODY_MAX, {
    message: `Posts can be at most ${POST_BODY_MAX} characters.`,
  })
  body?: string;
}

export class UpdateCommunityCommentDto {
  @Transform(cleanBody)
  @IsString({ message: 'Comment must be text.' })
  @MinLength(1, { message: 'Write something before posting.' })
  @MaxLength(COMMENT_BODY_MAX, {
    message: `Comments can be at most ${COMMENT_BODY_MAX} characters.`,
  })
  body: string;
}

export const POST_SORTS = ['relevance', 'newest', 'active'] as const;
export type PostSort = (typeof POST_SORTS)[number];

export class PostQueryDto extends PaginationQueryDto {
  /** Words in the title or text, same syntax as story search. */
  @IsOptional()
  @IsString({ message: 'q must be text.' })
  @MaxLength(200, { message: 'Search text can be at most 200 characters.' })
  q?: string;

  /** Default: relevance with `q`, otherwise newest. `active` is latest comment first. */
  @IsOptional()
  @IsIn(POST_SORTS, { message: 'sort must be relevance, newest or active.' })
  sort?: PostSort;
}

export class PostSearchQueryDto extends PostQueryDto {
  /** Only posts in this community. */
  @IsOptional()
  @IsUUID(undefined, { message: 'communityId must be a community id.' })
  communityId?: string;
}

// ── Responses ────────────────────────────────────────────────────────────────

interface PostBase {
  id: string;
  state: CommentState;
  author: CommentAuthorDto;
  community: { id: string; name: string; slug: string; archived: boolean };
  commentCount: number;
  createdAt: Date;
  editedAt: Date | null;
  lastActivityAt: Date;
}

export interface PostSummaryDto extends PostBase {
  title: string;
  /** Start of the text. */
  excerpt: string;
  /** With a search: the matching part, matches between « and ». Plain text. */
  headline: string | null;
}

export interface PostDetailDto extends PostBase {
  /** Both null when a moderator removed the post and the caller doesn't moderate here. */
  title: string | null;
  body: string | null;
  /** For the interface only: every one of these is checked again by the endpoint itself. */
  can: { comment: boolean; edit: boolean; remove: boolean; moderate: boolean };
}

/** Same shape as article comments. Moderators also get the text of hidden ones. */
export interface CommunityCommentDto extends CommentDto {
  editedAt: Date | null;
  replies: CommunityCommentDto[];
}
