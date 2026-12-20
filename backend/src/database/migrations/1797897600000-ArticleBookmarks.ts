import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Saved stories (docs/03-database.md article_bookmarks). PK (user_id, article_id): a user
 * saves an article at most once, and lookups by user use the key. Additive only.
 */
export class ArticleBookmarks1797897600000 implements MigrationInterface {
  name = 'ArticleBookmarks1797897600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "article_bookmarks" (
        "user_id"    uuid        NOT NULL,
        "article_id" uuid        NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_article_bookmarks" PRIMARY KEY ("user_id", "article_id"),
        CONSTRAINT "fk_article_bookmarks_user" FOREIGN KEY ("user_id")
          REFERENCES "users" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_article_bookmarks_article" FOREIGN KEY ("article_id")
          REFERENCES "articles" ("id") ON DELETE CASCADE
      )
    `);
    // The Library page: one user's saved stories, newest first.
    await queryRunner.query(
      `CREATE INDEX "idx_article_bookmarks_user_recent" ON "article_bookmarks" ("user_id", "created_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "article_bookmarks"`);
  }
}
