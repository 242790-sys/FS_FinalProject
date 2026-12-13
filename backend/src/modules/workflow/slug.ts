import { slugify } from '../../common/utils/slugify';

/** Room left for a "-NN" suffix inside articles.slug varchar(180). */
export const SLUG_BASE_MAX = 170;

/** Base slug for a published article; never empty. */
export function baseSlug(title: string): string {
  return slugify(title, SLUG_BASE_MAX) || 'article';
}

/** `base`, or `base-2`, `base-3`, … — the first one not in `taken`. */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
