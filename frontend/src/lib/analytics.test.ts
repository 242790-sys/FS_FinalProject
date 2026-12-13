import { describe, expect, it } from 'vitest';
import {
  activityPhrase,
  changeDirection,
  changeText,
  humanizeHours,
  nextSort,
  parseRange,
  shortDay,
  sortRows,
  weekLabel,
} from './analytics';

describe('changeText', () => {
  it('describes a rise in words', () => {
    expect(changeText(112, 100, '30d')).toBe('Up 12% vs previous 30 days');
  });

  it('describes a fall in words', () => {
    expect(changeText(46, 50, '7d')).toBe('Down 8% vs previous 7 days');
  });

  it('says when nothing changed', () => {
    expect(changeText(5, 5, '90d')).toBe('No change vs previous 90 days');
    expect(changeText(0, 0, '30d')).toBe('No change vs previous 30 days');
  });

  it('does not divide by a zero previous period', () => {
    expect(changeText(9, 0, '30d')).toBe('Up from 0 in the previous 30 days');
  });

  it('handles a missing previous period', () => {
    expect(changeText(9, null, '30d')).toBe('No earlier data to compare');
    expect(changeText(9, undefined, '30d')).toBe('No earlier data to compare');
  });

  it('never rounds a real change to 0%', () => {
    expect(changeText(1001, 1000, '30d')).toBe('Up less than 1% vs previous 30 days');
  });

  it('gives the arrow direction', () => {
    expect(changeDirection(2, 1)).toBe('up');
    expect(changeDirection(1, 2)).toBe('down');
    expect(changeDirection(1, 1)).toBe('flat');
    expect(changeDirection(1, null)).toBeNull();
  });
});

describe('humanizeHours', () => {
  it.each([
    [null, '—'],
    [undefined, '—'],
    [0.4, 'Under an hour'],
    [1, '1 hour'],
    [6.2, '6 hours'],
    [24, '1 day'],
    [36, '1.5 days'],
    [48, '2 days'],
    [100, '4.2 days'],
  ])('%s hours → %s', (hours, text) => {
    expect(humanizeHours(hours)).toBe(text);
  });
});

describe('range and dates', () => {
  it('parses ?range= and falls back to 30 days', () => {
    expect(parseRange('7d')).toBe('7d');
    expect(parseRange('90d')).toBe('90d');
    expect(parseRange('365d')).toBe('30d');
    expect(parseRange(null)).toBe('30d');
  });

  it('formats calendar days without a time-zone shift', () => {
    expect(shortDay('2026-03-04')).toBe('Mar 4');
    expect(weekLabel('2026-03-02')).toBe('Week of Mar 2');
  });
});

describe('sorting', () => {
  const rows = [
    { id: 'a', views: 5, likes: 1 },
    { id: 'b', views: 9, likes: 1 },
    { id: 'c', views: 1, likes: 3 },
  ];

  it('sorts by a numeric column in either direction, keeping ties stable', () => {
    expect(sortRows(rows, { key: 'views', direction: 'descending' }).map((r) => r.id)).toEqual([
      'b',
      'a',
      'c',
    ]);
    expect(sortRows(rows, { key: 'views', direction: 'ascending' }).map((r) => r.id)).toEqual([
      'c',
      'a',
      'b',
    ]);
    expect(sortRows(rows, { key: 'likes', direction: 'descending' }).map((r) => r.id)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });

  it('flips the current column and starts a new one descending', () => {
    expect(nextSort({ key: 'views', direction: 'descending' }, 'views')).toEqual({
      key: 'views',
      direction: 'ascending',
    });
    expect(nextSort({ key: 'views', direction: 'ascending' }, 'likes')).toEqual({
      key: 'likes',
      direction: 'descending',
    });
  });
});

describe('activityPhrase', () => {
  it('turns action codes into plain words', () => {
    expect(activityPhrase('ARTICLE_APPROVED')).toBe('approved');
    expect(activityPhrase('ARTICLE_CHANGES_REQUESTED')).toBe('asked for changes to');
    expect(activityPhrase('SOMETHING_NEW')).toBe('something new');
  });
});
