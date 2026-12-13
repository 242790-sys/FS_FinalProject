import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PaginatedResponse } from '../../common/dto/paginated-response.dto';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { AdminUsersQueryDto } from './dto/admin-users-query.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { UserDto } from './dto/user.dto';
import { UsersService } from './users.service';

@Controller('admin/users')
@Roles(Role.ADMIN)
export class AdminUsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  list(
    @Query() query: AdminUsersQueryDto,
  ): Promise<PaginatedResponse<UserDto>> {
    return this.usersService.adminList(query);
  }

  @Patch(':id/role')
  changeRole(
    @CurrentUser() admin: AuthUser,
    @Param('id', uuidParam('User')) id: string,
    @Body() dto: UpdateRoleDto,
  ): Promise<UserDto> {
    return this.usersService.changeRole(admin.id, id, dto.role);
  }

  @Patch(':id/status')
  changeStatus(
    @CurrentUser() admin: AuthUser,
    @Param('id', uuidParam('User')) id: string,
    @Body() dto: UpdateStatusDto,
  ): Promise<UserDto> {
    return this.usersService.changeStatus(admin.id, id, dto.isActive);
  }
}
