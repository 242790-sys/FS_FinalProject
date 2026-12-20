import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { Category } from '../categories/entities/category.entity';
import { normalizeTagList, NormalizedTag } from '../tags/tag-normalize';
import { TagsService } from '../tags/tags.service';
import { UploadsService } from '../uploads/uploads.service';
import { buildArticleContent } from './article-content';
import {
  articleLocked,
  articleNotFound,
  assertAuthorCanEdit,
  canAuthorEdit,
  canDelete,
  canViewUnpublished,
} from './article-rules';
import { ArticleSaveHook, ArticleSaveReason } from './article-save.hook';
import { CreateArticleDto, UpdateArticleDto } from './dto/article-input.dto';
import {
  applyWhere,
  assertDateRange,
  buildArticleFilters,
  HEADLINE_SQL,
  normalizeHeadline,
  normalizeSearchText,
  sortSpecFor,
} from './article-search';
import {
  MyArticlesQueryDto,
  PublicArticlesQueryDto,
} from './dto/article-query.dto';
import {
  ArticleDetailDto,
  ArticleListItemDto,
  ArticleSearchResponse,
  ArticleSummaryDto,
  PublicArticleDetailDto,
  toArticleDetailDto,
  toArticleSummaryDto,
} from './dto/article.dto';
import { BookmarksService } from '../bookmarks/bookmarks.service';
import { LikesService } from '../likes/likes.service';
import { Article } from './entities/article.entity';
import { WorkflowService } from '../workflow/workflow.service';

const FULL_RELATIONS = { author: true, category: true, tags: true } as const;

function emptyToNull(value: string | null | undefined): string | null {
  return value ? value : null;
}

function categoryMissing(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    'VALIDATION_ERROR',
    'That category does not exist. Pick one from the list.',
    [{ field: 'categoryId', message: 'Category not found.' }],
  );
}

@Injectable()
export class ArticlesService {
  constructor(
    @InjectRepository(Article) private readonly articles: Repository<Article>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly tagsService: TagsService,
    private readonly activityLogs: ActivityLogService,
    private readonly uploads: UploadsService,
    private readonly saveHook: ArticleSaveHook,
    private readonly workflow: WorkflowService,
    private readonly likes: LikesService,
    private readonly bookmarks: BookmarksService,
  ) {}

  // ---------------------------------------------------------------- writes

  /** T1: creates a DRAFT owned by the caller (article + tags + log in one transaction). */
  async create(
    actor: AuthUser,
    dto: CreateArticleDto,
  ): Promise<ArticleDetailDto> {
    const tags = normalizeTagList(dto.tags ?? []);
    const content = buildArticleContent(dto.bodyHtml ?? '');

    const id = await this.dataSource.transaction(async (manager) => {
      if (dto.categoryId) await this.assertCategory(dto.categoryId, manager);
      const repo = manager.getRepository(Article);
      const article = await repo.save(
        repo.create({
          authorId: actor.id,
          title: dto.title,
          excerpt: emptyToNull(dto.excerpt),
          categoryId: dto.categoryId ?? null,
          status: ArticleStatus.DRAFT,
          ...content,
        }),
      );
      const tagSlugs = await this.replaceTags(article.id, tags, manager);
      await this.afterSave(manager, article, actor, 'CREATE', tagSlugs);
      await this.activityLogs.record(
        {
          actorId: actor.id,
          action: ActivityAction.ARTICLE_CREATED,
          entityType: EntityType.ARTICLE,
          entityId: article.id,
          metadata: { title: article.title, status: ArticleStatus.DRAFT },
        },
        manager,
      );
      return article.id;
    });

    return toArticleDetailDto(await this.loadOrFail(id));
  }

  /**
   * Author-only content save, allowed in DRAFT and CHANGES_REQUESTED (else 409 ARTICLE_LOCKED).
   * T6: a save in CHANGES_REQUESTED moves the article back to DRAFT through
   * WorkflowService (rule REOPEN_ON_EDIT) in the same transaction. Both writes are guarded
   * (`WHERE status = :from`) so a concurrent transition makes this a 409.
   */
  async update(
    actor: AuthUser,
    id: string,
    dto: UpdateArticleDto,
  ): Promise<ArticleDetailDto> {
    const tags =
      dto.tags !== undefined ? normalizeTagList(dto.tags) : undefined;
    const content =
      dto.bodyHtml !== undefined
        ? buildArticleContent(dto.bodyHtml)
        : undefined;

    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Article);
      const article = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      this.assertAuthor(actor, article);
      assertAuthorCanEdit(article.status);
      if (dto.categoryId) await this.assertCategory(dto.categoryId, manager);

      const from = article.status;
      const changed: string[] = [];
      const patch: QueryDeepPartialEntity<Article> = {
        updatedAt: () => 'now()',
      };
      if (dto.title !== undefined) {
        patch.title = dto.title;
        changed.push('title');
      }
      if (dto.excerpt !== undefined) {
        patch.excerpt = emptyToNull(dto.excerpt);
        changed.push('excerpt');
      }
      if (content) {
        Object.assign(patch, content);
        changed.push('bodyHtml');
      }
      if (dto.categoryId !== undefined) {
        patch.categoryId = dto.categoryId;
        changed.push('categoryId');
      }
      if (tags) changed.push('tags');

