import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Topic-based communities and their members (docs/03-database.md communities). Additive only.
 *
 * Deleting a community can only ever remove its own member rows: nothing outside these two
 * tables points at `communities`, and the keys to users and categories point the other way.
 */
export class Communities1798070400000 implements MigrationInterface {
  name = 'Communities1798070400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "community_visibility" AS ENUM ('PUBLIC', 'PRIVATE')`,
    );
    // Declared most senior first: member lists sort by this order.
    await queryRunner.query(
      `CREATE TYPE "community_role" AS ENUM ('ADMINISTRATOR', 'MODERATOR', 'MEMBER')`,
    );
    await queryRunner.query(
      `CREATE TYPE "community_member_status" AS ENUM ('ACTIVE', 'PENDING', 'BLOCKED')`,
    );

    await queryRunner.query(`
      CREATE TABLE "communities" (
        "id"           uuid                   NOT NULL DEFAULT gen_random_uuid(),
        "name"         varchar(80)            NOT NULL,
        "slug"         varchar(90)            NOT NULL,
        "description"  varchar(500)           NOT NULL,
        "category_id"  uuid                   NOT NULL,
        "visibility"   "community_visibility" NOT NULL DEFAULT 'PUBLIC',
        "created_by"   uuid                   NOT NULL,
        "member_count" integer                NOT NULL DEFAULT 0,
        "post_count"   integer                NOT NULL DEFAULT 0,
        "archived_at"  timestamptz,
        "created_at"   timestamptz            NOT NULL DEFAULT now(),
        "updated_at"   timestamptz            NOT NULL DEFAULT now(),
        CONSTRAINT "pk_communities" PRIMARY KEY ("id"),
        CONSTRAINT "uq_communities_slug" UNIQUE ("slug"),
        CONSTRAINT "ck_communities_counts" CHECK ("member_count" >= 0 AND "post_count" >= 0),
        CONSTRAINT "fk_communities_category" FOREIGN KEY ("category_id")
          REFERENCES "categories" ("id") ON DELETE RESTRICT,
        CONSTRAINT "fk_communities_created_by" FOREIGN KEY ("created_by")
          REFERENCES "users" ("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_communities_name" ON "communities" (LOWER("name"))`,
    );
    // The topic filter, and the check before a category is deleted.
    await queryRunner.query(
      `CREATE INDEX "idx_communities_category" ON "communities" ("category_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "community_members" (
        "community_id" uuid                      NOT NULL,
        "user_id"      uuid                      NOT NULL,
        "role"         "community_role"          NOT NULL DEFAULT 'MEMBER',
        "status"       "community_member_status" NOT NULL DEFAULT 'ACTIVE',
        "created_at"   timestamptz               NOT NULL DEFAULT now(),
        CONSTRAINT "pk_community_members" PRIMARY KEY ("community_id", "user_id"),
        CONSTRAINT "ck_community_members_role" CHECK ("role" = 'MEMBER' OR "status" = 'ACTIVE'),
        CONSTRAINT "fk_community_members_community" FOREIGN KEY ("community_id")
          REFERENCES "communities" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_community_members_user" FOREIGN KEY ("user_id")
          REFERENCES "users" ("id") ON DELETE CASCADE
      )
    `);
    // A community never has two administrators, whatever the code does.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_community_members_administrator" ON "community_members" ("community_id") WHERE "role" = 'ADMINISTRATOR'`,
    );
    // The "Joined" list of one person.
    await queryRunner.query(
      `CREATE INDEX "idx_community_members_user" ON "community_members" ("user_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "community_members"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "communities"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "community_member_status"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "community_role"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "community_visibility"`);
  }
}
