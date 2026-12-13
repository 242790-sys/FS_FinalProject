import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M7 search and discovery indexes (NFR-01):
 *
 * - `idx_article_tags_tag_article` (tag_id, article_id) replaces `idx_article_tags_tag`
 *   (tag_id): same prefix, but tag filters and tag facets can now read article ids from the
 *   index alone. The PK (article_id, tag_id) still serves "tags of these articles".
 * - `idx_articles_author_published` (author_id, published_at DESC) for published, live rows:
 *   the `author=` filter, author profile counts and the author autocomplete.
 * - `idx_articles_category_published` (category_id, published_at DESC) for published, live
 *   rows: the category tab and `category=` filter, already in feed order.
 */
export class SearchIndexes1797638400000 implements MigrationInterface {
  name = 'SearchIndexes1797638400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "idx_article_tags_tag_article" ON "article_tags" ("tag_id", "article_id")`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_article_tags_tag"`);
    await queryRunner.query(
      `CREATE INDEX "idx_articles_author_published" ON "articles" ("author_id", "published_at" DESC)
         WHERE "status" = 'PUBLISHED' AND "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_articles_category_published" ON "articles" ("category_id", "published_at" DESC)
         WHERE "status" = 'PUBLISHED' AND "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_articles_category_published"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_articles_author_published"`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_article_tags_tag" ON "article_tags" ("tag_id")`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_article_tags_tag_article"`,
    );
  }
}
