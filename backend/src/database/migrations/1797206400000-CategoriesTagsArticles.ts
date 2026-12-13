import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M2 schema: article_status enum, categories, tags, articles, article_tags and their indexes
 * (docs/03-database.md §2–4). article_versions arrives with M4.
 */
export class CategoriesTagsArticles1797206400000 implements MigrationInterface {
  name = 'CategoriesTagsArticles1797206400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "article_status" AS ENUM ('DRAFT', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'REJECTED')`,
    );

    await queryRunner.query(`
      CREATE TABLE "categories" (
        "id"          uuid         NOT NULL DEFAULT gen_random_uuid(),
        "name"        varchar(60)  NOT NULL,
        "slug"        varchar(70)  NOT NULL,
        "description" varchar(300),
        "ai_label"    varchar(60),
        "created_at"  timestamptz  NOT NULL DEFAULT now(),
        "updated_at"  timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT "pk_categories" PRIMARY KEY ("id"),
        CONSTRAINT "uq_categories_name" UNIQUE ("name"),
        CONSTRAINT "uq_categories_slug" UNIQUE ("slug")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "tags" (
        "id"         uuid        NOT NULL DEFAULT gen_random_uuid(),
        "name"       varchar(40) NOT NULL,
        "slug"       varchar(50) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_tags" PRIMARY KEY ("id"),
        CONSTRAINT "uq_tags_slug" UNIQUE ("slug")
      )
    `);
    // Prefix search for the tag input (`slug LIKE 'abc%'`) regardless of collation.
    await queryRunner.query(
      `CREATE INDEX "idx_tags_slug_prefix" ON "tags" ("slug" varchar_pattern_ops)`,
    );

    await queryRunner.query(`
      CREATE TABLE "articles" (
        "id"              uuid             NOT NULL DEFAULT gen_random_uuid(),
        "author_id"       uuid             NOT NULL,
        "category_id"     uuid,
        "title"           varchar(150)     NOT NULL,
        "slug"            varchar(180),
        "excerpt"         varchar(300),
        "body_html"       text             NOT NULL DEFAULT '',
        "body_text"       text             NOT NULL DEFAULT '',
        "cover_image_url" varchar(255),
        "status"          "article_status" NOT NULL DEFAULT 'DRAFT',
        "reading_minutes" smallint         NOT NULL DEFAULT 0,
        "current_version" integer          NOT NULL DEFAULT 0,
        "view_count"      integer          NOT NULL DEFAULT 0,
        "like_count"      integer          NOT NULL DEFAULT 0,
        "comment_count"   integer          NOT NULL DEFAULT 0,
        "search_vector"   tsvector GENERATED ALWAYS AS (
            setweight(to_tsvector('english', "title"), 'A')
         || setweight(to_tsvector('english', coalesce("excerpt", '')), 'B')
         || setweight(to_tsvector('english', "body_text"), 'C')
        ) STORED,
        "submitted_at"    timestamptz,
        "approved_at"     timestamptz,
        "published_at"    timestamptz,
        "published_by"    uuid,
        "deleted_at"      timestamptz,
        "created_at"      timestamptz      NOT NULL DEFAULT now(),
        "updated_at"      timestamptz      NOT NULL DEFAULT now(),
        CONSTRAINT "pk_articles" PRIMARY KEY ("id"),
        CONSTRAINT "uq_articles_slug" UNIQUE ("slug"),
        CONSTRAINT "fk_articles_author" FOREIGN KEY ("author_id")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_articles_category" FOREIGN KEY ("category_id")
          REFERENCES "categories" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_articles_published_by" FOREIGN KEY ("published_by")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_articles_reading_minutes" CHECK ("reading_minutes" >= 0),
        CONSTRAINT "chk_articles_current_version" CHECK ("current_version" >= 0),
        CONSTRAINT "chk_articles_view_count" CHECK ("view_count" >= 0),
        CONSTRAINT "chk_articles_like_count" CHECK ("like_count" >= 0),
        CONSTRAINT "chk_articles_comment_count" CHECK ("comment_count" >= 0),
        CONSTRAINT "chk_articles_published_fields" CHECK (
          "status" <> 'PUBLISHED'
          OR ("published_at" IS NOT NULL AND "slug" IS NOT NULL AND "category_id" IS NOT NULL)
        ),
        CONSTRAINT "chk_articles_category_after_draft" CHECK (
          "status" NOT IN ('UNDER_REVIEW', 'APPROVED', 'PUBLISHED') OR "category_id" IS NOT NULL
        )
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "article_tags" (
        "article_id" uuid NOT NULL,
        "tag_id"     uuid NOT NULL,
        CONSTRAINT "pk_article_tags" PRIMARY KEY ("article_id", "tag_id"),
        CONSTRAINT "fk_article_tags_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_article_tags_tag" FOREIGN KEY ("tag_id")
          REFERENCES "tags" ("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "idx_articles_status_published" ON "articles" ("status", "published_at" DESC) WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_articles_author" ON "articles" ("author_id", "updated_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_articles_category" ON "articles" ("category_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_articles_search" ON "articles" USING GIN ("search_vector")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_article_tags_tag" ON "article_tags" ("tag_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_article_tags_tag"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_articles_search"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_articles_category"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_articles_author"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_articles_status_published"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "article_tags"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "articles"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tags_slug_prefix"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tags"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "categories"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "article_status"`);
  }
}
