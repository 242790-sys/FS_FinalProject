import {
  deriveVisitorKeySecret,
  generateVisitorToken,
  hashVisitorToken,
  isBotUserAgent,
  parseVisitorToken,
  shouldCountView,
  VIEW_DEDUPE_WINDOW_MS,
} from './view-tracking';

describe('visitor tokens and keys', () => {
  const secret = 'x'.repeat(48);

  it('generates 128-bit hex tokens that parse back', () => {
    const t = generateVisitorToken();
    expect(t).toMatch(/^[0-9a-f]{32}$/);
    expect(parseVisitorToken(t)).toBe(t);
    expect(generateVisitorToken()).not.toBe(t);
  });

  it('rejects malformed cookie values', () => {
    for (const bad of [
      undefined,
      null,
      42,
      '',
      'abc',
      'G'.repeat(32),
      'a'.repeat(33),
    ]) {
      expect(parseVisitorToken(bad)).toBeNull();
    }
  });

  it('hashes with a key derived from the secret (64 hex chars, stable, never the raw token)', () => {
    const key = deriveVisitorKeySecret(secret);
    const t = 'a'.repeat(32);
    const h = hashVisitorToken(t, key);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(hashVisitorToken(t, deriveVisitorKeySecret(secret)));
    expect(h).not.toContain(t);
    expect(hashVisitorToken('b'.repeat(32), key)).not.toBe(h);
  });

  it('a different secret gives a different key, and the derived key is not the secret', () => {
    const t = 'a'.repeat(32);
    expect(hashVisitorToken(t, deriveVisitorKeySecret(secret))).not.toBe(
      hashVisitorToken(t, deriveVisitorKeySecret('y'.repeat(48))),
    );
    expect(deriveVisitorKeySecret(secret).toString('utf8')).not.toBe(secret);
  });
});

describe('isBotUserAgent', () => {
  it.each([
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0)',
    'Baiduspider+(+http://www.baidu.com/search/spider.htm)',
    'SomeCrawler/1.0',
    'facebookexternalhit/1.1 BOT',
  ])('flags %s', (ua) => expect(isBotUserAgent(ua)).toBe(true));

  it.each([
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
    '',
    undefined,
    null,
  ])('lets %p through', (ua) => expect(isBotUserAgent(ua)).toBe(false));
});

describe('shouldCountView (30-minute dedupe window)', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it('counts the first view', () => {
    expect(shouldCountView(null, now)).toBe(true);
  });

  it('ignores a repeat inside the window', () => {
    expect(shouldCountView(ago(0), now)).toBe(false);
    expect(shouldCountView(ago(29 * 60_000), now)).toBe(false);
    expect(shouldCountView(ago(VIEW_DEDUPE_WINDOW_MS - 1), now)).toBe(false);
  });

  it('counts again once 30 minutes have passed', () => {
    expect(shouldCountView(ago(VIEW_DEDUPE_WINDOW_MS), now)).toBe(true);
    expect(shouldCountView(ago(2 * 3_600_000), now)).toBe(true);
  });

  it('supports a custom window', () => {
    expect(shouldCountView(ago(5_000), now, 10_000)).toBe(false);
    expect(shouldCountView(ago(10_000), now, 10_000)).toBe(true);
  });
});
