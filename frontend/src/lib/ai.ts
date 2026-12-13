import type { AiAcceptanceInput, AiCategoryGuess, AiSuggestion } from '../types';
import { countWords, normalizeTag } from './articles';

/** The classifier needs a title and roughly this many words of story (docs/07 §4.2). */
export const AI_MIN_WORDS = 50;

export const AI_UNAVAILABLE_MESSAGE =
  'Suggestions are unavailable right now. You can still choose a category yourself.';
export const AI_NOTE = 'Suggestions are optional. Editors decide what gets published.';
export const AI_UNMAPPED_MESSAGE =
  "This label doesn't match a Sonder category yet, so it can't be used. Choose a category yourself.";

/** 0.874 → "87%". */
export function percent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${Math.round(value * 100)}%`;
}

/** The category's Sonder name, or the model's raw label when it isn't mapped. */
export function guessName(g: Pick<AiCategoryGuess, 'name' | 'label'>): string {
  return g.name ?? g.label;
}

/** Why "Suggest category & tags" can't run yet, or null when it can. */
export function suggestBlocker(title: string, bodyHtml: string): string | null {
  const words = countWords(bodyHtml);
  const needsTitle = !title.trim();
  const needsWords = words < AI_MIN_WORDS;
  if (needsTitle && needsWords) {
    return `Add a title and at least ${AI_MIN_WORDS} words to get suggestions. You have ${words} so far.`;
  }
  if (needsTitle) return 'Add a title to get suggestions.';
  if (needsWords) {
    return `Write at least ${AI_MIN_WORDS} words to get suggestions. You have ${words} so far.`;
  }
  return null;
}

/** Same comparison TagInput uses, so "Machine Learning" and "machine learning" match. */
export function hasTag(tags: string[], tag: string): boolean {
  const t = normalizeTag(tag);
  return tags.some((x) => normalizeTag(x) === t);
}

/**
 * What the writer actually kept from a suggestion, measured against the saved story:
 * the suggested category counts if they clicked Use and it's still the category;
 * a tag counts if they added it with "+" and it's still on the story.
 */
export function acceptancePayload(
  suggestion: Pick<AiSuggestion, 'category'>,
  used: { category: boolean; tags: string[] },
  saved: { categoryId: string | null; tags: string[] },
): AiAcceptanceInput {
  const suggestedId = suggestion.category?.categoryId ?? null;
  return {
    acceptedCategory: used.category && !!suggestedId && saved.categoryId === suggestedId,
    acceptedTags: used.tags.filter((t) => hasTag(saved.tags, t)),
  };
}

/** "AI suggested: Technology, 87% · tags ai, health" for the review workspace. */
export function contextLine(
  s: Pick<AiSuggestion, 'category' | 'alternatives' | 'tags' | 'lowConfidence'>,
) {
  const top = s.category ?? s.alternatives[0] ?? null;
  const category = top
    ? `${guessName(top)}, ${percent(top.confidence)}${s.lowConfidence ? ' (low confidence)' : ''}`
    : 'no category';
  const tags = s.tags.length ? ` · tags ${s.tags.join(', ')}` : '';
  return `AI suggested: ${category}${tags}`;
}
