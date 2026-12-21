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
import { OptionalAuth } from '../../common/decorators/optional-auth.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PaginatedResponse } from '../../common/dto/paginated-response.dto';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { CommunitiesService } from './communities.service';
import {
  ChangeMemberRoleDto,
  CommunityDetailDto,
  CommunityMemberDto,
  CommunityMemberQueryDto,
  CommunityQueryDto,
  CommunitySummaryDto,
  CreateCommunityDto,
  TransferCommunityDto,
  UpdateCommunityDto,
} from './dto/community.dto';
import { ExpiredLoginGuard } from './expired-login.guard';
import { JoinThrottleGuard } from './community-throttle.guards';

/** Community roles are checked in the service; only the site role is checked here. */
@Controller('communities')
export class CommunitiesController {
  constructor(private readonly communities: CommunitiesService) {}

  @Get()
  @OptionalAuth()
  @UseGuards(ExpiredLoginGuard)
  list(
    @CurrentUser() user: AuthUser | undefined,
    @Query() query: CommunityQueryDto,
  ): Promise<PaginatedResponse<CommunitySummaryDto>> {
    return this.communities.list(user, query);
  }

  @Post()
  @Roles(Role.ADMIN)
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateCommunityDto,
  ): Promise<CommunityDetailDto> {
    return this.communities.create(user, dto);
  }

  @Get(':slug')
  @OptionalAuth()
  @UseGuards(ExpiredLoginGuard)
  detail(
    @CurrentUser() user: AuthUser | undefined,
    @Param('slug') slug: string,
  ): Promise<CommunityDetailDto> {
    return this.communities.detail(user, slug);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Community')) id: string,
    @Body() dto: UpdateCommunityDto,
  ): Promise<CommunityDetailDto> {
    return this.communities.update(user, id, dto);
  }

  @Post(':id/transfer')
  @HttpCode(HttpStatus.OK)
  transfer(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Community')) id: string,
    @Body() dto: TransferCommunityDto,
  ): Promise<CommunityDetailDto> {
    return this.communities.transfer(user, id, dto.userId);
  }

  @Post(':id/join')
  @UseGuards(JoinThrottleGuard)
  @HttpCode(HttpStatus.OK)
  join(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Community')) id: string,
  ): Promise<CommunityDetailDto> {
    return this.communities.join(user, id);
  }

  @Delete(':id/members/me')
  @HttpCode(HttpStatus.NO_CONTENT)
  leave(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Community')) id: string,
  ): Promise<void> {
    return this.communities.leave(user, id);
  }

  @Get(':id/members')
  members(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Community')) id: string,
    @Query() query: CommunityMemberQueryDto,
  ): Promise<PaginatedResponse<CommunityMemberDto>> {
    return this.communities.members(user, id, query);
  }

  @Patch(':id/members/:userId')
  changeRole(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Community')) id: string,
    @Param('userId', uuidParam('Member')) userId: string,
    @Body() dto: ChangeMemberRoleDto,
  ): Promise<CommunityMemberDto> {
    return this.communities.changeRole(user, id, userId, dto.role);
  }
}
