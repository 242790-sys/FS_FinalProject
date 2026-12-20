import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { articleNotFound } from '../articles/article-rules';
import {
  ArticleSummaryDto,
  toArticleSummaryDto,
} from '../articles/dto/article.dto';
import { Article } from '../articles/entities/article.entity';
import { ArticleBookmark } from './entities/article-bookmark.entity';

/**
 * Saved stories (docs/04 §4). Every query is scoped to the caller, so nobody can read or
 * change another user's list. Both writes are idempotent.
 */
@Injectable()
export class BookmarksService {
  constructor(
    @InjectRepository(ArticleBookmark)
    private readonly bookmarks: Repository<ArticleBookmark>,
    @InjectRepository(Article) private readonly articles: Repository<Article>,
  ) {}

  /** PUBLISHED, non-deleted articles only, else 404. */
  async save(actor: AuthUser, articleId: string): Promise<void> {
    const published = await this.articles.existsBy({
      id: articleId,
      status: ArticleStatus.PUBLISHED,
    });
    if (!published) throw articleNotFound();
    await this.bookmarks
      .createQueryBuilder()
      .insert()
      .values({ userId: actor.id, articleId })
      .orIgnore()
      .execute();
  }

  /** No article check: removing a bookmark must work even after the article is gone. */
  async remove(actor: AuthUser, articleId: string): Promise<void> {
    await this.bookmarks.delete({ userId: actor.id, articleId });
  }

  /** Whether `userId` saved the article (for `savedByMe`). */
  isSaved(articleId: string, userId: string): Promise<boolean> {
    return this.bookmarks.existsBy({ articleId, userId });
  }

  /** The caller's saved stories, last saved first; deleted articles are left out. */
  async listMine(
    actor: AuthUser,
    query: PaginationQueryDto,
  ): Promise<PaginatedResponse<ArticleSummaryDto>> {
    const qb = this.bookmarks
      .createQueryBuilder('b')
      .innerJoin(
        Article,
        'a',
        'a.id = b.article_id AND a.status = :status AND a.deleted_at IS NULL',
        { status: ArticleStatus.PUBLISHED },
      )
      .where('b.user_id = :userId', { userId: actor.id });
    const [total, saved] = await Promise.all([
      qb.clone().getCount(),
      qb
        .clone()
        .select('b.article_id', 'id')
        .orderBy('b.created_at', 'DESC')
        .addOrderBy('b.article_id', 'ASC')
        .offset(query.skip)
        .limit(query.limit)
        .getRawMany<{ id: string }>(),
    ]);
    const rows = saved.length
      ? await this.articles.find({
          where: { id: In(saved.map((s) => s.id)) },
          relations: { author: true, category: true, tags: true },
        })
      : [];
    const byId = new Map(rows.map((a) => [a.id, a]));
    const data = saved
      .map((s) => byId.get(s.id))
      .filter((a): a is Article => Boolean(a))
      .map(toArticleSummaryDto);
    return paginate(data, total, query.page, query.limit);
  }
}
