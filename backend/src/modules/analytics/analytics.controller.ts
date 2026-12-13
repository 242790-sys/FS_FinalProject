import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQueryDto } from './dto/analytics-query.dto';
import {
  AdminAnalyticsDto,
  EditorAnalyticsDto,
  WriterAnalyticsDto,
} from './dto/analytics.dto';

/** Dashboards (FR-10, docs/04 §11). Read-only; `?range=7d|30d|90d` (default 30d). */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /** The caller's own articles only. */
  @Get('writer')
  @Roles(Role.WRITER, Role.ADMIN)
  writer(
    @CurrentUser() user: AuthUser,
    @Query() query: AnalyticsQueryDto,
  ): Promise<WriterAnalyticsDto> {
    return this.analytics.writer(user, query.range);
  }

  @Get('editor')
  @Roles(Role.EDITOR, Role.ADMIN)
  editor(
    @CurrentUser() user: AuthUser,
    @Query() query: AnalyticsQueryDto,
  ): Promise<EditorAnalyticsDto> {
    return this.analytics.editor(user, query.range);
  }

  @Get('admin')
  @Roles(Role.ADMIN)
  admin(@Query() query: AnalyticsQueryDto): Promise<AdminAnalyticsDto> {
    return this.analytics.admin(query.range);
  }
}
