import { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { AppException } from '../../common/exceptions/app.exception';
import { AppConfig } from '../../config/configuration';
import { LocalImageStore, SupabaseImageStore } from './image-store';
import { UploadsService } from './uploads.service';

describe('UploadsService', () => {
  let dir: string;
  let service: UploadsService;

  beforeAll(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'sonder-uploads-'));
    const config = {
      get: () => ({ dir, maxBytes: 5_242_880 }),
    } as unknown as ConfigService<AppConfig, true>;
    service = new UploadsService(config);
  });

  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const png = (width: number) =>
    sharp({
      create: {
        width,
        height: 10,
        channels: 3,
        background: { r: 20, g: 120, b: 60 },
      },
    })
      .png()
      .toBuffer();

  it('stores a valid image under a random uuid name and scales it down', async () => {
    const stored = await service.saveImage(await png(2000));
    expect(stored.fileName).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(stored.url).toBe(`/api/v1/uploads/${stored.fileName}`);
    const meta = await sharp(join(dir, stored.fileName)).metadata();
    expect(meta.width).toBe(1600);
  });

  it.each([
    ['a renamed .exe', Buffer.from('MZ\x90\x00 this is not an image')],
    ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    [
      'a truncated PNG',
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0]),
    ],
  ])('rejects %s with 415', async (_label, buffer) => {
    await expect(service.saveImage(buffer)).rejects.toBeInstanceOf(
      AppException,
    );
    await expect(service.saveImage(buffer)).rejects.toMatchObject({
      status: 415,
    });
  });

  it('only resolves paths for our own file names', () => {
    expect(service.pathFor('../.env')).toBeNull();
    expect(service.pathFor('x.png')).toBeNull();
    expect(
      service.pathFor('3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b.webp'),
    ).toContain(dir);
  });
});

describe('UploadsService storage choice', () => {
  const make = (upload: Record<string, unknown>) =>
    new UploadsService({
      get: () => ({ dir: './uploads', maxBytes: 1, ...upload }),
    } as unknown as ConfigService<AppConfig, true>);

  it('keeps images on local disk unless Supabase is chosen', () => {
    expect(make({}).store).toBeInstanceOf(LocalImageStore);
    expect(make({ storage: 'local' }).store).toBeInstanceOf(LocalImageStore);
    expect(
      make({
        storage: 'supabase',
        supabase: {
          url: 'https://p.supabase.co',
          secretKey: 'sb_secret_x',
          bucket: 'uploads',
        },
      }).store,
    ).toBeInstanceOf(SupabaseImageStore);
  });

  it('reads only names it could have stored', async () => {
    const service = make({});
    const get = jest.spyOn(service.store, 'get').mockResolvedValue(null);
    expect(await service.read('../.env')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });
});
