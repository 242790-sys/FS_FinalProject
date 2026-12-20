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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { OptionalAuth } from '../../common/decorators/optional-auth.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { ImageUploadInterceptor } from '../uploads/image-upload.interceptor';
import { articleNotFound } from './article-rules';
import { ArticlesService } from './articles.service';
import { CreateArticleDto, UpdateArticleDto } from './dto/article-input.dto';
import { PublicArticlesQueryDto } from './dto/article-query.dto';
import {
  ArticleDetailDto,
  ArticleSearchResponse,
  PublicArticleDetailDto,
} from './dto/article.dto';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

@Controller('articles')
export class ArticlesController {
  constructor(private readonly articles: ArticlesService) {}

  @Public()
  @Get()
  listPublished(
    @Query() query: PublicArticlesQueryDto,
  ): Promise<ArticleSearchResponse> {
    return this.articles.listPublished(query);
  }

  /** Public; with a valid Bearer token `likedByMe` / `savedByMe` reflect the caller (else false). */
  @OptionalAuth()
  @Get('slug/:slug')
  getBySlug(
    @Param('slug') slug: string,
    @CurrentUser() user?: AuthUser,
  ): Promise<PublicArticleDetailDto> {
    if (slug.length > 180 || !SLUG_PATTERN.test(slug)) {
      throw articleNotFound();
    }
    return this.articles.findPublishedBySlug(slug, user);
  }

  @Get(':id')
  @Roles(Role.WRITER, Role.EDITOR, Role.ADMIN)
  getById(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<ArticleDetailDto> {
    return this.articles.findForStaff(user, id);
  }

  @Post()
  @Roles(Role.WRITER, Role.ADMIN)
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateArticleDto,
  ): Promise<ArticleDetailDto> {
    return this.articles.create(user, dto);
  }

  @Patch(':id')
  @Roles(Role.WRITER, Role.ADMIN)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
    @Body() dto: UpdateArticleDto,
  ): Promise<ArticleDetailDto> {
    return this.articles.update(user, id, dto);
  }

  @Delete(':id')
  @Roles(Role.WRITER, Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<void> {
    return this.articles.remove(user, id);
  }

  /** multipart/form-data, field `file`: JPG/PNG/WebP up to UPLOAD_MAX_BYTES. */
  @Post(':id/cover')
  @Roles(Role.WRITER, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(ImageUploadInterceptor)
  uploadCover(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<ArticleDetailDto> {
    return this.articles.setCover(user, id, file.buffer);
  }

  @Delete(':id/cover')
  @Roles(Role.WRITER, Role.ADMIN)
  removeCover(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<ArticleDetailDto> {
    return this.articles.removeCover(user, id);
  }
}
