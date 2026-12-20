import type {
  AiAcceptanceInput,
  AiMetrics,
  AiSuggestion,
  ArticleAiSummary,
  RelatedArticles,
} from '../types';
import { api } from './client';

/** Runs the classifier on the saved story. 503 `AI_UNAVAILABLE` when the AI service is down. */
export async function suggestForArticle(articleId: string): Promise<AiSuggestion> {
  const res = await api.post<AiSuggestion>(`/articles/${encodeURIComponent(articleId)}/ai/suggest`);
  return res.data;
}

/** Records which parts of a suggestion the writer used (best-effort). */
export async function recordSuggestionUse(
  suggestionId: string,
  input: AiAcceptanceInput,
): Promise<void> {
  await api.patch(`/ai/suggestions/${encodeURIComponent(suggestionId)}`, input);
}

/** The newest stored suggestion for a story (review workspace context). 404 when there is none. */
export async function getLatestSuggestion(articleId: string): Promise<AiSuggestion> {
  const res = await api.get<AiSuggestion>(`/articles/${encodeURIComponent(articleId)}/ai/latest`);
  return res.data;
}

/** Up to 4 related published stories (AI similarity, or the tag/category fallback). */
export async function getRelatedArticles(articleId: string): Promise<RelatedArticles> {
  const res = await api.get<RelatedArticles>(`/articles/${encodeURIComponent(articleId)}/related`);
  return res.data;
}

/** A rate as the backend sends it: counts plus `rate` (0–1, or null with no data). */
interface ApiRate {
  numerator: number;
  denominator: number;
  rate: number | null;
}

/** Raw `GET /admin/ai/metrics` response from the backend. */
interface ApiAiMetrics {
  modelVersion: string | null;
  suggestions: number;
  categoryAcceptance: ApiRate;
  tagAcceptance: ApiRate;
  agreement: ApiRate;
  byLabel: Array<{
    label: string;
    suggestions: number;
    categoryAcceptance: ApiRate;
    agreement: ApiRate;
  }>;
}

export function toAiMetrics(raw: ApiAiMetrics): AiMetrics {
  return {
    modelVersion: raw.modelVersion,
    suggestions: raw.suggestions,
    categoryAcceptanceRate: raw.categoryAcceptance?.rate ?? null,
    tagAcceptanceRate: raw.tagAcceptance?.rate ?? null,
    agreementRate: raw.agreement?.rate ?? null,
    byLabel: (raw.byLabel ?? []).map((l) => ({
      label: l.label,
      suggested: l.suggestions,
      accepted: l.categoryAcceptance?.numerator ?? 0,
      agreed: l.agreement?.numerator ?? 0,
    })),
  };
}

export async function getAiMetrics(): Promise<AiMetrics> {
  const res = await api.get<ApiAiMetrics>('/admin/ai/metrics');
  return toAiMetrics(res.data);
}

/** The stored AI summary for editors, or null. Costs nothing. */
export async function getArticleSummary(articleId: string): Promise<ArticleAiSummary | null> {
  const res = await api.get<{ summary: ArticleAiSummary | null }>(
    `/articles/${encodeURIComponent(articleId)}/ai/summary`,
  );
  return res.data.summary;
}

/** Asks a hosted model for a summary. 429 `AI_SUMMARY_LIMIT`, 503 `AI_SUMMARY_UNAVAILABLE`. */
export async function summariseArticle(articleId: string): Promise<ArticleAiSummary> {
  const res = await api.post<ArticleAiSummary>(
    `/articles/${encodeURIComponent(articleId)}/ai/summary`,
  );
  return res.data;
}
