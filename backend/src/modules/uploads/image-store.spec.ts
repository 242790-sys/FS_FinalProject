import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LocalImageStore, SupabaseImageStore } from './image-store';

const NAME = '3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b.png';

describe('LocalImageStore', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'sonder-store-'));
  });
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));

  it('writes, reads and removes a file, and never overwrites one', async () => {
    const store = new LocalImageStore(join(dir, 'nested'));
    await store.put(NAME, Buffer.from('one'));
    await expect(store.put(NAME, Buffer.from('two'))).rejects.toThrow();
    expect((await store.get(NAME))?.toString()).toBe('one');
    await store.remove(NAME);
    expect(await store.get(NAME)).toBeNull();
    await expect(store.remove(NAME)).resolves.toBeUndefined();
  });
});

describe('SupabaseImageStore', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  let status = 200;
  const fetchFn = jest.fn((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(
      new Response(status === 200 ? 'bytes' : '{}', { status }),
    );
  }) as unknown as typeof fetch;

  const store = (secretKey = 'sb_secret_abcdefghijklmnopqrstuvwxyz') =>
    new SupabaseImageStore({
      url: 'https://proj.supabase.co/',
      secretKey,
      bucket: 'uploads',
      fetchFn,
    });

  beforeEach(() => {
    calls.length = 0;
    status = 200;
  });

  it('uploads into the bucket without overwriting, with the key only in headers', async () => {
    await store().put(NAME, Buffer.from('img'), 'image/png');
    const { url, init } = calls[0];
    expect(url).toBe(
      `https://proj.supabase.co/storage/v1/object/uploads/${NAME}`,
    );
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      apikey: 'sb_secret_abcdefghijklmnopqrstuvwxyz',
      'Content-Type': 'image/png',
      'x-upsert': 'false',
    });
    // New secret keys are not JWTs and do not go in Authorization.
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(url).not.toContain('sb_secret');
  });

  it('also sends an older JWT service key as a bearer token', async () => {
    await store('aaa.bbb.ccc').get(NAME);
    expect(calls[0].init.headers).toMatchObject({
      apikey: 'aaa.bbb.ccc',
      Authorization: 'Bearer aaa.bbb.ccc',
    });
  });

  it('reads a file, and reports a missing one as null', async () => {
    expect((await store().get(NAME))?.toString()).toBe('bytes');
    status = 400;
    expect(await store().get(NAME)).toBeNull();
    status = 404;
    expect(await store().get(NAME)).toBeNull();
  });

  it('turns other failures into errors', async () => {
    status = 500;
    await expect(store().get(NAME)).rejects.toThrow('500');
    await expect(
      store().put(NAME, Buffer.from('x'), 'image/png'),
    ).rejects.toThrow('500');
    await expect(store().remove(NAME)).rejects.toThrow('500');
  });

  it('treats deleting a missing file as done', async () => {
    status = 404;
    await expect(store().remove(NAME)).resolves.toBeUndefined();
    expect(calls[0].init.method).toBe('DELETE');
  });
});
