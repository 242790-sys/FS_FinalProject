import {
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { ArticleDetailDto } from '../articles/dto/article.dto';
import { VersionDetailDto, VersionSummaryDto } from './dto/version.dto';
import { VersionRestoreService } from './version-restore.service';
import { VersionsService } from './versions.service';

/** `:n` must be a positive integer; anything else is "version not found". */
const versionParam = () =>
  new ParseIntPipe({
    exceptionFactory: () =>
      new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Version not found.'),
  });

/** docs/04 §6. Coarse role check here; ownership and status in the services. */
@Controller('articles/:id/versions')
export class VersionsController {
  constructor(
    private readonly versions: VersionsService,
    private readonly restorer: VersionRestoreService,
  ) {}

  @Get()
  @Roles(Role.WRITER, Role.EDITOR, Role.ADMIN)
  list(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<VersionSummaryDto[]> {
    return this.versions.list(user, id);
  }

  @Get(':n')
  @Roles(Role.WRITER, Role.EDITOR, Role.ADMIN)
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
    @Param('n', versionParam()) n: number,
  ): Promise<VersionDetailDto> {
    return this.versions.get(user, id, n);
  }

  /** 201 with the updated article. */
  @Post(':n/restore')
  @Roles(Role.WRITER, Role.ADMIN)
  restore(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
    @Param('n', versionParam()) n: number,
  ): Promise<ArticleDetailDto> {
    return this.restorer.restore(user, id, n);
  }
}
