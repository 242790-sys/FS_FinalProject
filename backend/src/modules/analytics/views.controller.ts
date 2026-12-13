import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { OptionalAuth } from '../../common/decorators/optional-auth.decorator';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import { VIEW_THROTTLE } from '../../common/throttle';
import { AppConfig } from '../../config/configuration';
import {
  generateVisitorToken,
  parseVisitorToken,
  VISITOR_COOKIE_MAX_AGE_MS,
  VISITOR_COOKIE_NAME,
} from './view-tracking';
import { ViewsService } from './views.service';

/** Cookie is only ever read by this route. */
const VISITOR_COOKIE_PATH = '/api/v1/articles';

/**
 * `POST /articles/:id/view` — public (Bearer token optional), PUBLISHED articles only
 * (else 404), always 204. Anonymous callers get an httpOnly `sid_v` cookie; only its HMAC
 * is stored. Throttled per IP (THROTTLE_VIEW_LIMIT, default 30/min); the IP is not stored.
 */
@Controller('articles')
export class ViewsController {
  constructor(
    private readonly views: ViewsService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  @OptionalAuth()
  @Throttle(VIEW_THROTTLE)
  @Post(':id/view')
  @HttpCode(HttpStatus.NO_CONTENT)
  async view(
    @Param('id', uuidParam('Article')) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user?: AuthUser,
  ): Promise<void> {
    let visitorToken: string | null = null;
    let issueCookie = false;
    if (!user) {
      const cookies = (req.cookies ?? {}) as Record<string, unknown>;
      visitorToken = parseVisitorToken(cookies[VISITOR_COOKIE_NAME]);
      if (!visitorToken) {
        visitorToken = generateVisitorToken();
        issueCookie = true;
      }
    }

    const outcome = await this.views.recordView({
      articleId: id,
      userId: user?.id ?? null,
      visitorToken,
      userAgent: req.get('user-agent') ?? null,
    });

    if (issueCookie && visitorToken && outcome !== 'BOT') {
      res.cookie(VISITOR_COOKIE_NAME, visitorToken, {
        httpOnly: true,
        secure: this.config.get('nodeEnv', { infer: true }) === 'production',
        sameSite: 'lax',
        path: VISITOR_COOKIE_PATH,
        maxAge: VISITOR_COOKIE_MAX_AGE_MS,
      });
    }
  }
}
