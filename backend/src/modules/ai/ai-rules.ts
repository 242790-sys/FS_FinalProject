import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception';
import { slugify } from '../../common/utils/slugify';
import { MAX_TAGS_PER_ARTICLE, TAG_SLUG_MAX } from '../tags/tag-normalize';
import { AiLabelScore } from './ai.client';

/**
 * Pure rules for M6 (docs/06-ai-component.md): label → category mapping, response shapes,
 * tag clean-up, acceptance metrics and the related-articles fallback ranking.
 */

export const RELATED_LIMIT = 4;
export const MAX_ALTERNATIVES = 3;
export const MODEL_VERSION_MAX = 40;
export const LABEL_MAX = 60;

export function aiUnavailable(): AppException {
  return new AppException(
    HttpStatus.SERVICE_UNAVAILABLE,
    'AI_UNAVAILABLE',
    "Suggestions aren't available right now. Keep writing; you can choose a category and tags yourself.",
  );
}

export function suggestionNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Suggestion not found.',
  );
}

export interface CategoryRef {
  id: string;
  name: string;
  aiLabel: string | null;
}

export interface MappedLabel {
  label: string;
  /** null when no category has this `ai_label` (e.g. the model knows a label the admin removed). */
  categoryId: string | null;
  name: string | null;
  confidence: number;
}

/** Lower-cased ai_label → category. A category without ai_label is never suggested. */
export function categoriesByLabel(
  categories: readonly CategoryRef[],
): Map<string, CategoryRef> {
  const map = new Map<string, CategoryRef>();
  for (const c of categories) {
    const label = c.aiLabel?.trim().toLowerCase();
    if (label && !map.has(label)) map.set(label, c);
  }
  return map;
}

export function mapLabel(
  score: AiLabelScore,
  byLabel: Map<string, CategoryRef>,
): MappedLabel {
  const category = byLabel.get(score.label.trim().toLowerCase());
  return {
    label: score.label,
    categoryId: category?.id ?? null,
    name: category?.name ?? null,
    confidence: clampConfidence(score.confidence),
  };
}

/** Into [0, 1], three decimals (numeric(4,3)). Non-numbers become 0. */
export function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
}

export function isLowConfidence(
  category: { confidence: number } | null,
  threshold: number,
): boolean {
  return !category || category.confidence < threshold;
}

/** Slug-ish tags: slugified, de-duplicated, empties dropped, at most 5. */
export function normalizeSuggestedTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const slug = slugify(raw, TAG_SLUG_MAX);
    if (slug && !out.includes(slug)) out.push(slug);
    if (out.length === MAX_TAGS_PER_ARTICLE) break;
  }
  return out;
}

/** The tags the writer used, restricted to what was suggested (slugified, suggestion order). */
export function acceptedSubset(
  suggested: readonly string[],
  accepted: readonly string[],
): string[] {
  const wanted = new Set(
    accepted.map((t) => slugify(t, TAG_SLUG_MAX)).filter(Boolean),
  );
  return suggested.filter((t) => wanted.has(t));
}

// ------------------------------------------------------------------ views

export interface StoredSuggestionLike {
  id: string;
  articleId: string;
  modelVersion: string;
  suggestedCategory: string;
  categoryConfidence: number;
  alternativeCategories: AiLabelScore[];
  suggestedTags: string[];
  acceptedCategory: boolean | null;
  acceptedTags: string[] | null;
  finalCategoryLabel: string | null;
  createdAt: Date;
}

export interface SuggestionView {
  id: string;
  articleId: string;
  modelVersion: string;
  category: MappedLabel | null;
  alternatives: MappedLabel[];
  tags: string[];
  lowConfidence: boolean;
  acceptedCategory: boolean | null;
  acceptedTags: string[] | null;
  finalCategoryLabel: string | null;
  createdAt: Date;
}

export interface RelatedRef {
  id: string;
  title: string;
  slug: string | null;
  score: number;
}

export interface SuggestResponse extends SuggestionView {
  related: RelatedRef[];
}

export function toSuggestionView(
  row: StoredSuggestionLike,
  byLabel: Map<string, CategoryRef>,
  threshold: number,
): SuggestionView {
  const category = row.suggestedCategory
    ? mapLabel(
        { label: row.suggestedCategory, confidence: row.categoryConfidence },
        byLabel,
      )
    : null;
  return {
    id: row.id,
    articleId: row.articleId,
    modelVersion: row.modelVersion,
    category,
    alternatives: (row.alternativeCategories ?? [])
      .slice(0, MAX_ALTERNATIVES)
      .map((a) => mapLabel(a, byLabel)),
    tags: row.suggestedTags ?? [],
    lowConfidence: isLowConfidence(category, threshold),
    acceptedCategory: row.acceptedCategory,
    acceptedTags: row.acceptedTags,
    finalCategoryLabel: row.finalCategoryLabel,
    createdAt: row.createdAt,
  };
}

