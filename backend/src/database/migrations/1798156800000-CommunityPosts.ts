import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Community posts and their comments (docs/03-database.md community_posts). Additive only.
 *
 * `comment_state` belongs to the article comments migration, so `down` must leave it alone.
 * Both tables hang off `communities`; nothing here points at articles or article comments.
 */
export class CommunityPosts1798156800000 implements MigrationInterface {
  name = 'CommunityPosts1798156800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "community_posts" (
        "id"               uuid            NOT NULL DEFAULT gen_random_uuid(),
        "community_id"     uuid            NOT NULL,
        "author_id"        uuid            NOT NULL,
        "title"            varchar(150)    NOT NULL,
        "body"             varchar(5000)   NOT NULL,
        "state"            "comment_state" NOT NULL DEFAULT 'VISIBLE',
        "comment_count"    integer         NOT NULL DEFAULT 0,
        "search_vector"    tsvector GENERATED ALWAYS AS (
            setweight(to_tsvector('english', "title"), 'A')
         || setweight(to_tsvector('english', "body"), 'B')
        ) STORED,
        "moderated_by"     uuid,
        "moderated_at"     timestamptz,
        "last_activity_at" timestamptz     NOT NULL DEFAULT now(),
        "edited_at"        timestamptz,
        "created_at"       timestamptz     NOT NULL DEFAULT now(),
        CONSTRAINT "pk_community_posts" PRIMARY KEY ("id"),
        CONSTRAINT "fk_community_posts_community" FOREIGN KEY ("community_id")
          REFERENCES "communities" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_community_posts_author" FOREIGN KEY ("author_id")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_community_posts_moderated_by" FOREIGN KEY ("moderated_by")
          REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "ck_community_posts_text" CHECK (
          length(btrim("title")) > 0 AND length(btrim("body")) > 0
        ),
        CONSTRAINT "ck_community_posts_comment_count" CHECK ("comment_count" >= 0)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_community_posts_newest" ON "community_posts" ("community_id", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_community_posts_active" ON "community_posts" ("community_id", "last_activity_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_community_posts_search" ON "community_posts" USING GIN ("search_vector")`,
    );

    await queryRunner.query(`
      CREATE TABLE "community_comments" (
        "id"           uuid            NOT NULL DEFAULT gen_random_uuid(),
        "post_id"      uuid            NOT NULL,
        "author_id"    uuid            NOT NULL,
        "parent_id"    uuid,
        "body"         varchar(2000)   NOT NULL,
        "state"        "comment_state" NOT NULL DEFAULT 'VISIBLE',
        "moderated_by" uuid,
        "moderated_at" timestamptz,
        "edited_at"    timestamptz,
        "created_at"   timestamptz     NOT NULL DEFAULT now(),
        CONSTRAINT "pk_community_comments" PRIMARY KEY ("id"),
        CONSTRAINT "fk_community_comments_post" FOREIGN KEY ("post_id")
          REFERENCES "community_posts" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_community_comments_author" FOREIGN KEY ("author_id")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_community_comments_parent" FOREIGN KEY ("parent_id")
          REFERENCES "community_comments" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_community_comments_moderated_by" FOREIGN KEY ("moderated_by")
          REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "ck_community_comments_body" CHECK (length(btrim("body")) > 0)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_community_comments_post" ON "community_comments" ("post_id", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_community_comments_parent" ON "community_comments" ("parent_id", "created_at") WHERE "parent_id" IS NOT NULL`,
    );

    // Same rule as article comments: one level of replies, inside one post.
    await queryRunner.query(`
      CREATE FUNCTION "check_community_comment_parent"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        p RECORD;
      BEGIN
        IF NEW."parent_id" IS NULL THEN
          RETURN NEW;
        END IF;
        SELECT "post_id", "parent_id" INTO p FROM "community_comments" WHERE "id" = NEW."parent_id";
        IF NOT FOUND THEN
          RETURN NEW; -- the foreign key reports a missing parent
        END IF;
        IF p."parent_id" IS NOT NULL OR p."post_id" <> NEW."post_id" THEN
          RAISE EXCEPTION 'community_comments: a reply must answer a top-level comment of the same post'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_community_comments_parent"
        BEFORE INSERT OR UPDATE OF "parent_id", "post_id" ON "community_comments"
        FOR EACH ROW EXECUTE FUNCTION "check_community_comment_parent"()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "community_comments"`);
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS "check_community_comment_parent"()`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "community_posts"`);
    // The counter belongs to C1's table; without posts it has to be zero again.
    await queryRunner.query(`UPDATE "communities" SET "post_count" = 0`);
  }
}
