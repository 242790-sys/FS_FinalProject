import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import {
  PopularTagsQueryDto,
  RenameTagDto,
  TagDto,
  TagSearchQueryDto,
  TagWithCountDto,
} from './dto/tag.dto';
import { TagsService } from './tags.service';

@Controller('tags')
export class TagsController {
  constructor(private readonly tags: TagsService) {}

  @Public()
  @Get()
  search(@Query() query: TagSearchQueryDto): Promise<TagDto[]> {
    return this.tags.search(query.q);
  }

  @Public()
  @Get('popular')
  popular(@Query() query: PopularTagsQueryDto): Promise<TagWithCountDto[]> {
    return this.tags.popular(query.limit);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  rename(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Tag')) id: string,
    @Body() dto: RenameTagDto,
  ): Promise<TagDto> {
    return this.tags.rename(user.id, id, dto.name);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Tag')) id: string,
  ): Promise<void> {
    return this.tags.remove(user.id, id);
  }
}
