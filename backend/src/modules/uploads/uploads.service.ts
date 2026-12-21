import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { isAbsolute, join, resolve } from 'path';
import sharp from 'sharp';
import { AppException } from '../../common/exceptions/app.exception';
import {
  UPLOAD_FILE_PATTERN,
  UPLOAD_PUBLIC_PREFIX,
} from '../../common/utils/html';
import { AppConfig } from '../../config/configuration';
import { ImageStore, LocalImageStore, SupabaseImageStore } from './image-store';
import { detectImageKind, IMAGE_MIME, ImageKind } from './image-type';

/** Longest side we keep; bigger images are scaled down. */
export const MAX_IMAGE_WIDTH = 1600;

export interface StoredImage {
  fileName: string;
  /** Path the API serves it from, e.g. `/api/v1/uploads/<uuid>.jpg`. */
  url: string;
}

export function unsupportedImage(): AppException {
  return new AppException(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    'UNSUPPORTED_FILE_TYPE',
    'Upload a JPG, PNG or WebP image.',
    [{ field: 'file', message: 'Must be a JPG, PNG or WebP image.' }],
  );
}

@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);
  readonly dir: string;
  readonly maxBytes: number;
  readonly store: ImageStore;

  constructor(config: ConfigService<AppConfig, true>) {
    const upload = config.get('upload', { infer: true });
    this.dir = isAbsolute(upload.dir)
      ? upload.dir
      : resolve(process.cwd(), upload.dir);
    this.maxBytes = upload.maxBytes;
    this.store =
      upload.storage === 'supabase' && upload.supabase
        ? new SupabaseImageStore(upload.supabase)
        : new LocalImageStore(this.dir);
  }

  /**
   * Validates by magic bytes, re-encodes with sharp (strips EXIF/GPS metadata,
   * caps width at 1600 px) and stores `<uuid>.<ext>` (UPLOAD_DIR, or Supabase Storage when
   * UPLOAD_STORAGE=supabase). The original name is discarded.
   */
  async saveImage(buffer: Buffer): Promise<StoredImage> {
    const kind = detectImageKind(buffer);
    if (!kind) throw unsupportedImage();

    const output = await this.reencode(buffer, kind);
    const fileName = `${randomUUID()}.${kind}`;
    await this.store.put(fileName, output, IMAGE_MIME[kind]);
    return { fileName, url: `${UPLOAD_PUBLIC_PREFIX}${fileName}` };
  }

  /** Absolute path for a stored file name, or null if the name is not one of ours. */
  pathFor(fileName: string): string | null {
    if (!UPLOAD_FILE_PATTERN.test(fileName)) return null;
    return join(this.dir, fileName);
  }

  /** The stored bytes, or null for a name that is not ours or no longer exists. */
  async read(fileName: string): Promise<Buffer | null> {
    if (!UPLOAD_FILE_PATTERN.test(fileName)) return null;
    return this.store.get(fileName);
  }

  /** Best-effort removal of a file we previously stored (e.g. a replaced cover). */
  async removeByUrl(url: string | null | undefined): Promise<void> {
    if (!url || !url.startsWith(UPLOAD_PUBLIC_PREFIX)) return;
    const fileName = url.slice(UPLOAD_PUBLIC_PREFIX.length);
    if (!UPLOAD_FILE_PATTERN.test(fileName)) return;
    try {
      await this.store.remove(fileName);
    } catch {
      this.logger.warn(`Could not remove old upload ${fileName}`);
    }
  }

  private async reencode(buffer: Buffer, kind: ImageKind): Promise<Buffer> {
    try {
      const pipeline = sharp(buffer, { failOn: 'error' })
        .rotate() // apply EXIF orientation before metadata is dropped
        .resize({ width: MAX_IMAGE_WIDTH, withoutEnlargement: true });
      if (kind === 'jpg')
        return await pipeline.jpeg({ quality: 85 }).toBuffer();
      if (kind === 'png') return await pipeline.png().toBuffer();
      return await pipeline.webp({ quality: 85 }).toBuffer();
    } catch {
      // Right magic bytes but not a decodable image (truncated, polyglot, …).
      throw unsupportedImage();
    }
  }
}
