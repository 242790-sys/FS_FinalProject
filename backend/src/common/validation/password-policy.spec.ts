import { checkPasswordPolicy } from './password-policy';

describe('checkPasswordPolicy', () => {
  it('accepts 8+ chars with a letter and a digit', () => {
    expect(checkPasswordPolicy('abcdefg1')).toEqual([]);
    expect(checkPasswordPolicy('Correct horse 9')).toEqual([]);
  });

  it('rejects short passwords', () => {
    expect(checkPasswordPolicy('abc12')).toContain(
      'Password must be at least 8 characters.',
    );
  });

  it('requires a letter and a digit', () => {
    expect(checkPasswordPolicy('12345678')).toContain(
      'Password must contain at least one letter.',
    );
    expect(checkPasswordPolicy('abcdefgh')).toContain(
      'Password must contain at least one digit.',
    );
  });

  it('rejects passwords over 72 bytes (bcrypt limit), counting multi-byte chars', () => {
    expect(checkPasswordPolicy('a1' + 'x'.repeat(70))).toEqual([]);
    expect(checkPasswordPolicy('a1' + 'x'.repeat(71)).join(' ')).toMatch(
      /too long/,
    );
    // 30 × "é" = 60 bytes + 13 ascii = 73 bytes, though only 43 characters.
    expect(
      checkPasswordPolicy('é'.repeat(30) + 'abcdefghijk12').join(' '),
    ).toMatch(/too long/);
  });

  it('rejects non-strings', () => {
    expect(checkPasswordPolicy(undefined)).toEqual(['Password is required.']);
  });
});
