import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional article summaries for editors (docs/03-database.md ai_summaries). One row per
 * summary a model wrote: shown again instead of asking twice, and counted for the daily
 * limits. `content_hash` tells whether the story has changed since. Additive only.
 */
export class AiSummaries1797984000000 implements MigrationInterface {
  name = 'AiSummaries1797984000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "ai_summaries" (
        "id"           uuid         NOT NULL DEFAULT gen_random_uuid(),
        "article_id"   uuid         NOT NULL,
        "requested_by" uuid         NOT NULL,
        "model"        varchar(80)  NOT NULL,
        "content_hash" char(64)     NOT NULL,
        "summary"      text         NOT NULL,
        "key_points"   text[]       NOT NULL,
        "truncated"    boolean      NOT NULL DEFAULT false,
        "created_at"   timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT "pk_ai_summaries" PRIMARY KEY ("id"),
        CONSTRAINT "fk_ai_summaries_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_ai_summaries_requested_by" FOREIGN KEY ("requested_by")
          REFERENCES "users" ("id") ON DELETE RESTRICT
      )
    `);
    // The latest summary of one story.
    await queryRunner.query(
      `CREATE INDEX "idx_ai_summaries_article" ON "ai_summaries" ("article_id", "created_at" DESC)`,
    );
    // Daily limits: everything written in the last 24 hours.
    await queryRunner.query(
      `CREATE INDEX "idx_ai_summaries_recent" ON "ai_summaries" ("created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "ai_summaries"`);
  }
}
