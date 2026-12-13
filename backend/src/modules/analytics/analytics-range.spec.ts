import {
  dateKey,
  dayKeys,
  fillBuckets,
  resolveRange,
  startOfIsoWeek,
  startOfUtcDay,
  toCount,
  weekKeys,
} from './analytics-range';

const at = (s: string) => new Date(s);

describe('resolveRange', () => {
  // Thursday 2026-12-10, late evening UTC.
  const now = at('2026-12-10T22:15:00.000Z');

  it.each([
    ['7d', 7, '2026-12-04T00:00:00.000Z'],
    ['30d', 30, '2026-11-11T00:00:00.000Z'],
    ['90d', 90, '2026-09-12T00:00:00.000Z'],
  ] as const)(
    '%s covers %i whole UTC days ending today',
    (range, days, from) => {
      const r = resolveRange(range, now);
      expect(r.days).toBe(days);
      expect(r.from.toISOString()).toBe(from);
      expect(r.to.toISOString()).toBe('2026-12-11T00:00:00.000Z');
      expect(dayKeys(r.from, r.to)).toHaveLength(days);
      expect(dayKeys(r.from, r.to).at(-1)).toBe('2026-12-10');
    },
  );

  it('previous period is the same length and ends where the range starts', () => {
    const r = resolveRange('7d', now);
    expect(r.previousTo.getTime()).toBe(r.from.getTime());
    expect(r.previousFrom.toISOString()).toBe('2026-11-27T00:00:00.000Z');
    expect(r.from.getTime() - r.previousFrom.getTime()).toBe(
      r.to.getTime() - r.from.getTime(),
    );
  });

  it('uses UTC day boundaries, not the local time zone', () => {
    // 00:30 UTC on the 11th is still the 10th in UTC-5, but the range ends on the 11th.
    const r = resolveRange('7d', at('2026-12-11T00:30:00.000Z'));
    expect(r.to.toISOString()).toBe('2026-12-12T00:00:00.000Z');
    // One millisecond before midnight UTC still belongs to the 10th.
    const r2 = resolveRange('7d', at('2026-12-10T23:59:59.999Z'));
    expect(r2.to.toISOString()).toBe('2026-12-11T00:00:00.000Z');
  });
});

describe('ISO weeks (Monday, UTC)', () => {
  it.each([
    ['2026-12-07T00:00:00.000Z', '2026-12-07'], // Monday itself
    ['2026-12-10T12:00:00.000Z', '2026-12-07'], // Thursday
    ['2026-12-13T23:59:59.999Z', '2026-12-07'], // Sunday night → previous Monday
    ['2026-12-14T00:00:00.000Z', '2026-12-14'], // next Monday
    ['2027-01-01T08:00:00.000Z', '2026-12-28'], // across a year boundary
  ])('%s → week of %s', (input, monday) => {
    expect(dateKey(startOfIsoWeek(at(input)))).toBe(monday);
  });

  it('lists every week overlapping the range, partial weeks included', () => {
    const r = resolveRange('7d', at('2026-12-10T10:00:00.000Z')); // Fri 4th … Thu 10th
    expect(weekKeys(r.from, r.to)).toEqual(['2026-11-30', '2026-12-07']);
  });

  it('a range ending on Sunday does not add the next week', () => {
    expect(
      weekKeys(at('2026-12-07T00:00:00.000Z'), at('2026-12-14T00:00:00.000Z')),
    ).toEqual(['2026-12-07']);
  });

  it('30d spans 5 or 6 weeks; empty range gives none', () => {
    const r = resolveRange('30d', at('2026-12-10T10:00:00.000Z'));
    expect(weekKeys(r.from, r.to)).toHaveLength(5);
    expect(weekKeys(r.to, r.to)).toEqual([]);
  });

  it('startOfUtcDay drops the time part', () => {
    expect(startOfUtcDay(at('2026-12-10T23:59:59.999Z')).toISOString()).toBe(
      '2026-12-10T00:00:00.000Z',
    );
  });
});

describe('fillBuckets', () => {
  const keys = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];

  it('fills gaps with 0 and keeps key order', () => {
    const rows = [
      { bucket: '2026-12-03', views: '5' },
      { bucket: '2026-12-01', views: '2' },
    ];
    expect(fillBuckets(keys, rows, ['views'])).toEqual([
      { key: '2026-12-01', views: 2 },
      { key: '2026-12-02', views: 0 },
      { key: '2026-12-03', views: 5 },
      { key: '2026-12-04', views: 0 },
    ]);
  });

  it('treats NULL counts (LEFT JOIN misses) as 0 and ignores rows outside the keys', () => {
    const rows = [
      { bucket: '2026-12-02', a: null, b: '3' },
      { bucket: '2026-11-30', a: '9', b: '9' },
    ];
    const out = fillBuckets(keys, rows, ['a', 'b']);
    expect(out[1]).toEqual({ key: '2026-12-02', a: 0, b: 3 });
    expect(out.reduce((s, x) => s + x.a + x.b, 0)).toBe(3);
  });

  it('accepts Date bucket values (UTC date)', () => {
    const rows = [{ bucket: new Date('2026-12-04T00:00:00.000Z'), n: 1 }];
    expect(fillBuckets(keys, rows, ['n'])[3]).toEqual({
      key: '2026-12-04',
      n: 1,
    });
  });

  it('an empty result is all zeros', () => {
    expect(fillBuckets(keys, [], ['n']).map((b) => b.n)).toEqual([0, 0, 0, 0]);
  });

  it('toCount converts pg bigint strings and rejects garbage', () => {
    expect(toCount('42')).toBe(42);
    expect(toCount(null)).toBe(0);
    expect(toCount('abc')).toBe(0);
  });
});
