import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PaginatedResponse } from '../../common/dto/paginated-response.dto';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { ArticlesService } from './articles.service';
import { MyArticlesQueryDto } from './dto/article-query.dto';
import { ArticleSummaryDto } from './dto/article.dto';

/** The caller's own articles in any status, newest edit first. */
@Controller('me/articles')
@Roles(Role.WRITER, Role.ADMIN)
export class MeArticlesController {
  constructor(private readonly articles: ArticlesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: MyArticlesQueryDto,
  ): Promise<PaginatedResponse<ArticleSummaryDto>> {
    return this.articles.listMine(user, query);
  }
}
