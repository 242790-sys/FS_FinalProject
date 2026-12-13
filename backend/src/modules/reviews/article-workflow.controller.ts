import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { ArticleDetailDto } from '../articles/dto/article.dto';
import { ReviewDecisionDto } from './dto/review-decision.dto';
import { ReviewDto, ReviewStartDto } from './dto/review.dto';
import { ReviewsService } from './reviews.service';

/**
 * Workflow endpoints on an article (docs/04 §5). RolesGuard does the coarse role check;
 * WorkflowService checks ownership, status and payload.
 */
@Controller('articles')
export class ArticleWorkflowController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post(':id/submit')
  @Roles(Role.WRITER, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<ArticleDetailDto> {
    return this.reviews.submit(user, id);
  }

  @Post(':id/review/start')
  @Roles(Role.EDITOR, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  startReview(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<ReviewStartDto> {
    return this.reviews.startReview(user, id);
  }

  @Post(':id/review')
  @Roles(Role.EDITOR, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  review(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
    @Body() dto: ReviewDecisionDto,
  ): Promise<ArticleDetailDto> {
    return this.reviews.decide(user, id, dto);
  }

  @Get(':id/reviews')
  @Roles(Role.WRITER, Role.EDITOR, Role.ADMIN)
  history(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<ReviewDto[]> {
    return this.reviews.history(user, id);
  }

  @Post(':id/publish')
  @Roles(Role.EDITOR, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  publish(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<ArticleDetailDto> {
    return this.reviews.publish(user, id);
  }
}