      const result = await repo
        .createQueryBuilder()
        .update(Article)
        .set(patch)
        .where('id = :id AND status = :from AND deleted_at IS NULL', {
          id,
          from,
        })
        .execute();
      if (!result.affected) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'CONFLICT',
          'This article changed while you were saving. Reload it and try again.',
        );
      }

      const to = await this.workflow.reopenOnEditWithin(
        manager,
        article,
        actor,
      );
      const tagSlugs = tags
        ? await this.replaceTags(id, tags, manager)
        : await this.currentTagSlugs(id, manager);
      const saved = await repo.findOneOrFail({ where: { id } });
      await this.afterSave(manager, saved, actor, 'SAVE', tagSlugs);
      await this.activityLogs.record(
        {
          actorId: actor.id,
          action: ActivityAction.ARTICLE_UPDATED,
          entityType: EntityType.ARTICLE,
          entityId: id,
          metadata: {
            fields: changed,
            ...(to !== from ? { from, to } : {}),
          },
        },
        manager,
      );
    });

    return toArticleDetailDto(await this.loadOrFail(id));
  }

  /** Soft delete: the author while DRAFT, or an admin in any status. */
  async remove(actor: AuthUser, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Article);
      const article = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!article) throw articleNotFound();
      if (!canDelete(actor, article)) {
        if (article.authorId !== actor.id) throw articleNotFound();
        throw new AppException(
          HttpStatus.CONFLICT,
          'ARTICLE_LOCKED',
          'Only drafts can be deleted. This article has already been submitted.',
        );
      }
      await repo.softDelete({ id });
      await this.activityLogs.record(
        {
          actorId: actor.id,
          action: ActivityAction.ARTICLE_DELETED,
          entityType: EntityType.ARTICLE,
          entityId: id,
          metadata: { title: article.title, status: article.status },
        },
        manager,
      );
    });
  }

  /** Stores a new cover image (author-only, editable status) and removes the previous file. */
  async setCover(
    actor: AuthUser,
    id: string,
    file: Buffer,
  ): Promise<ArticleDetailDto> {
    // Check access before writing anything to disk.
    const existing = await this.articles.findOne({ where: { id } });
    this.assertAuthor(actor, existing);
    assertAuthorCanEdit(existing.status);

    const stored = await this.uploads.saveImage(file);
    let previous: string | null = null;
    try {
      previous = await this.writeCover(actor, id, stored.url);
    } catch (error) {
      await this.uploads.removeByUrl(stored.url);
      throw error;
    }
    await this.uploads.removeByUrl(previous);
    return toArticleDetailDto(await this.loadOrFail(id));
  }

  async removeCover(actor: AuthUser, id: string): Promise<ArticleDetailDto> {
    const previous = await this.writeCover(actor, id, null);
    await this.uploads.removeByUrl(previous);
    return toArticleDetailDto(await this.loadOrFail(id));
  }

  // ----------------------------------------------------------------- reads

  /** `GET /articles/:id`: any status for the author, editors (not drafts) and admins. */
  async findForStaff(actor: AuthUser, id: string): Promise<ArticleDetailDto> {
    const article = await this.load(id);
    if (!article || !canViewUnpublished(actor, article)) {
      throw articleNotFound();
    }
    return toArticleDetailDto(article);
  }

  async findPublishedBySlug(
    slug: string,
    viewer?: AuthUser,
  ): Promise<PublicArticleDetailDto> {
    const article = await this.articles.findOne({
      where: { slug, status: ArticleStatus.PUBLISHED },
      relations: FULL_RELATIONS,
    });
    if (!article) throw articleNotFound();
    const [likedByMe, savedByMe] = viewer
      ? await Promise.all([
          this.likes.isLiked(article.id, viewer.id),
          this.bookmarks.isSaved(article.id, viewer.id),
        ])
      : [false, false];
    return { ...toArticleDetailDto(article), likedByMe, savedByMe };
  }

  async listMine(
    actor: AuthUser,
    query: MyArticlesQueryDto,
  ): Promise<PaginatedResponse<ArticleSummaryDto>> {
    const [rows, total] = await this.articles.findAndCount({
      where: {
        authorId: actor.id,
        ...(query.status?.length ? { status: In(query.status) } : {}),
      },
      relations: FULL_RELATIONS,
      order: { updatedAt: 'DESC', id: 'ASC' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return paginate(
      rows.map(toArticleSummaryDto),
      total,
      query.page,
      query.limit,
    );
  }

  /**
   * Public feed and search (FR-08): PUBLISHED, not deleted, filtered, sorted (allow-listed),
   * paginated. Two queries for the page (ids, then rows with author/category/tags joined in
   * one statement) plus one for headlines when searching; no per-row queries.
   */
  async listPublished(
    query: PublicArticlesQueryDto,
  ): Promise<ArticleSearchResponse> {
    assertDateRange(query.from, query.to);
    const q = normalizeSearchText(query.q);
    const where = buildArticleFilters({ ...query, q });

    const qb = applyWhere(
      this.articles.createQueryBuilder('a').select('a.id', 'id'),
      where,
    );
    const total = await qb.clone().getCount();

    const spec = sortSpecFor(query.sort, Boolean(q));
    if (spec.select) qb.addSelect(spec.select.expression, spec.select.alias);
    spec.order.forEach(([expression, direction], i) =>
      i === 0
        ? qb.orderBy(expression, direction)
        : qb.addOrderBy(expression, direction),
    );
    const idRows = await qb
      .offset((query.page - 1) * query.limit)
      .limit(query.limit)
      .getRawMany<{ id: string }>();

    const ids = idRows.map((r) => r.id);
    const [rows, headlines] = await Promise.all([
      ids.length
        ? this.articles.find({
            where: { id: In(ids) },
            relations: FULL_RELATIONS,
          })
        : Promise.resolve([] as Article[]),
      q && ids.length
        ? this.loadHeadlines(ids, q)
        : Promise.resolve(new Map<string, string | null>()),
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const data: ArticleListItemDto[] = ids
      .map((id) => byId.get(id))
      .filter((a): a is Article => Boolean(a))
      .map((a) =>
        q
          ? { ...toArticleSummaryDto(a), headline: headlines.get(a.id) ?? null }
          : toArticleSummaryDto(a),
      );

    const page = paginate(data, total, query.page, query.limit);
    return q ? { data, meta: { ...page.meta, query: q } } : page;
  }

  /** One query: a short plain-text snippet per article with « » around matches. */
  private async loadHeadlines(
    ids: string[],
    q: string,
  ): Promise<Map<string, string | null>> {
    const rows: { id: string; headline: string | null }[] =
      await this.dataSource.query(
        `SELECT a.id, ${HEADLINE_SQL} AS headline
           FROM articles a WHERE a.id = ANY($1::uuid[])`,
        [ids, q],
      );
    return new Map(rows.map((r) => [r.id, normalizeHeadline(r.headline)]));
  }

  // --------------------------------------------------------------- helpers

  /**
   * 404 for anyone who may not see the article; 403 for staff who can see it but are not
   * the author (only authors edit content).
   */
  private assertAuthor(
    actor: AuthUser,
    article: Article | null,
  ): asserts article is Article {
    if (!article) throw articleNotFound();
    if (article.authorId === actor.id) return;
    if (actor.role === Role.ADMIN || canViewUnpublished(actor, article)) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'NOT_ARTICLE_AUTHOR',
        'Only the author can change this article.',
      );
    }
    throw articleNotFound();
  }

  private async writeCover(
    actor: AuthUser,
    id: string,
    url: string | null,
  ): Promise<string | null> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Article);
      const article = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      this.assertAuthor(actor, article);
      if (!canAuthorEdit(article.status)) throw articleLocked(article.status);
      const previous = article.coverImageUrl;
      await repo.update({ id }, { coverImageUrl: url });
      await this.activityLogs.record(
        {
          actorId: actor.id,
          action: ActivityAction.ARTICLE_COVER_UPDATED,
          entityType: EntityType.ARTICLE,
          entityId: id,
          metadata: { removed: url === null },
        },
        manager,
      );
      return previous;
    });
  }

  private async assertCategory(
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const exists = await manager
      .getRepository(Category)
      .exists({ where: { id } });
    if (!exists) throw categoryMissing();
  }

  /** Replaces the article's tags (creating new tags on the fly); returns their slugs. */
  private async replaceTags(
    articleId: string,
    tags: readonly NormalizedTag[],
    manager: EntityManager,
  ): Promise<string[]> {
    return this.tagsService.replaceArticleTags(articleId, tags, manager);
  }

  private async currentTagSlugs(
    articleId: string,
    manager: EntityManager,
  ): Promise<string[]> {
    const rows: { slug: string }[] = await manager.query(
      `SELECT t.slug FROM article_tags atg JOIN tags t ON t.id = atg.tag_id
        WHERE atg.article_id = $1 ORDER BY t.slug`,
      [articleId],
    );
    return rows.map((r) => r.slug);
  }

  private afterSave(
    manager: EntityManager,
    article: Article,
    actor: AuthUser,
    reason: ArticleSaveReason,
    tagSlugs: string[],
  ): Promise<void> {
    return this.saveHook.afterSave({
      manager,
      article,
      actorId: actor.id,
      reason,
      tagSlugs,
    });
  }

  private load(id: string): Promise<Article | null> {
    return this.articles.findOne({ where: { id }, relations: FULL_RELATIONS });
  }

  private async loadOrFail(id: string): Promise<Article> {
    const article = await this.load(id);
    if (!article) throw articleNotFound();
    return article;
  }
}