// ---------------------------------------------------------------- metrics

/** One row per suggested label, aggregated in SQL. */
export interface LabelAggregate {
  label: string;
  suggestions: number;
  /** Rows where the writer acted (accepted_category IS NOT NULL). */
  decided: number;
  acceptedCategory: number;
  /** Tag counts over rows where the writer acted (accepted_tags IS NOT NULL). */
  suggestedTags: number;
  acceptedTags: number;
  /** Rows with a final_category_label (submitted articles). */
  compared: number;
  agreed: number;
  avgConfidence: number;
}

export interface RateBlock {
  numerator: number;
  denominator: number;
  /** numerator ÷ denominator rounded to 3 decimals; null when nothing to measure. */
  rate: number | null;
}

export interface LabelMetrics {
  label: string;
  categoryId: string | null;
  name: string | null;
  suggestions: number;
  avgConfidence: number;
  categoryAcceptance: RateBlock;
  tagAcceptance: RateBlock;
  agreement: RateBlock;
}

export interface AiMetrics {
  modelVersion: string | null;
  aiStatus: 'up' | 'down';
  suggestions: number;
  /** accepted_category = true ÷ suggestions the writer acted on. */
  categoryAcceptance: RateBlock;
  /** Accepted tags ÷ suggested tags, over suggestions the writer acted on. */
  tagAcceptance: RateBlock;
  /** suggested_category = final_category_label ÷ suggestions with a final label (submitted). */
  agreement: RateBlock;
  byLabel: LabelMetrics[];
}

export function rate(numerator: number, denominator: number): RateBlock {
  return {
    numerator,
    denominator,
    rate:
      denominator > 0
        ? Math.round((numerator / denominator) * 1000) / 1000
        : null,
  };
}

export function buildMetrics(
  rows: readonly LabelAggregate[],
  byLabel: Map<string, CategoryRef>,
  modelVersion: string | null,
): AiMetrics {
  const sum = (pick: (r: LabelAggregate) => number) =>
    rows.reduce((acc, r) => acc + pick(r), 0);
  const perLabel = [...rows]
    .sort(
      (a, b) => b.suggestions - a.suggestions || a.label.localeCompare(b.label),
    )
    .map((r): LabelMetrics => {
      const category = byLabel.get(r.label.trim().toLowerCase());
      return {
        label: r.label,
        categoryId: category?.id ?? null,
        name: category?.name ?? null,
        suggestions: r.suggestions,
        avgConfidence: clampConfidence(r.avgConfidence),
        categoryAcceptance: rate(r.acceptedCategory, r.decided),
        tagAcceptance: rate(r.acceptedTags, r.suggestedTags),
        agreement: rate(r.agreed, r.compared),
      };
    });
  return {
    modelVersion,
    aiStatus: modelVersion === null ? 'down' : 'up',
    suggestions: sum((r) => r.suggestions),
    categoryAcceptance: rate(
      sum((r) => r.acceptedCategory),
      sum((r) => r.decided),
    ),
    tagAcceptance: rate(
      sum((r) => r.acceptedTags),
      sum((r) => r.suggestedTags),
    ),
    agreement: rate(
      sum((r) => r.agreed),
      sum((r) => r.compared),
    ),
    byLabel: perLabel,
  };
}

// ---------------------------------------------------------------- related

export interface FallbackCandidate {
  id: string;
  sharedTags: number;
  sameCategory: boolean;
  publishedAt: Date;
}

/**
 * NFR-09 fallback: candidates sharing at least one tag or the category, ordered by most shared
 * tags, then same category, then newest (id as a stable tie-break). The article itself is excluded.
 */
export function rankFallback(
  candidates: readonly FallbackCandidate[],
  selfId: string,
  limit = RELATED_LIMIT,
): string[] {
  return candidates
    .filter((c) => c.id !== selfId && (c.sharedTags > 0 || c.sameCategory))
    .sort(
      (a, b) =>
        b.sharedTags - a.sharedTags ||
        Number(b.sameCategory) - Number(a.sameCategory) ||
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime() ||
        b.id.localeCompare(a.id),
    )
    .slice(0, limit)
    .map((c) => c.id);
}

/** AI ids → known published ids, keeping the AI's order, no duplicates, never the article itself. */
export function orderAiIds(
  items: readonly { articleId: string }[],
  published: ReadonlySet<string>,
  selfId: string | null,
  limit = RELATED_LIMIT,
): string[] {
  const out: string[] = [];
  for (const { articleId } of items) {
    if (articleId === selfId || !published.has(articleId)) continue;
    if (!out.includes(articleId)) out.push(articleId);
    if (out.length === limit) break;
  }
  return out;
}
