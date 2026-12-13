import { MigrationInterface, QueryRunner } from 'typeorm';

/** M1 schema: user_role enum, citext, users, activity_logs (docs/03-database.md). */
export class InitUsersAndActivityLogs1797120000000 implements MigrationInterface {
  name = 'InitUsersAndActivityLogs1797120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS citext`);
    await queryRunner.query(
      `CREATE TYPE "user_role" AS ENUM ('ADMIN', 'EDITOR', 'WRITER', 'READER')`,
    );
    await queryRunner.query(`
      CREATE TABLE "users" (
        "id"                 uuid         NOT NULL DEFAULT gen_random_uuid(),
        "name"               varchar(80)  NOT NULL,
        "email"              citext       NOT NULL,
        "password_hash"      varchar(100) NOT NULL,
        "role"               "user_role"  NOT NULL DEFAULT 'READER',
        "bio"                varchar(300),
        "avatar_url"         varchar(255),
        "is_active"          boolean      NOT NULL DEFAULT true,
        "refresh_token_hash" varchar(100),
        "last_login_at"      timestamptz,
        "created_at"         timestamptz  NOT NULL DEFAULT now(),
        "updated_at"         timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT "pk_users" PRIMARY KEY ("id"),
        CONSTRAINT "uq_users_email" UNIQUE ("email")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "activity_logs" (
        "id"          bigserial    NOT NULL,
        "actor_id"    uuid,
        "action"      varchar(50)  NOT NULL,
        "entity_type" varchar(30)  NOT NULL,
        "entity_id"   uuid,
        "metadata"    jsonb        NOT NULL DEFAULT '{}'::jsonb,
        "ip_hash"     varchar(64),
        "created_at"  timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT "pk_activity_logs" PRIMARY KEY ("id"),
        CONSTRAINT "fk_activity_logs_actor" FOREIGN KEY ("actor_id")
          REFERENCES "users" ("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_activity_created" ON "activity_logs" ("created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_activity_actor" ON "activity_logs" ("actor_id", "created_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_activity_actor"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_activity_created"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "activity_logs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "user_role"`);
    // citext is left installed: other databases objects may rely on it.
  }
}
