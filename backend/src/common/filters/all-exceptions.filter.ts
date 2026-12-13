import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { AppException, ErrorDetail } from '../exceptions/app.exception';

export interface ErrorResponseBody {
  statusCode: number;
  error: string;
  message: string;
  details?: ErrorDetail[];
  path: string;
  timestamp: string;
}

const DEFAULTS: Record<number, { code: string; message: string }> = {
  400: { code: 'BAD_REQUEST', message: 'The request is not valid.' },
  401: { code: 'UNAUTHORIZED', message: 'Please log in to continue.' },
  403: {
    code: 'FORBIDDEN',
    message: "You don't have permission to do this.",
  },
  404: { code: 'NOT_FOUND', message: 'We could not find what you asked for.' },
  405: { code: 'METHOD_NOT_ALLOWED', message: 'This method is not allowed.' },
  409: {
    code: 'CONFLICT',
    message: 'This conflicts with the current state. Refresh and try again.',
  },
  413: {
    code: 'PAYLOAD_TOO_LARGE',
    message: 'The request is too large.',
  },
  415: {
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: 'This file or content type is not supported.',
  },
  422: {
    code: 'UNPROCESSABLE_ENTITY',
    message: 'Some required information is missing.',
  },
  429: {
    code: 'TOO_MANY_REQUESTS',
    message: 'Too many attempts. Please wait a minute and try again.',
  },
  500: {
    code: 'INTERNAL_ERROR',
    message: 'Something went wrong on our side. Please try again.',
  },
  503: {
    code: 'SERVICE_UNAVAILABLE',
    message: 'This service is temporarily unavailable. Please try again soon.',
  },
};

function defaultsFor(status: number): { code: string; message: string } {
  return (
    DEFAULTS[status] ?? {
      code: status >= 500 ? 'INTERNAL_ERROR' : 'ERROR',
      message:
        status >= 500
          ? DEFAULTS[500].message
          : 'The request could not be completed.',
    }
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Error-like objects thrown by Express middleware (e.g. body-parser) carry a 4xx `status`. */
function httpStatusOf(exception: unknown): number | undefined {
  if (!isRecord(exception)) return undefined;
  const status = exception.status ?? exception.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500
    ? status
    : undefined;
}

/**
 * Renders every error in the single shape from docs/04-api.md §1.
 * Never leaks stack traces; unknown errors become a generic 500 and are logged.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { id?: string }>();
    const res = ctx.getResponse<Response>();

    const body = this.toBody(exception, req);
    if (body.statusCode >= 500) {
      const stack =
        exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(
        `[${req.id ?? '-'}] ${req.method} ${req.originalUrl} -> ${body.statusCode}`,
        stack,
      );
    }
    if (!res.headersSent) {
      res.status(body.statusCode).json(body);
    }
  }

  toBody(
    exception: unknown,
    req: Pick<Request, 'originalUrl' | 'url'>,
  ): ErrorResponseBody {
    const path = req.originalUrl ?? req.url;
    const timestamp = new Date().toISOString();

    if (exception instanceof ThrottlerException) {
      const d = defaultsFor(HttpStatus.TOO_MANY_REQUESTS);
      return {
        statusCode: 429,
        error: d.code,
        message: d.message,
        path,
        timestamp,
      };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const d = defaultsFor(statusCode);
      const response = exception.getResponse();
      let error = d.code;
      let message = d.message;
      let details: ErrorDetail[] | undefined;

      if (typeof response === 'string') {
        message = statusCode >= 500 ? d.message : response;
      } else if (isRecord(response)) {
        // AppException bodies use `error` as the code; Nest built-ins use it as a title.
        if (
          typeof response.error === 'string' &&
          /^[A-Z][A-Z0-9_]+$/.test(response.error)
        ) {
          error = response.error;
        }
        // 5xx messages are hidden unless an AppException wrote them for people on purpose
        // (e.g. 503 AI_UNAVAILABLE "Keep writing; …"); Nest/library 5xx stay generic.
        if (statusCode < 500 || exception instanceof AppException) {
          if (
            typeof response.message === 'string' &&
            // Nest's router 404 ("Cannot GET /x") is not written for people.
            !(statusCode === 404 && /^Cannot [A-Z]+ /.test(response.message))
          ) {
            message = response.message;
          } else if (Array.isArray(response.message)) {
            message = response.message.map(String).join(' ');
          }
        }
        if (Array.isArray(response.details)) {
          details = response.details as ErrorDetail[];
        }
        // Nest turns body-parser's SyntaxError into a 400 carrying the raw JSON.parse text
        // ("Unexpected token … at position 7"); answer with our own wording instead.
        if (
          statusCode === 400 &&
          !(exception instanceof AppException) &&
          typeof response.message === 'string' &&
          /JSON/.test(response.message)
        ) {
          error = 'MALFORMED_JSON';
          message = 'The request body is not valid JSON.';
        }
      }
      return {
        statusCode,
        error,
        message,
        ...(details ? { details } : {}),
        path,
        timestamp,
      };
    }

    if (
      exception instanceof QueryFailedError &&
      isRecord(exception.driverError) &&
      exception.driverError.code === '23505'
    ) {
      const d = defaultsFor(HttpStatus.CONFLICT);
      return {
        statusCode: 409,
        error: d.code,
        message: d.message,
        path,
        timestamp,
      };
    }

    const clientStatus = httpStatusOf(exception);
    if (clientStatus) {
      const d = defaultsFor(clientStatus);
      const parseFailed =
        isRecord(exception) && exception.type === 'entity.parse.failed';
      return {
        statusCode: clientStatus,
        error: parseFailed ? 'MALFORMED_JSON' : d.code,
        message: parseFailed
          ? 'The request body is not valid JSON.'
          : d.message,
        path,
        timestamp,
      };
    }

    const d = defaultsFor(500);
    return {
      statusCode: 500,
      error: d.code,
      message: d.message,
      path,
      timestamp,
    };
  }
}
