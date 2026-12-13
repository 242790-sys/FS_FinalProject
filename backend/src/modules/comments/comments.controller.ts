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
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PaginatedResponse } from '../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { CommentThrottleGuard } from './comment-throttle.guard';
import { CommentsService } from './comments.service';
import {
  CreateCommentDto,
  ModerateCommentDto,
  ModerationQueryDto,
} from './dto/comment-input.dto';
import { CommentDto, ModerationCommentDto } from './dto/comment.dto';

/** Threads on an article (docs/04 §8). */
@Controller('articles')
export class ArticleCommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Public()
  @Get(':id/comments')
  listPublic(
    @Param('id', uuidParam('Article')) id: string,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<CommentDto>> {
    return this.comments.listPublic(id, query);
  }

  /** Any logged-in role. */
  @Post(':id/comments')
  @UseGuards(CommentThrottleGuard)
  createPublic(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
    @Body() dto: CreateCommentDto,
  ): Promise<CommentDto> {
    return this.comments.createPublic(user, id, dto);
  }

  /** Author, editors and admins; anyone else gets 404 (checked in the service). */
  @Get(':id/feedback')
  listFeedback(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<CommentDto[]> {
    return this.comments.listFeedback(user, id);
  }

  @Post(':id/feedback')
  @UseGuards(CommentThrottleGuard)
  createFeedback(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
    @Body() dto: CreateCommentDto,
  ): Promise<CommentDto> {
    return this.comments.createFeedback(user, id, dto);
  }
}

@Controller('comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  /** Own comment, or any comment for editors/admins. Soft delete. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Comment')) id: string,
  ): Promise<void> {
    return this.comments.remove(user, id);
  }

  @Patch(':id/moderate')
  @Roles(Role.EDITOR, Role.ADMIN)
  moderate(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Comment')) id: string,
    @Body() dto: ModerateCommentDto,
  ): Promise<ModerationCommentDto> {
    return this.comments.moderate(user, id, dto);
  }
}

@Controller('moderation')
export class ModerationController {
  constructor(private readonly comments: CommentsService) {}

  @Get('comments')
  @Roles(Role.EDITOR, Role.ADMIN)
  list(
    @Query() query: ModerationQueryDto,
  ): Promise<PaginatedResponse<ModerationCommentDto>> {
    return this.comments.listForModeration(query);
  }
}
