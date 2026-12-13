import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M3 schema: review_decision enum and the append-only article_reviews table
 * (docs/03-database.md §2–4). One row per editorial decision.
 */
export class ArticleReviews1797292800000 implements MigrationInterface {
  name = 'ArticleReviews1797292800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "review_decision" AS ENUM ('APPROVED', 'CHANGES_REQUESTED', 'REJECTED')`,
    );
    await queryRunner.query(`
      CREATE TABLE "article_reviews" (
        "id"             uuid              NOT NULL DEFAULT gen_random_uuid(),
        "article_id"     uuid              NOT NULL,
        "reviewer_id"    uuid              NOT NULL,
        "version_number" integer           NOT NULL,
        "decision"       "review_decision" NOT NULL,
        "feedback"       text,
        "created_at"     timestamptz       NOT NULL DEFAULT now(),
        CONSTRAINT "pk_article_reviews" PRIMARY KEY ("id"),
        CONSTRAINT "fk_article_reviews_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_article_reviews_reviewer" FOREIGN KEY ("reviewer_id")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_article_reviews_version" CHECK ("version_number" >= 0),
        CONSTRAINT "chk_article_reviews_feedback" CHECK (
          "decision" = 'APPROVED' OR length(trim(coalesce("feedback", ''))) > 0
        )
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_reviews_article" ON "article_reviews" ("article_id", "created_at" DESC)`,
    );
    // Review-queue lookups of "who started reviewing" (activity_logs, action REVIEW_STARTED).
    await queryRunner.query(
      `CREATE INDEX "idx_activity_entity_action" ON "activity_logs" ("entity_id", "action", "created_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_activity_entity_action"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_reviews_article"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "article_reviews"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "review_decision"`);
  }
}
