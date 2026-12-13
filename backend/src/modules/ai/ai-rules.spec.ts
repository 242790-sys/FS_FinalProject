import {
  acceptedSubset,
  buildMetrics,
  categoriesByLabel,
  clampConfidence,
  isLowConfidence,
  LabelAggregate,
  mapLabel,
  normalizeSuggestedTags,
  orderAiIds,
  rankFallback,
  rate,
  toSuggestionView,
} from './ai-rules';

const CATEGORIES = [
  { id: 'c-tech', name: 'Technology', aiLabel: 'tech' },
  { id: 'c-biz', name: 'Business', aiLabel: 'Business' },
  { id: 'c-health', name: 'Health', aiLabel: null },
];
const byLabel = categoriesByLabel(CATEGORIES);

describe('label → category mapping', () => {
  it('maps a model label to the category with that ai_label (case-insensitive)', () => {
    expect(mapLabel({ label: 'tech', confidence: 0.87 }, byLabel)).toEqual({
      label: 'tech',
      categoryId: 'c-tech',
      name: 'Technology',
      confidence: 0.87,
    });
    expect(mapLabel({ label: 'business', confidence: 0.1 }, byLabel)).toEqual(
      expect.objectContaining({ categoryId: 'c-biz', name: 'Business' }),
    );
  });

  it('keeps an unmapped label with a null category; categories without ai_label never match', () => {
    expect(mapLabel({ label: 'sport', confidence: 0.5 }, byLabel)).toEqual({
      label: 'sport',
      categoryId: null,
      name: null,
      confidence: 0.5,
    });
    expect(byLabel.size).toBe(2);
  });

  it('clamps confidence to [0, 1] with three decimals', () => {
    expect(clampConfidence(1.7)).toBe(1);
    expect(clampConfidence(-2)).toBe(0);
    expect(clampConfidence(Number.NaN)).toBe(0);
    expect(clampConfidence(0.12345)).toBe(0.123);
  });
});

describe('low confidence', () => {
  it('is true below the threshold or without a category', () => {
    expect(isLowConfidence({ confidence: 0.44 }, 0.45)).toBe(true);
    expect(isLowConfidence({ confidence: 0.45 }, 0.45)).toBe(false);
    expect(isLowConfidence(null, 0.45)).toBe(true);
  });

  it('is part of the suggestion view, with alternatives mapped too', () => {
    const view = toSuggestionView(
      {
        id: 's1',
        articleId: 'a1',
        modelVersion: 'm',
        suggestedCategory: 'tech',
        categoryConfidence: 0.3,
        alternativeCategories: [
          { label: 'business', confidence: 0.25 },
          { label: 'politics', confidence: 0.2 },
          { label: 'sport', confidence: 0.15 },
          { label: 'entertainment', confidence: 0.1 },
        ],
        suggestedTags: ['ai'],
        acceptedCategory: null,
        acceptedTags: null,
        finalCategoryLabel: null,
        createdAt: new Date(0),
      },
      byLabel,
      0.45,
    );
    expect(view.lowConfidence).toBe(true);
    expect(view.category).toEqual(
      expect.objectContaining({ categoryId: 'c-tech', confidence: 0.3 }),
    );
    expect(view.alternatives).toHaveLength(3);
    expect(view.alternatives[0]).toEqual(
      expect.objectContaining({ label: 'business', categoryId: 'c-biz' }),
    );
    expect(view.alternatives[1].categoryId).toBeNull();
  });
});

describe('tags', () => {
  it('slugifies, de-duplicates, drops empties and keeps at most 5', () => {
    expect(
      normalizeSuggestedTags([
        'Artificial Intelligence',
        'artificial-intelligence',
        '!!!',
        'Machine Learning',
        'Health Care',
        'NHS',
        'Data',
        'Extra',
      ]),
    ).toEqual([
      'artificial-intelligence',
      'machine-learning',
      'health-care',
      'nhs',
      'data',
    ]);
  });

  it('accepted tags are restricted to the suggestion, in suggestion order', () => {
    expect(
      acceptedSubset(
        ['ai', 'health-care', 'nhs'],
        ['NHS', 'Health Care', 'unrelated'],
      ),
    ).toEqual(['health-care', 'nhs']);
  });
});

