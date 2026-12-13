import { describe, expect, it } from 'vitest';
import { toAiMetrics } from './ai';

const r = (numerator: number, denominator: number) => ({
  numerator,
  denominator,
  rate: denominator ? numerator / denominator : null,
});

describe('toAiMetrics', () => {
  it('maps the backend metrics shape onto the page model', () => {
    const m = toAiMetrics({
      modelVersion: 'tfidf-lr-2026.12',
      suggestions: 8,
      categoryAcceptance: r(3, 4),
      tagAcceptance: r(2, 10),
      agreement: r(0, 0),
      byLabel: [{ label: 'tech', suggestions: 5, categoryAcceptance: r(2, 3), agreement: r(4, 5) }],
    });
    expect(m).toEqual({
      modelVersion: 'tfidf-lr-2026.12',
      suggestions: 8,
      categoryAcceptanceRate: 0.75,
      tagAcceptanceRate: 0.2,
      agreementRate: null,
      byLabel: [{ label: 'tech', suggested: 5, accepted: 2, agreed: 4 }],
    });
  });
});
