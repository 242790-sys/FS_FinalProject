import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { AiMetrics, SuggestionView, SuggestResponse } from './ai-rules';
import { AiService } from './ai.service';
import { UpdateSuggestionDto } from './dto/update-suggestion.dto';
import { RelatedResponse, RelatedService } from './related.service';
import { SummaryThrottleGuard } from './summary-throttle.guard';
import { SummaryService, SummaryView } from './summary.service';

/** docs/04 §10 (AI) and §4 `/articles/:id/related`. */
@Controller()
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly related: RelatedService,
    private readonly summaries: SummaryService,
  ) {}

  /** Writer (own article, DRAFT / CHANGES_REQUESTED). 503 AI_UNAVAILABLE when the AI is down. */
  @Post('articles/:id/ai/suggest')
  @Roles(Role.WRITER, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  suggest(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<SuggestResponse> {
    return this.ai.suggest(id, user);
  }

  /** Latest suggestion as context: author, editors (not drafts), admins. 404 if none. */
  @Get('articles/:id/ai/latest')
  @Roles(Role.WRITER, Role.EDITOR, Role.ADMIN)
  latest(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<SuggestionView> {
    return this.ai.latestFor(id, user);
  }

  /** The stored summary or `{ summary: null }`. Never contacts the AI service. */
  @Get('articles/:id/ai/summary')
  @Roles(Role.EDITOR, Role.ADMIN)
  latestSummary(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<{ summary: SummaryView | null }> {
    return this.summaries.latest(id, user);
  }

  /** Optional helper, not drafts. 429 AI_SUMMARY_LIMIT, 503 AI_SUMMARY_UNAVAILABLE. */
  @Post('articles/:id/ai/summary')
  @Roles(Role.EDITOR, Role.ADMIN)
  @UseGuards(SummaryThrottleGuard)
  @HttpCode(HttpStatus.OK)
  summarise(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<SummaryView> {
    return this.summaries.summarise(id, user);
  }

  @Patch('ai/suggestions/:id')
  @Roles(Role.WRITER, Role.ADMIN)
  recordAcceptance(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Suggestion')) id: string,
    @Body() dto: UpdateSuggestionDto,
  ): Promise<SuggestionView> {
    return this.ai.recordAcceptance(id, user, dto);
  }

  @Get('admin/ai/metrics')
  @Roles(Role.ADMIN)
  metrics(): Promise<AiMetrics> {
    return this.ai.metrics();
  }

  /** Public, PUBLISHED only: up to 4 summaries, AI first, tag/category fallback. */
  @Public()
  @Get('articles/:id/related')
  relatedArticles(
    @Param('id', uuidParam('Article')) id: string,
  ): Promise<RelatedResponse> {
    return this.related.forPublished(id);
  }
}
