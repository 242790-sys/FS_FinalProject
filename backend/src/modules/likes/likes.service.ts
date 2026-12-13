import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { articleNotFound } from '../articles/article-rules';

/**
 * Likes (docs/04 §4). Idempotent: the PK (article_id, user_id) decides whether anything
 * changed, and like_count moves only when a row was inserted/deleted, in the same
 * transaction (docs/03 §5). Raw SQL so articles.updated_at is not touched.
 */
@Injectable()
export class LikesService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  like(actor: AuthUser, articleId: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      await this.assertPublished(manager, articleId);
      const inserted: unknown[] = await manager.query(
        `INSERT INTO article_likes (article_id, user_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING RETURNING article_id`,
        [articleId, actor.id],
      );
      if (inserted.length) {
        await manager.query(
          `UPDATE articles SET like_count = like_count + 1 WHERE id = $1`,
          [articleId],
        );
      }
    });
  }

  unlike(actor: AuthUser, articleId: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      await this.assertPublished(manager, articleId);
      // One statement: TypeORM returns `[rows, rowCount]` for DELETE … RETURNING, so
      // reading `.length` of the result would always be 2. The CTE decrements only when a
      // row was actually deleted.
      await manager.query(
        `WITH removed AS (
           DELETE FROM article_likes WHERE article_id = $1 AND user_id = $2
           RETURNING article_id
         )
         UPDATE articles SET like_count = like_count - 1
          WHERE id = $1 AND EXISTS (SELECT 1 FROM removed)`,
        [articleId, actor.id],
      );
    });
  }

  /** Whether `userId` likes the article (for `likedByMe`). */
  async isLiked(articleId: string, userId: string): Promise<boolean> {
    const rows: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM article_likes WHERE article_id = $1 AND user_id = $2`,
      [articleId, userId],
    );
    return rows.length > 0;
  }

  /**
   * PUBLISHED, non-deleted article, else 404. Deliberately no row lock: concurrent likes by
   * the same user serialise on the article_likes PK instead (the loser's ON CONFLICT does
   * nothing), and a FOR SHARE lock here would deadlock with the like_count UPDATE.
   */
  private async assertPublished(
    manager: EntityManager,
    articleId: string,
  ): Promise<void> {
    const rows: unknown[] = await manager.query(
      `SELECT id FROM articles
        WHERE id = $1 AND status = $2 AND deleted_at IS NULL`,
      [articleId, ArticleStatus.PUBLISHED],
    );
    if (!rows.length) throw articleNotFound();
  }
}
