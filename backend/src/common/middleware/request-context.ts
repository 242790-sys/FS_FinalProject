import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';

const logger = new Logger('HTTP');

/**
 * Assigns a request id (echoed as X-Request-Id) and logs method, path, status and duration.
 * Never logs bodies, tokens or cookies.
 */
export function requestContext(options: { log: boolean }) {
  return (
    req: Request & { id?: string },
    res: Response,
    next: NextFunction,
  ): void => {
    const incoming = req.header('x-request-id');
    req.id =
      incoming && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', req.id);
    if (options.log) {
      const start = process.hrtime.bigint();
      res.on('finish', () => {
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        logger.log(
          `[${req.id}] ${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms.toFixed(1)}ms`,
        );
      });
    }
    next();
  };
}
