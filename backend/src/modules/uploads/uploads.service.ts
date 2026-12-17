import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { isAbsolute, join, resolve } from 'path';
import sharp from 'sharp';
import { AppException } from '../../common/exceptions/app.exception';
import {
  UPLOAD_FILE_PATTERN,
  UPLOAD_PUBLIC_PREFIX,
} from '../../common/utils/html';
import { AppConfig } from '../../config/configuration';
import { detectImageKind, ImageKind } from './image-type';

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

  constructor(config: ConfigService<AppConfig, true>) {
    const upload = config.get('upload', { infer: true });
    this.dir = isAbsolute(upload.dir)
      ? upload.dir
      : resolve(process.cwd(), upload.dir);
    this.maxBytes = upload.maxBytes;
  }

  /**
   * Validates by magic bytes, re-encodes with sharp (strips EXIF/GPS metadata,
   * caps width at 1600 px) and writes `<uuid>.<ext>` to UPLOAD_DIR. The original name is discarded.
   */
  async saveImage(buffer: Buffer): Promise<StoredImage> {
    const kind = detectImageKind(buffer);
    if (!kind) throw unsupportedImage();

    const output = await this.reencode(buffer, kind);
    await fs.mkdir(this.dir, { recursive: true });
    const fileName = `${randomUUID()}.${kind}`;
    await fs.writeFile(join(this.dir, fileName), output, { flag: 'wx' });
    return { fileName, url: `${UPLOAD_PUBLIC_PREFIX}${fileName}` };
  }

  /** Absolute path for a stored file name, or null if the name is not one of ours. */
  pathFor(fileName: string): string | null {
    if (!UPLOAD_FILE_PATTERN.test(fileName)) return null;
    return join(this.dir, fileName);
  }

  /** Best-effort removal of a file we previously stored (e.g. a replaced cover). */
  async removeByUrl(url: string | null | undefined): Promise<void> {
    if (!url || !url.startsWith(UPLOAD_PUBLIC_PREFIX)) return;
    const path = this.pathFor(url.slice(UPLOAD_PUBLIC_PREFIX.length));
    if (!path) return;
    try {
      await fs.unlink(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`Could not remove old upload ${path}`);
      }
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
