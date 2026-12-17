import {
  Controller,
  Get,
  HttpStatus,
  Param,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Response } from 'express';
import { createReadStream, promises as fs } from 'fs';
import { extname } from 'path';
import { Public } from '../../common/decorators/public.decorator';
import { AppException } from '../../common/exceptions/app.exception';
import { IMAGE_MIME, ImageKind } from './image-type';
import { UploadsService } from './uploads.service';

function fileNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'File not found.');
}

/** Serves stored images. Names are random UUIDs; nothing else in UPLOAD_DIR is reachable. */
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Public()
  @SkipThrottle()
  @Get(':file')
  async serve(
    @Param('file') file: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const path = this.uploads.pathFor(file);
    if (!path) throw fileNotFound();
    let size: number;
    try {
      const stat = await fs.stat(path);
      if (!stat.isFile()) throw fileNotFound();
      size = stat.size;
    } catch {
      throw fileNotFound();
    }
    const kind = extname(file).slice(1) as ImageKind;
    res.set({
      'Content-Type': IMAGE_MIME[kind],
      'Content-Length': String(size),
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      // The web app runs on another origin; helmet's default (same-origin) would block <img>.
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    return new StreamableFile(createReadStream(path));
  }
}
