import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M4 schema (docs/03-database.md §3 article_versions, NFR-08):
 *
 * - `article_versions`: append-only content snapshots, UNIQUE (article_id, version_number).
 * - Append-only guard on `article_versions` and `article_reviews`: a BEFORE UPDATE OR DELETE
 *   row trigger raises, so history cannot be rewritten even by a buggy query. Two narrow
 *   exceptions keep the declared foreign-key actions working:
 *     * DELETE when the parent article row is already gone (ON DELETE CASCADE from a hard
 *       article delete; the app only soft-deletes, so this is for manual maintenance);
 *     * on article_versions, an UPDATE that only sets `category_id` to NULL because that
 *       category no longer exists (ON DELETE SET NULL when an admin deletes a category that
 *       an old version still points at).
 *   Row triggers do not fire on TRUNCATE, so the e2e reset keeps working.
 */
export class ArticleVersions1797379200000 implements MigrationInterface {
  name = 'ArticleVersions1797379200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "article_versions" (
        "id"             uuid             NOT NULL DEFAULT gen_random_uuid(),
        "article_id"     uuid             NOT NULL,
        "version_number" integer          NOT NULL,
        "title"          varchar(150)     NOT NULL,
        "excerpt"        varchar(300),
        "body_html"      text             NOT NULL DEFAULT '',
        "category_id"    uuid,
        "tag_slugs"      text[]           NOT NULL DEFAULT '{}',
        "status_at_save" "article_status" NOT NULL,
        "reason"         varchar(40)      NOT NULL,
        "restored_from"  integer,
        "created_by"     uuid             NOT NULL,
        "created_at"     timestamptz      NOT NULL DEFAULT now(),
        CONSTRAINT "pk_article_versions" PRIMARY KEY ("id"),
        CONSTRAINT "uq_article_versions_number" UNIQUE ("article_id", "version_number"),
        CONSTRAINT "fk_article_versions_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_article_versions_category" FOREIGN KEY ("category_id")
          REFERENCES "categories" ("id") ON DELETE SET NULL,
        CONSTRAINT "fk_article_versions_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_article_versions_number" CHECK ("version_number" >= 1),
        CONSTRAINT "chk_article_versions_reason" CHECK (
          "reason" IN ('SAVE', 'SUBMIT', 'RESTORE', 'PUBLISH')
        ),
        CONSTRAINT "chk_article_versions_restored_from" CHECK (
          ("reason" = 'RESTORE') = ("restored_from" IS NOT NULL)
          AND ("restored_from" IS NULL OR ("restored_from" >= 1 AND "restored_from" < "version_number"))
        )
      )
    `);
    // The UNIQUE constraint's index (article_id, version_number) serves "newest first" lists
    // and "latest version" lookups (backward index scan).

    await queryRunner.query(`
      CREATE FUNCTION "forbid_append_only_change"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE'
           AND NOT EXISTS (SELECT 1 FROM "articles" WHERE "id" = OLD."article_id") THEN
          RETURN OLD; -- ON DELETE CASCADE from a hard-deleted article
        END IF;
        IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'article_versions'
           AND OLD."category_id" IS NOT NULL AND NEW."category_id" IS NULL
           AND NOT EXISTS (SELECT 1 FROM "categories" WHERE "id" = OLD."category_id")
           AND (to_jsonb(NEW) - 'category_id') = (to_jsonb(OLD) - 'category_id') THEN
          RETURN NEW; -- ON DELETE SET NULL from a deleted category
        END IF;
        RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
          USING ERRCODE = 'restrict_violation';
      END;
      $$
    `);
    for (const table of ['article_versions', 'article_reviews']) {
      await queryRunner.query(
        `CREATE TRIGGER "trg_${table}_append_only"
           BEFORE UPDATE OR DELETE ON "${table}"
           FOR EACH ROW EXECUTE FUNCTION "forbid_append_only_change"()`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['article_reviews', 'article_versions']) {
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS "trg_${table}_append_only" ON "${table}"`,
      );
    }
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS "forbid_append_only_change"()`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "article_versions"`);
  }
}
