import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M5 schema (docs/03-database.md §2–4: comments, notifications, article_likes):
 *
 * - enums `comment_type` (PUBLIC | EDITORIAL) and `comment_state` (VISIBLE | HIDDEN | DELETED);
 * - `comments`: plain-text body (CHECK non-empty after trim, ≤ 2000 chars), one level of
 *   replies through `parent_id`. A trigger enforces the reply rules the service also checks:
 *   the parent must be a top-level comment of the same article and the same type;
 * - `notifications`: bell items (`type` is varchar(40), see docs/03);
 * - `article_likes`: PK (article_id, user_id), so a user can like an article once.
 *
 * `articles.like_count` / `comment_count` (with CHECK ≥ 0) already exist since M2.
 */
export class CommentsNotificationsLikes1797465600000 implements MigrationInterface {
  name = 'CommentsNotificationsLikes1797465600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "comment_type" AS ENUM ('PUBLIC', 'EDITORIAL')`,
    );
    await queryRunner.query(
      `CREATE TYPE "comment_state" AS ENUM ('VISIBLE', 'HIDDEN', 'DELETED')`,
    );

    await queryRunner.query(`
      CREATE TABLE "comments" (
        "id"           uuid            NOT NULL DEFAULT gen_random_uuid(),
        "article_id"   uuid            NOT NULL,
        "author_id"    uuid            NOT NULL,
        "parent_id"    uuid,
        "type"         "comment_type"  NOT NULL DEFAULT 'PUBLIC',
        "body"         varchar(2000)   NOT NULL,
        "state"        "comment_state" NOT NULL DEFAULT 'VISIBLE',
        "moderated_by" uuid,
        "moderated_at" timestamptz,
        "created_at"   timestamptz     NOT NULL DEFAULT now(),
        "updated_at"   timestamptz     NOT NULL DEFAULT now(),
        CONSTRAINT "pk_comments" PRIMARY KEY ("id"),
        CONSTRAINT "fk_comments_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_comments_author" FOREIGN KEY ("author_id")
          REFERENCES "users" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_comments_parent" FOREIGN KEY ("parent_id")
          REFERENCES "comments" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_comments_moderated_by" FOREIGN KEY ("moderated_by")
          REFERENCES "users" ("id") ON DELETE SET NULL,
        CONSTRAINT "chk_comments_body" CHECK (
          length(btrim("body")) > 0 AND char_length("body") <= 2000
        ),
        CONSTRAINT "chk_comments_not_own_parent" CHECK ("parent_id" IS NULL OR "parent_id" <> "id"),
        CONSTRAINT "chk_comments_moderation" CHECK (("moderated_by" IS NULL) OR ("moderated_at" IS NOT NULL))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_comments_article" ON "comments" ("article_id", "created_at" DESC)`,
    );
    // Replies of a page of top-level comments, oldest first.
    await queryRunner.query(
      `CREATE INDEX "idx_comments_parent" ON "comments" ("parent_id", "created_at") WHERE "parent_id" IS NOT NULL`,
    );
    // Moderation queue: recent public comments.
    await queryRunner.query(
      `CREATE INDEX "idx_comments_public_recent" ON "comments" ("created_at" DESC) WHERE "type" = 'PUBLIC'`,
    );

    await queryRunner.query(`
      CREATE FUNCTION "check_comment_parent"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        p RECORD;
      BEGIN
        IF NEW."parent_id" IS NULL THEN
          RETURN NEW;
        END IF;
        SELECT "article_id", "parent_id", "type" INTO p FROM "comments" WHERE "id" = NEW."parent_id";
        IF NOT FOUND THEN
          RETURN NEW; -- the foreign key reports a missing parent
        END IF;
        IF p."parent_id" IS NOT NULL OR p."article_id" <> NEW."article_id" OR p."type" <> NEW."type" THEN
          RAISE EXCEPTION 'comments: a reply must answer a top-level comment of the same article and type'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER "trg_comments_parent"
        BEFORE INSERT OR UPDATE OF "parent_id", "article_id", "type" ON "comments"
        FOR EACH ROW EXECUTE FUNCTION "check_comment_parent"()
    `);

    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id"           uuid         NOT NULL DEFAULT gen_random_uuid(),
        "recipient_id" uuid         NOT NULL,
        "type"         varchar(40)  NOT NULL,
        "title"        varchar(140) NOT NULL,
        "link"         varchar(255),
        "article_id"   uuid,
        "read_at"      timestamptz,
        "created_at"   timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT "pk_notifications" PRIMARY KEY ("id"),
        CONSTRAINT "fk_notifications_recipient" FOREIGN KEY ("recipient_id")
          REFERENCES "users" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_notifications_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE,
        CONSTRAINT "chk_notifications_title" CHECK (length(btrim("title")) > 0)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_notifications_unread" ON "notifications" ("recipient_id", "created_at" DESC) WHERE "read_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_notifications_recipient" ON "notifications" ("recipient_id", "created_at" DESC)`,
    );

    await queryRunner.query(`
      CREATE TABLE "article_likes" (
        "article_id" uuid        NOT NULL,
        "user_id"    uuid        NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_article_likes" PRIMARY KEY ("article_id", "user_id"),
        CONSTRAINT "fk_article_likes_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_article_likes_user" FOREIGN KEY ("user_id")
          REFERENCES "users" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_article_likes_user" ON "article_likes" ("user_id", "created_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "article_likes"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "notifications"`);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_comments_parent" ON "comments"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "comments"`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS "check_comment_parent"()`);
    await queryRunner.query(`DROP TYPE IF EXISTS "comment_state"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "comment_type"`);
  }
}
