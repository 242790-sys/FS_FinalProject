import { checkAdminInput, isLocalDatabase } from './admin-rules';

describe('administrator details', () => {
  const good = {
    name: 'Site Owner',
    email: 'owner@mysite.io',
    password: 'river-Lamp 48 quietly',
  };

  it('accepts a long password with letters, digits and a symbol', () => {
    expect(checkAdminInput(good)).toEqual([]);
  });

  it.each([
    ['too short', 'Ab1!short'],
    ['no digit', 'river-Lamp quietly now'],
    ['no symbol', 'riverLamp48quietlyNow'],
    ['a common word', 'my-Password 4812 here'],
    ['the email name', 'owner-is-me 4812 ok'],
  ])('rejects a password with %s', (_label, password) => {
    expect(checkAdminInput({ ...good, password }).length).toBeGreaterThan(0);
  });

  it('rejects demo and invalid addresses and a missing name', () => {
    expect(checkAdminInput({ ...good, email: 'admin@sonder.test' })).toEqual([
      'ADMIN_EMAIL must be a real address, not a demo one.',
    ]);
    expect(checkAdminInput({ ...good, email: 'nope' }).length).toBe(1);
    expect(checkAdminInput({ ...good, name: ' ' }).length).toBe(1);
    expect(checkAdminInput({}).length).toBeGreaterThan(2);
  });
});

describe('isLocalDatabase', () => {
  it.each([
    ['postgres://u:p@localhost:5432/sonder', true],
    ['postgres://u:p@127.0.0.1/sonder', true],
    ['postgres://u:p@[::1]:5432/sonder', true],
    ['postgres://u:p@aws-0-eu-west-1.pooler.supabase.com:5432/postgres', false],
    ['not a url', false],
  ])('%s → %s', (url, local) => {
    expect(isLocalDatabase(url)).toBe(local);
  });
});
