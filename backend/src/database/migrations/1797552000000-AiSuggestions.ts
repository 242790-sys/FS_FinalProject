import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M6 schema (docs/03-database.md ai_suggestions, docs/06-ai-component.md):
 *
 * - `ai_suggestions`: one row per classification (writer's "Suggest" click or the automatic
 *   classification on submit). `suggested_category` is the raw model label (a category may
 *   not map to it); `accepted_*` stay NULL until the writer acts; `final_category_label` is
 *   the ai_label of the article's category at submit, the ground truth for live evaluation.
 * - `idx_ai_suggestions_article` (article_id, created_at DESC): "latest suggestion for an
 *   article" and the submit-time back-fill.
 */
export class AiSuggestions1797552000000 implements MigrationInterface {
  name = 'AiSuggestions1797552000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "ai_suggestions" (
        "id"                     uuid          NOT NULL DEFAULT gen_random_uuid(),
        "article_id"             uuid          NOT NULL,
        "requested_by"           uuid          NOT NULL,
        "model_version"          varchar(40)   NOT NULL,
        "suggested_category"     varchar(60)   NOT NULL,
        "category_confidence"    numeric(4,3)  NOT NULL DEFAULT 0,
        "alternative_categories" jsonb         NOT NULL DEFAULT '[]'::jsonb,
        "suggested_tags"         text[]        NOT NULL DEFAULT '{}',
        "accepted_category"      boolean,
        "accepted_tags"          text[],
        "final_category_label"   varchar(60),
        "created_at"             timestamptz   NOT NULL DEFAULT now(),
        CONSTRAINT "pk_ai_suggestions" PRIMARY KEY ("id"),
        CONSTRAINT "fk_ai_suggestions_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_ai_suggestions_requested_by" FOREIGN KEY ("requested_by")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_ai_suggestions_confidence" CHECK (
          "category_confidence" >= 0 AND "category_confidence" <= 1
        ),
        CONSTRAINT "chk_ai_suggestions_alternatives" CHECK (
          jsonb_typeof("alternative_categories") = 'array'
        )
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_ai_suggestions_article" ON "ai_suggestions" ("article_id", "created_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_ai_suggestions_article"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "ai_suggestions"`);
  }
}
