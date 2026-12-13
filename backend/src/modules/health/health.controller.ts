import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Public } from '../../common/decorators/public.decorator';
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
  ) {}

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
        .then(() => 'up' as const)
        .catch(() => 'down' as const),
    ]);
    return { status: 'ok', db, ai };
  }
}
