import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { Article } from '../articles/entities/article.entity';
import { Category } from '../categories/entities/category.entity';
import { AiIndexerService } from './ai-indexer.service';
import { AiSuggestPortAdapter } from './ai-suggest.adapter';
import { AiClient } from './ai.client';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AiSuggestion } from './entities/ai-suggestion.entity';
import { AiSummary } from './entities/ai-summary.entity';
import { RelatedService } from './related.service';
import { SummaryService } from './summary.service';

/**
 * M6: AI client, suggestions, related articles, index sync and metrics. Depends only on
 * TypeORM entities (no feature modules), so WorkflowModule can import it for
 * AiSuggestPortAdapter and HealthModule for AiClient without a module cycle.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([AiSuggestion, AiSummary, Article, Category]),
    ActivityLogsModule,
  ],
  controllers: [AiController],
  providers: [
    AiClient,
    AiService,
    RelatedService,
    SummaryService,
    AiIndexerService,
    AiSuggestPortAdapter,
  ],
  exports: [AiClient, AiIndexerService, AiSuggestPortAdapter],
})
export class AiModule {}
