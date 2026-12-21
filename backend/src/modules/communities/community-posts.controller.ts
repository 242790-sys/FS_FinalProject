import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { OptionalAuth } from '../../common/decorators/optional-auth.decorator';
import { PaginatedResponse } from '../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import {
  CreateCommentDto,
  ModerateCommentDto,
} from '../comments/dto/comment-input.dto';
import { CommunityCommentsService } from './community-comments.service';
import { CommunityPostsService } from './community-posts.service';
import {
  CommunityCommentThrottleGuard,
  PostThrottleGuard,
} from './community-throttle.guards';
import {
  CommunityCommentDto,
  CreatePostDto,
  PostDetailDto,
  PostQueryDto,
  PostSearchQueryDto,
  PostSummaryDto,
  UpdateCommunityCommentDto,
  UpdatePostDto,
} from './dto/community-post.dto';
import { ExpiredLoginGuard } from './expired-login.guard';

/** Community posts and comments. Rights are checked in the services, for every route. */
@Controller()
export class CommunityPostsController {
  constructor(
    private readonly posts: CommunityPostsService,
    private readonly comments: CommunityCommentsService,
  ) {}

  @Get('communities/:id/posts')
  @OptionalAuth()
  @UseGuards(ExpiredLoginGuard)
  feed(
    @CurrentUser() user: AuthUser | undefined,
    @Param('id', uuidParam('Community')) id: string,
    @Query() query: PostQueryDto,
  ): Promise<PaginatedResponse<PostSummaryDto>> {
    return this.posts.feed(user, id, query);
  }

  @Post('communities/:id/posts')
  @UseGuards(PostThrottleGuard)
  create(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Community')) id: string,
    @Body() dto: CreatePostDto,
  ): Promise<PostDetailDto> {
    return this.posts.create(user, id, dto);
  }

  /** Search across every community the caller may read. */
  @Get('community-posts')
  @OptionalAuth()
  @UseGuards(ExpiredLoginGuard)
  search(
    @CurrentUser() user: AuthUser | undefined,
    @Query() query: PostSearchQueryDto,
  ): Promise<PaginatedResponse<PostSummaryDto>> {
    return this.posts.search(user, query);
  }

  @Get('community-posts/:id')
  @OptionalAuth()
  @UseGuards(ExpiredLoginGuard)
  detail(
    @CurrentUser() user: AuthUser | undefined,
    @Param('id', uuidParam('Post')) id: string,
  ): Promise<PostDetailDto> {
    return this.posts.detail(user, id);
  }

  @Patch('community-posts/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Post')) id: string,
    @Body() dto: UpdatePostDto,
  ): Promise<PostDetailDto> {
    return this.posts.update(user, id, dto);
  }

  @Delete('community-posts/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Post')) id: string,
  ): Promise<void> {
    return this.posts.remove(user, id);
  }

  @Patch('community-posts/:id/moderate')
  moderate(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Post')) id: string,
    @Body() dto: ModerateCommentDto,
  ): Promise<PostDetailDto> {
    return this.posts.moderate(user, id, dto.state);
  }

  // ── Comments ───────────────────────────────────────────────────────────────

  @Get('community-posts/:id/comments')
  @OptionalAuth()
  @UseGuards(ExpiredLoginGuard)
  listComments(
    @CurrentUser() user: AuthUser | undefined,
    @Param('id', uuidParam('Post')) id: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<CommunityCommentDto>> {
    return this.comments.list(user, id, query);
  }

  @Post('community-posts/:id/comments')
  @UseGuards(CommunityCommentThrottleGuard)
  comment(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Post')) id: string,
    @Body() dto: CreateCommentDto,
  ): Promise<CommunityCommentDto> {
    return this.comments.create(user, id, dto);
  }

  @Patch('community-comments/:id')
  updateComment(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Comment')) id: string,
    @Body() dto: UpdateCommunityCommentDto,
  ): Promise<CommunityCommentDto> {
    return this.comments.update(user, id, dto.body);
  }

  @Delete('community-comments/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeComment(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Comment')) id: string,
  ): Promise<void> {
    return this.comments.remove(user, id);
  }

  @Patch('community-comments/:id/moderate')
  moderateComment(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Comment')) id: string,
    @Body() dto: ModerateCommentDto,
  ): Promise<CommunityCommentDto> {
    return this.comments.moderate(user, id, dto.state);
  }
}
