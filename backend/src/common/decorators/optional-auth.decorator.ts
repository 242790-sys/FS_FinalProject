import { applyDecorators, SetMetadata } from '@nestjs/common';
import { IS_PUBLIC_KEY } from './public.decorator';

export const OPTIONAL_AUTH_KEY = 'optionalAuth';

/**
 * A public route that also reads the caller when a valid Bearer token is sent
 * (`@CurrentUser()` is then set). A missing, invalid or expired token is ignored and the
 * request is served anonymously; it never causes a 401.
 */
export const OptionalAuth = () =>
  applyDecorators(
    SetMetadata(IS_PUBLIC_KEY, true),
    SetMetadata(OPTIONAL_AUTH_KEY, true),
  );
