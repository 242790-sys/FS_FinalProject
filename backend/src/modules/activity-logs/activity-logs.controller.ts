import { Controller, Get, Query } from '@nestjs/common';
import { PaginatedResponse } from '../../common/dto/paginated-response.dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums/role.enum';
import { ActivityLogService } from './activity-logs.service';
import { ActivityLogQueryDto } from './dto/activity-log-query.dto';
import { ActivityLogDto } from './dto/activity-log.dto';

/** Read-only admin view of the audit trail. There are deliberately no write endpoints. */
@Controller('admin/activity-logs')
@Roles(Role.ADMIN)
export class ActivityLogsController {
  constructor(private readonly activityLogs: ActivityLogService) {}

  @Get()
  list(
    @Query() query: ActivityLogQueryDto,
  ): Promise<PaginatedResponse<ActivityLogDto>> {
    return this.activityLogs.list(query);
  }

  /** Distinct action codes present in the log (A→Z), for the filter dropdown: `string[]`. */
  @Get('actions')
  actions(): Promise<string[]> {
    return this.activityLogs.actions();
  }
}
