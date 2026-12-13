import { HttpException, HttpStatus } from '@nestjs/common';

export interface ErrorDetail {
  field: string;
  message: string;
}

export interface AppExceptionBody {
  error: string;
  message: string;
  details?: ErrorDetail[];
}

/**
 * Domain error with a machine-readable code and a human message.
 * Rendered by AllExceptionsFilter into the shape from docs/04-api.md §1.
 */
export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    code: string,
    message: string,
    details?: ErrorDetail[],
  ) {
    const body: AppExceptionBody = { error: code, message, details };
    super(body, status);
  }
}

export class ValidationFailedException extends AppException {
  constructor(details: ErrorDetail[]) {
    super(
      HttpStatus.BAD_REQUEST,
      'VALIDATION_ERROR',
      details.length === 1
        ? details[0].message
        : 'Some fields need attention. Check the highlighted fields and try again.',
      details,
    );
  }
}
