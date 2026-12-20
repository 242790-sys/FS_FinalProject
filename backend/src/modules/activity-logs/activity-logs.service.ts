import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac } from 'crypto';
import { EntityManager, Repository } from 'typeorm';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { AppException } from '../../common/exceptions/app.exception';
import { AppConfig } from '../../config/configuration';
import { EntityType } from './activity-log.constants';
import { ActivityLogQueryDto } from './dto/activity-log-query.dto';
import { ActivityLogDto, toActivityLogDto } from './dto/activity-log.dto';
import { ActivityLog } from './entities/activity-log.entity';

export interface RecordActivityInput {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  /** Small, non-secret facts only: never passwords, tokens, or article/comment bodies. */
  metadata?: Record<string, unknown>;
  ipHash?: string | null;
}

/** Label that keeps the IP-hash key distinct from every other use of the secret. */
const IP_HASH_LABEL = 'sonder:activity-logs:ip:v1';

/** SQL that returns `(id, title)` for a list of ids of one entity type (soft-deleted rows too). */
const TITLE_QUERIES: Record<string, string> = {
  [EntityType.ARTICLE]: `SELECT id, title FROM articles WHERE id = ANY($1::uuid[])`,
  [EntityType.USER]: `SELECT id, name AS title FROM users WHERE id = ANY($1::uuid[])`,
  [EntityType.CATEGORY]: `SELECT id, name AS title FROM categories WHERE id = ANY($1::uuid[])`,
  [EntityType.TAG]: `SELECT id, name AS title FROM tags WHERE id = ANY($1::uuid[])`,
  [EntityType.COMMUNITY]: `SELECT id, name AS title FROM communities WHERE id = ANY($1::uuid[])`,
  // A comment's "title" is the article it belongs to; the comment body is never shown here.
  [EntityType.COMMENT]: `SELECT c.id, a.title FROM comments c JOIN articles a ON a.id = c.article_id WHERE c.id = ANY($1::uuid[])`,
};

/** Append-only audit log (FR-12). Other modules call `record()`, optionally inside their transaction. */
@Injectable()
export class ActivityLogService {
  private readonly ipKey: Buffer;

  constructor(
    @InjectRepository(ActivityLog)
    private readonly logs: Repository<ActivityLog>,
    config: ConfigService<AppConfig, true>,
  ) {
    const secret = config.get('auth', { infer: true }).refreshSecret;
    this.ipKey = createHmac('sha256', secret).update(IP_HASH_LABEL).digest();
  }

  /** Keyed SHA-256 of a client IP (64 hex chars), so the raw address is never stored. */
  hashIp(ip: string | null | undefined): string | null {
    if (!ip) return null;
    return createHmac('sha256', this.ipKey).update(ip).digest('hex');
  }

  async record(
    input: RecordActivityInput,
    manager?: EntityManager,
  ): Promise<ActivityLog> {
    const repo = manager ? manager.getRepository(ActivityLog) : this.logs;
    const entity = repo.create({
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata ?? {},
      ipHash: input.ipHash ?? null,
    });
    return repo.save(entity);
  }

  /** `GET /admin/activity-logs`: filtered, newest first, paginated. */
  async list(
    query: ActivityLogQueryDto,
  ): Promise<PaginatedResponse<ActivityLogDto>> {
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from > to) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'The "from" date must be before the "to" date.',
        [{ field: 'from', message: 'Must be before "to".' }],
      );
    }

    const qb = this.logs
      .createQueryBuilder('log')
      .leftJoin('log.actor', 'actor')
      .addSelect(['actor.id', 'actor.name', 'actor.role'])
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);

    if (query.actor)
      qb.andWhere('log.actorId = :actor', { actor: query.actor });
    if (query.action?.length === 1) {
      qb.andWhere('log.action = :action', { action: query.action[0] });
    } else if (query.action?.length) {
      qb.andWhere('log.action IN (:...actions)', { actions: query.action });
    }
    if (query.entityType) {
      qb.andWhere('log.entityType = :entityType', {
        entityType: query.entityType,
      });
    }
    if (query.entityId) {
      qb.andWhere('log.entityId = :entityId', { entityId: query.entityId });
    }
    if (from) qb.andWhere('log.createdAt >= :from', { from });
    if (to) {
      // A bare date ("2026-12-31") means "through the end of that day".
      const end = /^\d{4}-\d{2}-\d{2}$/.test(query.to ?? '')
        ? new Date(to.getTime() + 86_400_000)
        : to;
      qb.andWhere('log.createdAt < :to', { to: end });
    }

    const [rows, total] = await qb.getManyAndCount();
    const titles = await this.entityTitles(rows);
    return paginate(
      rows.map((row) =>
        toActivityLogDto(
          row,
          titles.get(`${row.entityType}:${row.entityId}`) ??
            recordedTitle(row.metadata),
        ),
      ),
      total,
      query.page,
      query.limit,
    );
  }

  /** `GET /admin/activity-logs/actions`: every action code that occurs in the log, A→Z. */
  async actions(): Promise<string[]> {
    const rows: { action: string }[] = await this.logs.query(
      `SELECT DISTINCT action FROM activity_logs ORDER BY action`,
    );
    return rows.map((r) => r.action);
  }

  /** One query per entity type on the page (at most six), keyed `TYPE:id`. */
  private async entityTitles(
    rows: ActivityLog[],
  ): Promise<Map<string, string>> {
    const idsByType = new Map<string, Set<string>>();
    for (const row of rows) {
      if (!row.entityId || !TITLE_QUERIES[row.entityType]) continue;
      const set = idsByType.get(row.entityType) ?? new Set<string>();
      set.add(row.entityId);
      idsByType.set(row.entityType, set);
    }
    const out = new Map<string, string>();
    await Promise.all(
      [...idsByType].map(async ([type, ids]) => {
        const found: { id: string; title: string | null }[] =
          await this.logs.query(TITLE_QUERIES[type], [[...ids]]);
        for (const r of found) {
          if (r.title) out.set(`${type}:${r.id}`, r.title);
        }
      }),
    );
    return out;
  }
}

/** Title/name stored in the log entry itself (used when the entity no longer exists). */
function recordedTitle(meta: Record<string, unknown> | null): string | null {
  if (!meta) return null;
  for (const key of ['title', 'name']) {
    const v = meta[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}
