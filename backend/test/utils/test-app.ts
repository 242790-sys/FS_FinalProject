import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { ArticleStatus } from '../../src/common/enums/article-status.enum';
import { Role } from '../../src/common/enums/role.enum';
import { buildDataSourceOptions } from '../../src/database/data-source-options';
import { loadEnv } from '../../src/database/load-env';

export const API = '/api/v1';
export const TEST_PASSWORD = 'testPass123';
/** Uploads written by e2e tests go here, never into the dev UPLOAD_DIR. */
export const E2E_UPLOAD_DIR = join(tmpdir(), 'sonder-e2e-uploads');

export interface TestContext {
  app: INestApplication<App>;
  dataSource: DataSource;
  http: () => ReturnType<typeof request>;
}

/**
 * Points the app at DATABASE_URL_TEST, runs migrations, truncates tables and boots
 * the full AppModule with the same HTTP setup as main.ts.
 */
export async function createTestApp(
  env: Record<string, string> = {},
  /** e.g. `(b) => b.overrideProvider(NotificationsPort).useValue(fake)` */
  customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (b) => b,
): Promise<TestContext> {
  loadEnv();
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error(
      'DATABASE_URL_TEST must be set in backend/.env to run e2e tests.',
    );
  }
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: testUrl,
    THROTTLE_GLOBAL_LIMIT: '10000',
    THROTTLE_LOGIN_LIMIT: '10000',
    THROTTLE_REGISTER_LIMIT: '10000',
    THROTTLE_COMMENT_LIMIT: '10000',
    THROTTLE_SUMMARY_LIMIT: '10000',
    THROTTLE_COMMUNITY_JOIN_LIMIT: '10000',
    THROTTLE_COMMUNITY_POST_LIMIT: '10000',
    THROTTLE_COMMUNITY_COMMENT_LIMIT: '10000',
    UPLOAD_DIR: E2E_UPLOAD_DIR,
    UPLOAD_MAX_BYTES: '5242880',
    // Never talk to a real AI service from e2e tests: port 9 (discard) refuses at once, so
    // suggestions are "down" unless a suite points AI_SERVICE_URL at its own fake server.
    AI_SERVICE_URL: 'http://127.0.0.1:9',
    AI_TIMEOUT_MS: '1000',
    AI_SERVICE_TOKEN: 'e2e-internal-token',
    AI_REINDEX_ON_START: 'false',
    ...env,
  });

  const migrator = new DataSource(buildDataSourceOptions(testUrl));
  await migrator.initialize();
  await migrator.runMigrations();
  await migrator.query(
    'TRUNCATE article_views, ai_suggestions, notifications, comments, article_likes, activity_logs, article_versions, article_reviews, article_tags, articles, tags, categories, users RESTART IDENTITY CASCADE',
  );
  await migrator.destroy();

  // Imported after env is set so ConfigModule validates the test values.
  const { AppModule } = await import('../../src/app.module');
  const { configureApp } = await import('../../src/app.setup');
  const moduleRef = await customize(
    Test.createTestingModule({ imports: [AppModule] }),
  ).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();

  return {
    app,
    dataSource: app.get(DataSource),
    http: () => request(app.getHttpServer()),
  };
}

/** Inserts a user directly (cheap bcrypt cost) and returns its id. */
export async function insertUser(
  dataSource: DataSource,
  opts: { email: string; role: Role; name?: string; isActive?: boolean },
): Promise<string> {
  const hash = await bcrypt.hash(TEST_PASSWORD, 4);
  const rows: { id: string }[] = await dataSource.query(
    `INSERT INTO users (name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      opts.name ?? opts.email.split('@')[0],
      opts.email,
      hash,
      opts.role,
      opts.isActive ?? true,
    ],
  );
  return rows[0].id;
}

export interface LoginResult {
  accessToken: string;
  cookie: string;
  userId: string;
}

export async function login(
  ctx: TestContext,
  email: string,
  password = TEST_PASSWORD,
): Promise<LoginResult> {
  const res = await ctx
    .http()
    .post(`${API}/auth/login`)
    .send({ email, password })
    .expect(200);
  const body = res.body as { accessToken: string; user: { id: string } };
  return {
    accessToken: body.accessToken,
    cookie: refreshCookie(res.headers['set-cookie']),
    userId: body.user.id,
  };
}

/** Extracts `refresh_token=...` from Set-Cookie for re-sending. */
export function refreshCookie(header: unknown): string {
  const list: string[] = Array.isArray(header)
    ? (header as string[])
    : typeof header === 'string'
      ? [header]
      : [];
  const found = list.find((c) => c.startsWith('refresh_token='));
  return found ? found.split(';')[0] : '';
}

export function expectErrorShape(
  body: unknown,
  statusCode: number,
  error?: string,
): void {
  expect(body).toEqual(
    expect.objectContaining({
      statusCode,
      error: error ?? expect.any(String),
      message: expect.any(String),
      path: expect.stringMatching(/^\/api\/v1\//),
      timestamp: expect.any(String),
    }),
  );
  expect(JSON.stringify(body)).not.toMatch(/stack|at .*\.ts:/i);
}

export async function insertCategory(
  dataSource: DataSource,
  opts: { name: string; slug: string; aiLabel?: string },
): Promise<string> {
  const rows: { id: string }[] = await dataSource.query(
    'INSERT INTO categories (name, slug, ai_label) VALUES ($1, $2, $3) RETURNING id',
    [opts.name, opts.slug, opts.aiLabel ?? null],
  );
  return rows[0].id;
}

/**
 * Inserts an article directly in any status (test fixture; bypasses the workflow).
 * PUBLISHED rows get a slug, category and published_at as the CHECKs require.
 */
export async function insertArticle(
  dataSource: DataSource,
  opts: {
    authorId: string;
    title: string;
    status?: ArticleStatus;
    categoryId?: string | null;
    slug?: string | null;
    bodyText?: string;
    publishedAt?: Date | null;
    viewCount?: number;
  },
): Promise<string> {
  const status = opts.status ?? ArticleStatus.DRAFT;
  const published = status === ArticleStatus.PUBLISHED;
  const body = opts.bodyText ?? 'Fixture body text.';
  const rows: { id: string }[] = await dataSource.query(
    `INSERT INTO articles (author_id, category_id, title, slug, body_html, body_text, status,
        reading_minutes, view_count, published_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9) RETURNING id`,
    [
      opts.authorId,
      opts.categoryId ?? null,
      opts.title,
      opts.slug ?? null,
      `<p>${body}</p>`,
      body,
      status,
      opts.viewCount ?? 0,
      opts.publishedAt ?? (published ? new Date() : null),
    ],
  );
  return rows[0].id;
}

export async function setArticleStatus(
  dataSource: DataSource,
  id: string,
  status: ArticleStatus,
): Promise<void> {
  await dataSource.query('UPDATE articles SET status = $2 WHERE id = $1', [
    id,
    status,
  ]);
}
