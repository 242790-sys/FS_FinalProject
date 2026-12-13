import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { LikesService } from './likes.service';

/** Any logged-in role; PUBLISHED articles only (else 404). Both idempotent, 204. */
@Controller('articles')
export class LikesController {
  constructor(private readonly likes: LikesService) {}

  @Post(':id/like')
  @HttpCode(HttpStatus.NO_CONTENT)
  like(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<void> {
    return this.likes.like(user, id);
  }

  @Delete(':id/like')
  @HttpCode(HttpStatus.NO_CONTENT)
  unlike(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<void> {
    return this.likes.unlike(user, id);
  }
}
