import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M8 analytics (docs/03 `article_views`, FR-10):
 *
 * - `article_views`: one row per counted view (de-duplicated per viewer/visitor and article
 *   in a 30-minute window by the API). `viewer_id` for logged-in readers, `visitor_key` (an
 *   HMAC of the anonymous `sid_v` cookie, never the raw cookie or an IP) for visitors; never
 *   both. `viewer_id` is SET NULL when a user is deleted, so the view still counts.
 * - `idx_views_article_time` (article_id, viewed_at): per-article series and the dedupe check.
 * - `idx_views_viewed_at` (viewed_at): platform-wide views per week (admin dashboard).
 */
export class ArticleViews1797724800000 implements MigrationInterface {
  name = 'ArticleViews1797724800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "article_views" (
        "id"          bigserial    NOT NULL,
        "article_id"  uuid         NOT NULL,
        "viewer_id"   uuid,
        "visitor_key" varchar(64),
        "viewed_at"   timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT "pk_article_views" PRIMARY KEY ("id"),
        CONSTRAINT "fk_article_views_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_article_views_viewer" FOREIGN KEY ("viewer_id")
          REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_article_views_one_identity"
          CHECK ("viewer_id" IS NULL OR "visitor_key" IS NULL)
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_views_article_time" ON "article_views" ("article_id", "viewed_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_views_viewed_at" ON "article_views" ("viewed_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_views_viewed_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_views_article_time"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "article_views"`);
  }
}