describe('metrics math', () => {
  const agg = (over: Partial<LabelAggregate>): LabelAggregate => ({
    label: 'tech',
    suggestions: 0,
    decided: 0,
    acceptedCategory: 0,
    suggestedTags: 0,
    acceptedTags: 0,
    compared: 0,
    agreed: 0,
    avgConfidence: 0,
    ...over,
  });

  it('rate is null when there is nothing to measure, else rounded to 3 decimals', () => {
    expect(rate(0, 0).rate).toBeNull();
    expect(rate(2, 3)).toEqual({ numerator: 2, denominator: 3, rate: 0.667 });
  });

  it('totals and per-label rates', () => {
    const m = buildMetrics(
      [
        agg({
          label: 'tech',
          suggestions: 4,
          decided: 3,
          acceptedCategory: 2,
          suggestedTags: 10,
          acceptedTags: 4,
          compared: 2,
          agreed: 2,
          avgConfidence: 0.8,
        }),
        agg({
          label: 'sport',
          suggestions: 2,
          decided: 1,
          acceptedCategory: 0,
          suggestedTags: 5,
          acceptedTags: 1,
          compared: 2,
          agreed: 0,
          avgConfidence: 0.4,
        }),
      ],
      byLabel,
      'tfidf-lr-1',
    );
    expect(m.modelVersion).toBe('tfidf-lr-1');
    expect(m.aiStatus).toBe('up');
    expect(m.suggestions).toBe(6);
    expect(m.categoryAcceptance).toEqual({
      numerator: 2,
      denominator: 4,
      rate: 0.5,
    });
    expect(m.tagAcceptance).toEqual({
      numerator: 5,
      denominator: 15,
      rate: 0.333,
    });
    expect(m.agreement).toEqual({ numerator: 2, denominator: 4, rate: 0.5 });
    expect(m.byLabel.map((l) => l.label)).toEqual(['tech', 'sport']);
    expect(m.byLabel[0]).toEqual(
      expect.objectContaining({
        categoryId: 'c-tech',
        name: 'Technology',
        categoryAcceptance: { numerator: 2, denominator: 3, rate: 0.667 },
        agreement: { numerator: 2, denominator: 2, rate: 1 },
      }),
    );
    expect(m.byLabel[1].name).toBeNull();
  });

  it('no data and AI down', () => {
    const m = buildMetrics([], byLabel, null);
    expect(m).toEqual(
      expect.objectContaining({
        modelVersion: null,
        aiStatus: 'down',
        suggestions: 0,
        byLabel: [],
      }),
    );
    expect(m.categoryAcceptance.rate).toBeNull();
  });
});

describe('related ordering', () => {
  const d = (iso: string) => new Date(iso);

  it('fallback: most shared tags, then same category, then newest; never self or unrelated', () => {
    const ids = rankFallback(
      [
        {
          id: 'self',
          sharedTags: 5,
          sameCategory: true,
          publishedAt: d('2026-12-01'),
        },
        {
          id: 'cat-new',
          sharedTags: 0,
          sameCategory: true,
          publishedAt: d('2026-12-10'),
        },
        {
          id: 'tags1-cat',
          sharedTags: 1,
          sameCategory: true,
          publishedAt: d('2026-01-01'),
        },
        {
          id: 'tags2-old',
          sharedTags: 2,
          sameCategory: false,
          publishedAt: d('2025-01-01'),
        },
        {
          id: 'tags1-nocat',
          sharedTags: 1,
          sameCategory: false,
          publishedAt: d('2026-12-12'),
        },
        {
          id: 'unrelated',
          sharedTags: 0,
          sameCategory: false,
          publishedAt: d('2026-12-13'),
        },
        {
          id: 'cat-old',
          sharedTags: 0,
          sameCategory: true,
          publishedAt: d('2024-01-01'),
        },
      ],
      'self',
    );
    expect(ids).toEqual(['tags2-old', 'tags1-cat', 'tags1-nocat', 'cat-new']);
  });

  it('AI ids keep the AI order, skip self, unknown/unpublished ids and duplicates', () => {
    expect(
      orderAiIds(
        [
          { articleId: 'b' },
          { articleId: 'self' },
          { articleId: 'draft' },
          { articleId: 'a' },
          { articleId: 'b' },
          { articleId: 'c' },
          { articleId: 'd' },
          { articleId: 'e' },
        ],
        new Set(['a', 'b', 'c', 'd', 'e', 'self']),
        'self',
      ),
    ).toEqual(['b', 'a', 'c', 'd']);
  });
});
