import { HttpStatus, ParseUUIDPipe } from '@nestjs/common';
import { AppException } from '../exceptions/app.exception';

/** Parses a `:id` route param; a malformed id is treated as "not found". */
export function uuidParam(resource = 'Resource'): ParseUUIDPipe {
  return new ParseUUIDPipe({
    exceptionFactory: () =>
      new AppException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        `${resource} not found.`,
      ),
  });
}
