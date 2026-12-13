import { registerDecorator, ValidationOptions } from 'class-validator';

export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt only uses the first 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;

/** Returns human-readable problems with a password; empty when it meets the policy. */
export function checkPasswordPolicy(password: unknown): string[] {
  if (typeof password !== 'string') return ['Password is required.'];
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    problems.push(
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
    );
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    problems.push(
      `Password is too long. Use at most ${PASSWORD_MAX_BYTES} bytes (about ${PASSWORD_MAX_BYTES} plain characters).`,
    );
  }
  if (!/\p{L}/u.test(password)) {
    problems.push('Password must contain at least one letter.');
  }
  if (!/\p{Nd}/u.test(password)) {
    problems.push('Password must contain at least one digit.');
  }
  return problems;
}

/** class-validator decorator wrapping `checkPasswordPolicy`. */
export function IsStrongPassword(options?: ValidationOptions) {
  return (object: object, propertyName: string): void => {
    registerDecorator({
      name: 'isStrongPassword',
      target: object.constructor,
      propertyName,
      options,
      validator: {
        validate: (value: unknown) => checkPasswordPolicy(value).length === 0,
        defaultMessage: (args) =>
          checkPasswordPolicy(args?.value).join(' ') ||
          'Password does not meet the requirements.',
      },
    });
  };
}
