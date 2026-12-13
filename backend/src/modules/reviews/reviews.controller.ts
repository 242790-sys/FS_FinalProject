import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PaginatedResponse } from '../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { PublishQueueItemDto, ReviewQueueItemDto } from './dto/review.dto';
import { ReviewsService } from './reviews.service';

/** Editor queues (docs/04 §5). */
@Controller('reviews')
@Roles(Role.EDITOR, Role.ADMIN)
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('queue')
  queue(
    @CurrentUser() user: AuthUser,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<ReviewQueueItemDto>> {
    return this.reviews.queue(user, query);
  }

  @Get('publish-queue')
  publishQueue(
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<PublishQueueItemDto>> {
    return this.reviews.publishQueue(query);
  }
}
