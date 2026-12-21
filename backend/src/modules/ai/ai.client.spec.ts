import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import { AddressInfo } from 'net';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { AiClient, AiServiceError } from './ai.client';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

describe('AiClient', () => {
  let server: Server;
  let handler: Handler;
  let url: string;
  const seen: { path?: string; token?: string; body?: string }[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        seen.push({
          path: req.url,
          token: req.headers['x-internal-token'] as string | undefined,
          body,
        });
        handler(req, res);
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });

  const client = (timeoutMs = 500) =>
    new AiClient({
      get: () => ({ url, timeoutMs, token: 'secret-token' }),
    } as unknown as ConfigService<AppConfig, true>);

  const json =
    (status: number, body: unknown): Handler =>
    (_q, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };

  it('sends the internal token and maps /classify', async () => {
    handler = json(200, {
      model_version: 'v1',
      category: { label: 'tech', confidence: 0.9 },
      alternatives: [{ label: 'business', confidence: 0.05 }, { bad: true }],
      tags: ['ai', 3],
    });
    const res = await client().classify('Title', 'Text');
    expect(res).toEqual({
      modelVersion: 'v1',
      category: { label: 'tech', confidence: 0.9 },
      alternatives: [{ label: 'business', confidence: 0.05 }],
      tags: ['ai'],
    });
    const last = seen[seen.length - 1];
    expect(last.path).toBe('/classify');
    expect(last.token).toBe('secret-token');
    expect(JSON.parse(last.body ?? '{}')).toEqual({
      title: 'Title',
      text: 'Text',
    });
  });

  it('HTTP 500 → AiServiceError kind http', async () => {
    handler = json(500, { detail: 'boom' });
    await expect(client().classify('t', 'x')).rejects.toMatchObject({
      kind: 'http',
      status: 500,
    });
  });

  it('times out → kind timeout (no retry)', async () => {
    handler = (_q, res) => {
      setTimeout(() => json(200, {})(_q, res), 400);
    };
    const before = seen.length;
    const err = await client(100)
      .related({ title: 't', text: 'x', k: 4 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiServiceError);
    expect((err as AiServiceError).kind).toBe('timeout');
    expect(seen.length - before).toBe(1);
  });

  it('a bad response shape → kind bad_response', async () => {
    handler = json(200, { nope: true });
    await expect(client().classify('t', 'x')).rejects.toMatchObject({
      kind: 'bad_response',
    });
  });

  it('maps /related and /health', async () => {
    handler = json(200, {
      items: [{ article_id: 'a', score: 0.3 }, { article_id: 5 }],
    });
    await expect(
      client().related({ articleId: 'x', title: 't', text: 'b', k: 4 }),
    ).resolves.toEqual([{ articleId: 'a', score: 0.3 }]);
    handler = json(200, { status: 'ok', model_version: 'v2' });
    await expect(client().health()).resolves.toEqual({
      status: 'ok',
      modelVersion: 'v2',
      indexed: null,
    });
    handler = json(200, { status: 'ok', model_version: 'v2', indexed: 0 });
    await expect(client().health()).resolves.toMatchObject({ indexed: 0 });
  });

  it('unreachable host → kind unreachable', async () => {
    const c = new AiClient({
      get: () => ({ url: 'http://127.0.0.1:9', timeoutMs: 500, token: '' }),
    } as unknown as ConfigService<AppConfig, true>);
    await expect(c.health({ quiet: true })).rejects.toMatchObject({
      kind: expect.stringMatching(/unreachable|timeout/),
    });
  });
});
