/**
 * M6 demo data: ai_suggestions on seeded articles that went through submit, so
 * `GET /admin/ai/metrics` has numbers. Keys refer to articles in seed-content.ts. The writer
 * is the article's author; `final` = the article's category ai_label is recorded as ground truth.
 * Labels: business, entertainment, politics, sport, tech (docs/06 §2).
 */
export interface SeedAiSuggestion {
  key: string;
  /** Seed article key. */
  article: string;
  suggested: string;
  confidence: number;
  alternatives: { label: string; confidence: number }[];
  tags: string[];
  /** null = the writer never acted on it (e.g. the automatic classification on submit). */
  acceptedCategory: boolean | null;
  acceptedTags: string[] | null;
  /** Hours before the article's submission. */
  hoursBeforeSubmit: number;
}

export const SEED_AI_MODEL_VERSION = 'tfidf-lr-seed';

export const SEED_AI_SUGGESTIONS: readonly SeedAiSuggestion[] = [
  {
    key: 'ai-ferry',
    article: 'wf-review-ferry',
    suggested: 'politics',
    confidence: 0.82,
    alternatives: [
      { label: 'business', confidence: 0.09 },
      { label: 'tech', confidence: 0.05 },
    ],
    tags: ['transport', 'local-government', 'ferries', 'council'],
    acceptedCategory: true,
    acceptedTags: ['transport', 'local-government'],
    hoursBeforeSubmit: 3,
  },
  {
    key: 'ai-esports',
    article: 'wf-review-esports',
    suggested: 'tech',
    confidence: 0.51,
    alternatives: [
      { label: 'sport', confidence: 0.38 },
      { label: 'entertainment', confidence: 0.07 },
    ],
    tags: ['esports', 'gaming', 'schools'],
    acceptedCategory: false,
    acceptedTags: ['esports', 'schools'],
    hoursBeforeSubmit: 2,
  },
  {
    key: 'ai-password-managers',
    article: 'wf-review-password-managers',
    suggested: 'tech',
    confidence: 0.91,
    alternatives: [
      { label: 'business', confidence: 0.04 },
      { label: 'politics', confidence: 0.03 },
    ],
    tags: ['security', 'privacy', 'passwords', 'older-people'],
    acceptedCategory: true,
    acceptedTags: ['security', 'privacy'],
    hoursBeforeSubmit: 1,
  },
  {
    key: 'ai-coworking',
    article: 'wf-changes-coworking',
    suggested: 'business',
    confidence: 0.77,
    alternatives: [
      { label: 'tech', confidence: 0.12 },
      { label: 'politics', confidence: 0.06 },
    ],
    tags: ['work', 'small-business', 'rent', 'offices'],
    acceptedCategory: true,
    acceptedTags: ['work'],
    hoursBeforeSubmit: 5,
  },
  {
    key: 'ai-choir',
    article: 'wf-approved-choir',
    suggested: 'entertainment',
    confidence: 0.68,
    alternatives: [
      { label: 'politics', confidence: 0.15 },
      { label: 'sport', confidence: 0.1 },
    ],
    tags: ['music', 'community', 'choirs'],
    acceptedCategory: true,
    acceptedTags: ['music', 'community'],
    hoursBeforeSubmit: 4,
  },
  {
    key: 'ai-crypto',
    article: 'wf-rejected-crypto',
    suggested: 'tech',
    confidence: 0.39,
    alternatives: [
      { label: 'business', confidence: 0.36 },
      { label: 'politics', confidence: 0.12 },
    ],
    tags: ['payments', 'apps', 'retail'],
    acceptedCategory: false,
    acceptedTags: [],
    hoursBeforeSubmit: 2,
  },
  {
    key: 'ai-corner-shop',
    article: 'biz-corner-shop',
    suggested: 'business',
    confidence: 0.88,
    alternatives: [
      { label: 'politics', confidence: 0.06 },
      { label: 'entertainment', confidence: 0.03 },
    ],
    tags: ['small-business', 'retail', 'rent'],
    acceptedCategory: true,
    acceptedTags: ['small-business', 'retail', 'rent'],
    hoursBeforeSubmit: 6,
  },
  {
    key: 'ai-sunday-league',
    article: 'sport-sunday-league',
    suggested: 'sport',
    confidence: 0.94,
    alternatives: [
      { label: 'entertainment', confidence: 0.03 },
      { label: 'business', confidence: 0.02 },
    ],
    tags: ['football', 'volunteering', 'community'],
    acceptedCategory: null,
    acceptedTags: null,
    hoursBeforeSubmit: 0,
  },
];
