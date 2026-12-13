import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * M9: indexes for the admin activity log and the analytics/review queries that look up
 * an article's audit trail.
 *
 * - `(entity_type, entity_id, created_at)`: "time in review" (analytics), the reviewer
 *   look-ups in ReviewsService, and the admin filter `?entityType=&entityId=`.
 * - `(action, created_at)`: the admin filter `?action=` (newest first), the editor
 *   dashboard's recent workflow activity and `GET /admin/activity-logs/actions`.
 */
export class ActivityLogIndexes1797811200000 implements MigrationInterface {
  name = 'ActivityLogIndexes1797811200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_activity_entity" ON "activity_logs" ("entity_type", "entity_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_activity_action" ON "activity_logs" ("action", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_activity_action"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_activity_entity"`);
  }
}
