import {
  CallHandler,
  ExecutionContext,
  HttpStatus,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request, RequestHandler, Response } from 'express';
import multer, { memoryStorage, MulterError } from 'multer';
import { Observable } from 'rxjs';
import { AppException } from '../../common/exceptions/app.exception';
import { UploadsService } from './uploads.service';

/** Multipart field name for every image upload. */
export const UPLOAD_FIELD = 'file';

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`;
}

/**
 * Parses a single `file` part into memory with Multer, enforcing UPLOAD_MAX_BYTES (413)
 * and one file per request. Type checks happen in UploadsService (magic bytes, 415).
 */
@Injectable()
export class ImageUploadInterceptor implements NestInterceptor {
  private readonly handler: RequestHandler;
  private readonly maxBytes: number;

  constructor(uploads: UploadsService) {
    this.maxBytes = uploads.maxBytes;
    this.handler = multer({
      storage: memoryStorage(),
      limits: { fileSize: this.maxBytes, files: 1, fields: 5, parts: 6 },
    }).single(UPLOAD_FIELD);
  }

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    await new Promise<void>((resolve, reject) => {
      this.handler(req, res, (error: unknown) =>
        error ? reject(this.toAppException(error)) : resolve(),
      );
    });
    if (!req.file) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'FILE_REQUIRED',
        'Choose an image to upload.',
        [{ field: UPLOAD_FIELD, message: 'Required.' }],
      );
    }
    return next.handle();
  }

  private toAppException(error: unknown): AppException {
    if (error instanceof MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return new AppException(
          HttpStatus.PAYLOAD_TOO_LARGE,
          'FILE_TOO_LARGE',
          `This image is too large. The limit is ${formatMb(this.maxBytes)}.`,
          [{ field: UPLOAD_FIELD, message: 'File too large.' }],
        );
      }
      return new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_UPLOAD',
        `Send exactly one image in the "${UPLOAD_FIELD}" field.`,
        [{ field: UPLOAD_FIELD, message: 'One image only.' }],
      );
    }
    return new AppException(
      HttpStatus.BAD_REQUEST,
      'INVALID_UPLOAD',
      'The upload could not be read. Try again.',
    );
  }
}
