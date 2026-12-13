import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fix for the M4 append-only trigger function shared by `article_versions` and
 * `article_reviews`: PL/pgSQL does not short-circuit `AND`, so the `OLD."category_id"` test
 * was evaluated for `article_reviews` rows too and failed with `record "old" has no field
 * "category_id"` instead of the intended `append-only` error. The table check is now a
 * separate, outer IF. Behaviour is otherwise unchanged.
 */
export class FixAppendOnlyTrigger1797724900000 implements MigrationInterface {
  name = 'FixAppendOnlyTrigger1797724900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "forbid_append_only_change"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE'
           AND NOT EXISTS (SELECT 1 FROM "articles" WHERE "id" = OLD."article_id") THEN
          RETURN OLD; -- ON DELETE CASCADE from a hard-deleted article
        END IF;
        IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'article_versions' THEN
          IF OLD."category_id" IS NOT NULL AND NEW."category_id" IS NULL
             AND NOT EXISTS (SELECT 1 FROM "categories" WHERE "id" = OLD."category_id")
             AND (to_jsonb(NEW) - 'category_id') = (to_jsonb(OLD) - 'category_id') THEN
            RETURN NEW; -- ON DELETE SET NULL from a deleted category
          END IF;
        END IF;
        RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
          USING ERRCODE = 'restrict_violation';
      END;
      $$
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Restore the M4 definition.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "forbid_append_only_change"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE'
           AND NOT EXISTS (SELECT 1 FROM "articles" WHERE "id" = OLD."article_id") THEN
          RETURN OLD;
        END IF;
        IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'article_versions'
           AND OLD."category_id" IS NOT NULL AND NEW."category_id" IS NULL
           AND NOT EXISTS (SELECT 1 FROM "categories" WHERE "id" = OLD."category_id")
           AND (to_jsonb(NEW) - 'category_id') = (to_jsonb(OLD) - 'category_id') THEN
          RETURN NEW;
        END IF;
        RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
          USING ERRCODE = 'restrict_violation';
      END;
      $$
    `);
  }
}
