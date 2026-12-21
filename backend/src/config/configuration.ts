import { parseDurationMs } from './duration';

/**
 * docs/06 §2: chosen on validation data (ai-service/reports/evaluation.md §5): the smallest
 * threshold at which out-of-fold, calibrated suggestions are >= 99 % accurate. The AI service
 * also reports it as `recommended_threshold` on GET /health.
 */
export const DEFAULT_LOW_CONFIDENCE = 0.65;

export type NodeEnv = 'development' | 'production' | 'test';

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  /** poolMax: DATABASE_POOL_MAX, or undefined for node-postgres' default (10). */
  database: { url: string; poolMax?: number };
  auth: {
    accessSecret: string;
    accessTtlSeconds: number;
    refreshSecret: string;
    refreshTtlMs: number;
  };
  corsOrigins: string[];
  /**
   * Express `trust proxy` (TRUST_PROXY): false locally; a hop count or subnet list behind a
   * reverse proxy, so `req.ip` (rate limits, hashed IPs in activity logs) is the client's.
   */
  trustProxy: boolean | number | string;
  throttle: { globalLimit: number };
  /** In-memory cache for editor/admin dashboard aggregates (0 disables it). */
  analytics: { cacheTtlMs: number };
  upload: {
    dir: string;
    maxBytes: number;
    /** 'local' (default): UPLOAD_DIR. 'supabase': a private Supabase Storage bucket. */
    storage: 'local' | 'supabase';
    supabase?: { url: string; secretKey: string; bucket: string };
  };
  ai: {
    url: string;
    timeoutMs: number;
    token: string;
    /** Top confidence below this → `lowConfidence: true` (docs/06 §2). */
    lowConfidenceThreshold: number;
    /** Full /reindex after the API starts listening (off by default under NODE_ENV=test). */
    reindexOnStart: boolean;
    /** AI summaries in any 24 hours: for all of Sonder, and for one editor (0 turns them off). */
    summariesPerDay: number;
    summariesPerUserPerDay: number;
  };
}

function parseTrustProxy(raw: string | undefined): boolean | number | string {
  const v = (raw ?? '').trim();
  if (v === '' || v === 'false') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

/** Typed view over the (already Joi-validated) environment. */
export default (): AppConfig => {
  const env = process.env;
  return {
    nodeEnv: (env.NODE_ENV ?? 'development') as NodeEnv,
    port: Number(env.PORT ?? 3000),
    database: {
      url: env.DATABASE_URL ?? '',
      poolMax: env.DATABASE_POOL_MAX
        ? Number(env.DATABASE_POOL_MAX)
        : undefined,
    },
    auth: {
      accessSecret: env.JWT_ACCESS_SECRET ?? '',
      accessTtlSeconds: Math.floor(
        parseDurationMs(env.JWT_ACCESS_TTL ?? '15m') / 1000,
      ),
      refreshSecret: env.JWT_REFRESH_SECRET ?? '',
      refreshTtlMs: parseDurationMs(env.JWT_REFRESH_TTL ?? '7d'),
    },
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    corsOrigins: (env.CORS_ORIGIN ?? 'http://localhost:5173')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    throttle: { globalLimit: Number(env.THROTTLE_GLOBAL_LIMIT ?? 100) },
    analytics: {
      cacheTtlMs: Number(env.ANALYTICS_CACHE_TTL_MS ?? 60_000),
    },
    upload: {
      dir: env.UPLOAD_DIR ?? './uploads',
      maxBytes: Number(env.UPLOAD_MAX_BYTES ?? 5_242_880),
      storage: env.UPLOAD_STORAGE === 'supabase' ? 'supabase' : 'local',
      supabase:
        env.UPLOAD_STORAGE === 'supabase'
          ? {
              url: env.SUPABASE_URL ?? '',
              secretKey: env.SUPABASE_SECRET_KEY ?? '',
              bucket: env.SUPABASE_BUCKET ?? 'uploads',
            }
          : undefined,
    },
    ai: {
      url: env.AI_SERVICE_URL ?? 'http://localhost:8000',
      timeoutMs: Number(env.AI_TIMEOUT_MS ?? 3000),
      token: env.AI_SERVICE_TOKEN ?? '',
      lowConfidenceThreshold: Number(
        env.AI_LOW_CONFIDENCE ?? DEFAULT_LOW_CONFIDENCE,
      ),
      reindexOnStart:
        env.AI_REINDEX_ON_START !== undefined && env.AI_REINDEX_ON_START !== ''
          ? env.AI_REINDEX_ON_START === 'true'
          : (env.NODE_ENV ?? 'development') !== 'test',
      summariesPerDay: Number(env.AI_SUMMARY_DAILY_LIMIT ?? 40),
      summariesPerUserPerDay: Number(env.AI_SUMMARY_USER_DAILY_LIMIT ?? 10),
    },
  };
};
