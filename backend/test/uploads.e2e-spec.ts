import { promises as fs } from 'fs';
import { join } from 'path';
import sharp from 'sharp';
import { ArticleStatus } from '../src/common/enums/article-status.enum';
import { Role } from '../src/common/enums/role.enum';
import {
  API,
  createTestApp,
  E2E_UPLOAD_DIR,
  expectErrorShape,
  insertArticle,
  insertCategory,
  insertUser,
  login,
  LoginResult,
  TestContext,
} from './utils/test-app';

/** Small limit so the oversize test does not need to stream megabytes. */
const MAX_BYTES = 100_000;

describe('Uploads & article covers (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};
  let draftId: string;
  let png: Buffer;

  beforeAll(async () => {
    ctx = await createTestApp({ UPLOAD_MAX_BYTES: String(MAX_BYTES) });
    for (const [key, role] of [
      ['writer', Role.WRITER],
      ['writer2', Role.WRITER],
      ['reader', Role.READER],
    ] as const) {
      ids[key] = await insertUser(ctx.dataSource, {
        email: `${key}@sonder.test`,
        role,
      });
      sessions[key] = await login(ctx, `${key}@sonder.test`);
    }
    draftId = await insertArticle(ctx.dataSource, {
      authorId: ids.writer,
      title: 'Cover me',
    });
    png = await sharp({
      create: {
        width: 40,
        height: 20,
        channels: 3,
        background: { r: 30, g: 110, b: 70 },
      },
    })
      .png()
      .toBuffer();
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  const upload = (
    who: string,
    id: string,
    buffer: Buffer,
    filename: string,
    contentType: string,
  ) =>
    ctx
      .http()
      .post(`${API}/articles/${id}/cover`)
      .set(auth(who))
      .attach('file', buffer, { filename, contentType });

  it('stores a valid image and serves it with safe headers', async () => {
    const res = await upload('writer', draftId, png, 'photo.png', 'image/png');
    expect(res.status).toBe(200);
    const url = (res.body as { coverImageUrl: string }).coverImageUrl;
    expect(url).toMatch(/^\/api\/v1\/uploads\/[0-9a-f-]{36}\.png$/);

    const file = await ctx.http().get(url).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['content-disposition']).toBe('inline');

    // Replacing the cover removes the previous file.
    const again = await upload('writer', draftId, png, 'b.png', 'image/png');
    expect(again.status).toBe(200);
    const name = url.split('/').pop() as string;
    await expect(fs.access(join(E2E_UPLOAD_DIR, name))).rejects.toThrow();
    await ctx.http().get(url).expect(404);
  });

  it('rejects a renamed .exe with 415', async () => {
    const exe = Buffer.concat([
      Buffer.from('MZ\x90\x00\x03\x00\x00\x00'),
      Buffer.alloc(512, 1),
    ]);
    const res = await upload('writer', draftId, exe, 'cover.png', 'image/png');
    expect(res.status).toBe(415);
    expectErrorShape(res.body, 415, 'UNSUPPORTED_FILE_TYPE');
  });

  it('rejects an SVG with 415', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect/></svg>',
    );
    const res = await upload('writer', draftId, svg, 'x.svg', 'image/svg+xml');
    expect(res.status).toBe(415);
    expectErrorShape(res.body, 415, 'UNSUPPORTED_FILE_TYPE');
  });

  it('rejects a file over UPLOAD_MAX_BYTES with 413', async () => {
    const big = Buffer.concat([png, Buffer.alloc(MAX_BYTES + 10, 0)]);
    const res = await upload('writer', draftId, big, 'big.png', 'image/png');
    expect(res.status).toBe(413);
    expectErrorShape(res.body, 413, 'FILE_TOO_LARGE');
  });

  it('requires a file (400)', async () => {
    const res = await ctx
      .http()
      .post(`${API}/articles/${draftId}/cover`)
      .set(auth('writer'))
      .field('note', 'no file')
      .expect(400);
    expectErrorShape(res.body, 400, 'FILE_REQUIRED');
  });

  it('enforces role, ownership and editable status', async () => {
    expect(
      (await upload('reader', draftId, png, 'a.png', 'image/png')).status,
    ).toBe(403);
    expect(
      (await upload('writer2', draftId, png, 'a.png', 'image/png')).status,
    ).toBe(404);

    const categoryId = await insertCategory(ctx.dataSource, {
      name: 'Tech',
      slug: 'tech',
    });
    const inReview = await insertArticle(ctx.dataSource, {
      authorId: ids.writer,
      title: 'Locked',
      status: ArticleStatus.UNDER_REVIEW,
      categoryId,
    });
    const res = await upload('writer', inReview, png, 'a.png', 'image/png');
    expect(res.status).toBe(409);
    expectErrorShape(res.body, 409, 'ARTICLE_LOCKED');
  });

  it('serves only our own file names', async () => {
    await ctx
      .http()
      .get(`${API}/uploads/00000000-0000-4000-8000-000000000000.png`)
      .expect(404);
    await ctx.http().get(`${API}/uploads/..%2F.env`).expect(404);
    await ctx.http().get(`${API}/uploads/notes.txt`).expect(404);
  });
});
