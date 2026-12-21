import { DEFAULT_LOW_CONFIDENCE } from './configuration';
import * as Joi from 'joi';
import { DURATION_PATTERN } from './duration';

/** Validates every environment variable the API reads. Unknown keys are allowed (OS env). */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3000),

  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),
  DATABASE_URL_TEST: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .optional(),
  // Hosted database: the provider's CA certificate (PEM) turns on verified TLS.
  DATABASE_CA_CERT: Joi.string().allow('').optional(),
  // Connections each API process may open (unset: node-postgres default of 10). Serverless
  // hosts run many small processes, so keep it low there (3 on Vercel).
  DATABASE_POOL_MAX: Joi.number().integer().min(1).max(100).optional(),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL: Joi.string().pattern(DURATION_PATTERN).default('15m'),
  JWT_REFRESH_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_TTL: Joi.string().pattern(DURATION_PATTERN).default('7d'),

  CORS_ORIGIN: Joi.string().default('http://localhost:5173'),
  // 'false' (default), 'true', a hop count (e.g. 1) or a comma list of trusted subnets.
  TRUST_PROXY: Joi.string().allow('').optional(),

  UPLOAD_DIR: Joi.string().default('./uploads'),
  UPLOAD_MAX_BYTES: Joi.number().integer().positive().default(5_242_880),
  // Hosting with a disk that is wiped on restart: keep images in Supabase Storage instead.
  UPLOAD_STORAGE: Joi.string().valid('local', 'supabase').default('local'),
  SUPABASE_URL: Joi.when('UPLOAD_STORAGE', {
    is: 'supabase',
    then: Joi.string()
      .uri({ scheme: ['https'] })
      .required(),
    otherwise: Joi.string().optional(),
  }),
  SUPABASE_SECRET_KEY: Joi.when('UPLOAD_STORAGE', {
    is: 'supabase',
    then: Joi.string().min(20).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  SUPABASE_BUCKET: Joi.string()
    .pattern(/^[a-z0-9][a-z0-9_-]{1,62}$/)
    .default('uploads'),

  AI_SERVICE_URL: Joi.string().uri().default('http://localhost:8000'),
  AI_TIMEOUT_MS: Joi.number().integer().positive().default(3000),
  AI_SERVICE_TOKEN: Joi.string().allow('').optional(),
  AI_LOW_CONFIDENCE: Joi.number().min(0).max(1).default(DEFAULT_LOW_CONFIDENCE),
  AI_REINDEX_ON_START: Joi.string().valid('true', 'false', '').optional(),

  AI_SUMMARY_DAILY_LIMIT: Joi.number().integer().min(0).default(40),
  AI_SUMMARY_USER_DAILY_LIMIT: Joi.number().integer().min(0).default(10),

  SEED_PASSWORD: Joi.string().optional(),

  THROTTLE_GLOBAL_LIMIT: Joi.number().integer().positive().default(100),
  THROTTLE_LOGIN_LIMIT: Joi.number().integer().positive().default(10),
  THROTTLE_REGISTER_LIMIT: Joi.number().integer().positive().default(5),
  THROTTLE_COMMENT_LIMIT: Joi.number().integer().positive().optional(),
  THROTTLE_SUMMARY_LIMIT: Joi.number().integer().positive().optional(),
  THROTTLE_COMMUNITY_JOIN_LIMIT: Joi.number().integer().positive().optional(),
  THROTTLE_COMMUNITY_POST_LIMIT: Joi.number().integer().positive().optional(),
  THROTTLE_COMMUNITY_COMMENT_LIMIT: Joi.number()
    .integer()
    .positive()
    .optional(),
  THROTTLE_VIEW_LIMIT: Joi.number().integer().positive().optional(),

  ANALYTICS_CACHE_TTL_MS: Joi.number().integer().min(0).default(60_000),
});
