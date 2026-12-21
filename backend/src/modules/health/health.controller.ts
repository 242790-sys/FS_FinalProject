import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Public } from '../../common/decorators/public.decorator';
import { AiIndexerService } from '../ai/ai-indexer.service';
import { AiClient } from '../ai/ai.client';

export interface HealthResponse {
  status: 'ok';
  db: 'up' | 'down';
  ai: 'up' | 'down';
}

@Controller('health')
export class HealthController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ai: AiClient,
    private readonly indexer: AiIndexerService,
  ) {}

  /**
   * Bare liveness for the host's frequent health checks: no database or AI call, so the
   * checks never wake the AI service or keep it from sleeping.
   */
  @Public()
  @SkipThrottle()
  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** Liveness + DB ping + AI service ping (NFR-09: the API stays up when the AI is down). */
  @Public()
  @SkipThrottle()
  @Get()
  async check(): Promise<HealthResponse> {
    const [db, ai] = await Promise.all([
      this.dataSource
        .query('SELECT 1')
        .then(() => 'up' as const)
        .catch(() => 'down' as const),
      this.ai
        .health({ quiet: true })
        .then((health) => {
          // A restarted AI service has an empty related-articles index: refill it.
          this.indexer.rebuildIfEmpty(health.indexed);
          return 'up' as const;
        })
        .catch(() => 'down' as const),
    ]);
    return { status: 'ok', db, ai };
  }
}
