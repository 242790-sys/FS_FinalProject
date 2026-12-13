import { Role } from '../../../common/enums/role.enum';
import { ActivityLog } from '../entities/activity-log.entity';

export interface ActivityLogActorDto {
  id: string;
  name: string;
  role: Role;
}

/** One row of `GET /admin/activity-logs` (docs/04 §12). */
export interface ActivityLogDto {
  id: string;
  /** When it happened (ISO timestamp). */
  at: Date;
  /** Null for system actions, failed logins with an unknown email, or a deleted user. */
  actor: ActivityLogActorDto | null;
  action: string;
  entityType: string;
  entityId: string | null;
  /** Current title/name of the entity, or the one recorded at the time if it is gone. */
  entityTitle?: string;
  /** Keyed hash of the client IP (auth events only). The raw IP is never stored. */
  ip?: string;
  meta: Record<string, unknown>;
}

export function toActivityLogDto(
  log: ActivityLog,
  entityTitle?: string | null,
): ActivityLogDto {
  const dto: ActivityLogDto = {
    id: log.id,
    at: log.createdAt,
    actor: log.actor
      ? { id: log.actor.id, name: log.actor.name, role: log.actor.role }
      : null,
    action: log.action,
    entityType: log.entityType,
    entityId: log.entityId,
    meta: log.metadata ?? {},
  };
  if (entityTitle) dto.entityTitle = entityTitle;
  if (log.ipHash) dto.ip = log.ipHash.slice(0, 16);
  return dto;
}
