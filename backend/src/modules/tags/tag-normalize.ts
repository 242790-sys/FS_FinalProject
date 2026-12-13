import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception';
import { slugify } from '../../common/utils/slugify';

export const MAX_TAGS_PER_ARTICLE = 5;
export const TAG_NAME_MAX = 40;
export const TAG_SLUG_MAX = 50;

export interface NormalizedTag {
  /** Display name: trimmed, inner whitespace collapsed, leading "#" removed. */
  name: string;
  /** Identity: lowercase ASCII slug. */
  slug: string;
}

/** Normalises one free-text tag. Returns null when nothing usable is left (e.g. "  ", "!!!"). */
export function normalizeTag(raw: string): NormalizedTag | null {
  const name = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^#+\s*/, '')
    .slice(0, TAG_NAME_MAX)
    .trim();
  const slug = slugify(name, TAG_SLUG_MAX);
  if (!slug) return null;
  return { name, slug };
}

/**
 * Normalises and de-duplicates (by slug, first spelling wins) a list of tags.
 * Throws 400 VALIDATION_ERROR for an unusable tag and 400 TOO_MANY_TAGS above the limit.
 */
export function normalizeTagList(raw: readonly string[]): NormalizedTag[] {
  const bySlug = new Map<string, NormalizedTag>();
  raw.forEach((value, index) => {
    const tag = normalizeTag(value);
    if (!tag) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        `Tag "${value.trim()}" needs at least one letter or digit.`,
        [{ field: `tags.${index}`, message: 'Use letters or digits.' }],
      );
    }
    if (!bySlug.has(tag.slug)) bySlug.set(tag.slug, tag);
  });
  if (bySlug.size > MAX_TAGS_PER_ARTICLE) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      'TOO_MANY_TAGS',
      `An article can have at most ${MAX_TAGS_PER_ARTICLE} tags. Remove ${bySlug.size - MAX_TAGS_PER_ARTICLE} and try again.`,
      [
        {
          field: 'tags',
          message: `At most ${MAX_TAGS_PER_ARTICLE} tags.`,
        },
      ],
    );
  }
  return [...bySlug.values()];
}
