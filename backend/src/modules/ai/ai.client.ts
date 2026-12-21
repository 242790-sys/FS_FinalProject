import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';

/** docs/04 §13: the internal AI service contract (camelCased for the API). */
export interface AiLabelScore {
  label: string;
  confidence: number;
}

export interface AiClassification {
  modelVersion: string;
  category: AiLabelScore | null;
  alternatives: AiLabelScore[];
  tags: string[];
}

export interface AiRelatedItem {
  articleId: string;
  score: number;
}

export interface AiArticleSummary {
  model: string;
  summary: string;
  keyPoints: string[];
  truncated: boolean;
}

export interface AiHealth {
  status: string;
  modelVersion: string | null;
  /** Articles in the AI's related-articles index; null when the service does not say. */
  indexed: number | null;
}

export interface AiIndexDocument {
  id: string;
  title: string;
  text: string;
  tags: string[];
}

export type AiErrorKind =
  'timeout' | 'unreachable' | 'http' | 'bad_response' | 'not_configured';

/** Every failure of the AI client. Messages never contain article text. */
export class AiServiceError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    readonly endpoint: string,
    readonly status?: number,
  ) {
    super(
      `AI service ${endpoint} failed: ${kind}${status ? ` (HTTP ${status})` : ''}`,
    );
    this.name = 'AiServiceError';
  }
}

