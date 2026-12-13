import {
  BadRequestException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import {
  AppException,
  ValidationFailedException,
} from '../exceptions/app.exception';
import { AllExceptionsFilter } from './all-exceptions.filter';

describe('AllExceptionsFilter.toBody', () => {
  const filter = new AllExceptionsFilter();
  const req = { originalUrl: '/api/v1/x', url: '/x' };

  it('renders AppException with code, message and details', () => {
    const body = filter.toBody(
      new AppException(HttpStatus.CONFLICT, 'EMAIL_TAKEN', 'Taken.', [
        { field: 'email', message: 'Taken.' },
      ]),
      req,
    );
    expect(body).toMatchObject({
      statusCode: 409,
      error: 'EMAIL_TAKEN',
      message: 'Taken.',
      details: [{ field: 'email', message: 'Taken.' }],
      path: '/api/v1/x',
    });
    expect(typeof body.timestamp).toBe('string');
  });

  it('renders validation errors with details', () => {
    const body = filter.toBody(
      new ValidationFailedException([
        { field: 'name', message: 'Enter your name.' },
      ]),
      req,
    );
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe('VALIDATION_ERROR');
    expect(body.details).toHaveLength(1);
  });

  it('maps Nest built-ins to a code', () => {
    const body = filter.toBody(new NotFoundException('Cannot GET /nope'), req);
    expect(body).toMatchObject({ statusCode: 404, error: 'NOT_FOUND' });
  });

  it('maps throttling to 429 TOO_MANY_REQUESTS', () => {
    const body = filter.toBody(new ThrottlerException(), req);
    expect(body).toMatchObject({ statusCode: 429, error: 'TOO_MANY_REQUESTS' });
  });

  it('hides unknown errors behind a generic 500 without stack', () => {
    const body = filter.toBody(new Error('secret internals'), req);
    expect(body.statusCode).toBe(500);
    expect(body.error).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(body)).not.toContain('secret internals');
  });

  it('replaces the JSON parser text for malformed bodies', () => {
    // What Nest builds from body-parser's SyntaxError.
    const body = filter.toBody(
      new BadRequestException('Unexpected end of JSON input'),
      req,
    );
    expect(body).toMatchObject({
      statusCode: 400,
      error: 'MALFORMED_JSON',
      message: 'The request body is not valid JSON.',
    });
  });
});
