import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PaginatedResponse } from '../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { ArticleSummaryDto } from '../articles/dto/article.dto';
import { BookmarksService } from './bookmarks.service';

/** Any logged-in role. Both idempotent, 204. */
@Controller('articles')
export class BookmarksController {
  constructor(private readonly bookmarks: BookmarksService) {}

  @Post(':id/bookmark')
  @HttpCode(HttpStatus.NO_CONTENT)
  save(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<void> {
    return this.bookmarks.save(user, id);
  }

  @Delete(':id/bookmark')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<void> {
    return this.bookmarks.remove(user, id);
  }
}

/** The caller's own saved stories. */
@Controller('me/bookmarks')
export class MeBookmarksController {
  constructor(private readonly bookmarks: BookmarksService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<ArticleSummaryDto>> {
    return this.bookmarks.listMine(user, query);
  }
}