interface RequestOptions {
  /** Overrides AI_TIMEOUT_MS (background reindex and summaries only). */
  timeoutMs?: number;
  /** Don't log the failure (health probes). */
  quiet?: boolean;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function toScore(v: unknown): AiLabelScore | null {
  if (!isRecord(v) || typeof v.label !== 'string') return null;
  const confidence = Number(v.confidence);
  if (!Number.isFinite(confidence)) return null;
  return { label: v.label, confidence };
}

/**
 * Thin HTTP client for the internal AI service (`AI_SERVICE_URL`). Every call sends
 * `X-Internal-Token`, times out after `AI_TIMEOUT_MS`, is never retried, and fails with an
 * `AiServiceError`. Failures are logged with the endpoint and reason only, never bodies.
 */
@Injectable()
export class AiClient {
  private readonly logger = new Logger(AiClient.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly token: string;

  constructor(config: ConfigService<AppConfig, true>) {
    const ai = config.get('ai', { infer: true });
    this.baseUrl = ai.url.replace(/\/+$/, '');
    this.timeoutMs = ai.timeoutMs;
    this.token = ai.token;
  }

  async health(options: RequestOptions = {}): Promise<AiHealth> {
    const body = await this.request('GET', '/health', undefined, options);
    if (!isRecord(body)) throw new AiServiceError('bad_response', '/health');
    return {
      status: typeof body.status === 'string' ? body.status : 'unknown',
      modelVersion:
        typeof body.model_version === 'string' ? body.model_version : null,
      indexed: typeof body.indexed === 'number' ? body.indexed : null,
    };
  }

  async classify(title: string, text: string): Promise<AiClassification> {
    const body = await this.request('POST', '/classify', {
      title: clip(title, AI_MAX_TITLE),
      text: clip(text, AI_MAX_TEXT),
    });
    if (!isRecord(body) || typeof body.model_version !== 'string') {
      throw this.fail(new AiServiceError('bad_response', '/classify'));
    }
    const category = body.category == null ? null : toScore(body.category);
    if (body.category != null && !category) {
      throw this.fail(new AiServiceError('bad_response', '/classify'));
    }
    const alternatives = Array.isArray(body.alternatives)
      ? body.alternatives
          .map(toScore)
          .filter((s): s is AiLabelScore => s !== null)
      : [];
    const tags = Array.isArray(body.tags)
      ? body.tags.filter((t): t is string => typeof t === 'string')
      : [];
    return { modelVersion: body.model_version, category, alternatives, tags };
  }

  /** Optional helper: the AI service asks a hosted model, so it gets far longer to answer. */
  async summarise(title: string, text: string): Promise<AiArticleSummary> {
    const body = await this.request(
      'POST',
      '/summarise',
      { title: clip(title, AI_MAX_TITLE), text: clip(text, AI_MAX_TEXT) },
      { timeoutMs: SUMMARY_TIMEOUT_MS },
    );
    if (
      !isRecord(body) ||
      typeof body.summary !== 'string' ||
      typeof body.model !== 'string' ||
      !Array.isArray(body.key_points)
    ) {
      throw this.fail(new AiServiceError('bad_response', '/summarise'));
    }
    return {
      model: body.model.slice(0, 80),
      summary: body.summary,
      keyPoints: body.key_points.filter(
        (p): p is string => typeof p === 'string',
      ),
      truncated: body.truncated === true,
    };
  }

  async related(input: {
    articleId?: string;
    title: string;
    text: string;
    k: number;
  }): Promise<AiRelatedItem[]> {
    const body = await this.request('POST', '/related', {
      ...(input.articleId ? { article_id: input.articleId } : {}),
      title: clip(input.title, AI_MAX_TITLE),
      text: clip(input.text, AI_MAX_TEXT),
      k: input.k,
    });
    if (!isRecord(body) || !Array.isArray(body.items)) {
      throw this.fail(new AiServiceError('bad_response', '/related'));
    }
    const items: AiRelatedItem[] = [];
    for (const item of body.items) {
      if (!isRecord(item) || typeof item.article_id !== 'string') continue;
      const score = Number(item.score);
      items.push({
        articleId: item.article_id,
        score: Number.isFinite(score) ? score : 0,
      });
    }
    return items;
  }

  async reindex(
    articles: AiIndexDocument[],
    full: boolean,
    options: RequestOptions = {},
  ): Promise<number> {
    const body = await this.request(
      'POST',
      '/reindex',
      {
        articles: articles.map((a) => ({
          ...a,
          title: clip(a.title, AI_MAX_TITLE),
          text: clip(a.text, AI_MAX_TEXT),
        })),
        full,
      },
      options,
    );
    const indexed = isRecord(body) ? Number(body.indexed) : NaN;
    return Number.isFinite(indexed) ? indexed : articles.length;
  }

  // ----------------------------------------------------------- internals

  private async request(
    method: 'GET' | 'POST',
    endpoint: string,
    payload?: unknown,
    options: RequestOptions = {},
  ): Promise<unknown> {
    const fail = (e: AiServiceError) => (options.quiet ? e : this.fail(e));
    if (!this.baseUrl)
      throw fail(new AiServiceError('not_configured', endpoint));

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.token) headers['X-Internal-Token'] = this.token;
    if (payload !== undefined) headers['Content-Type'] = 'application/json';

    const signal = AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs);
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${endpoint}`, {
        method,
        headers,
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal,
      });
    } catch {
      throw fail(
        new AiServiceError(
          signal.aborted ? 'timeout' : 'unreachable',
          endpoint,
        ),
      );
    }

    if (!response.ok) {
      // Drain without reading the body into logs.
      await response.body?.cancel().catch(() => undefined);
      throw fail(new AiServiceError('http', endpoint, response.status));
    }
    try {
      return (await response.json()) as unknown;
    } catch {
      throw fail(
        new AiServiceError(
          signal.aborted ? 'timeout' : 'bad_response',
          endpoint,
        ),
      );
    }
  }

  private fail(error: AiServiceError): AiServiceError {
    this.logger.warn(error.message);
    return error;
  }
}

/** Input limits enforced by the AI service (ai-service/app/main.py); longer text gets a 422 there. */
export const AI_MAX_TITLE = 300;
export const AI_MAX_TEXT = 100_000;
/** Above the AI service's own worst case: two 15 s attempts and a 5 s wait (app/summary.py). */
export const SUMMARY_TIMEOUT_MS = 40_000;

function clip(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}
