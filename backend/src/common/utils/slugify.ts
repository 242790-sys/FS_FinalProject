/**
 * Lowercase ASCII slug: accents removed, anything else non-alphanumeric collapsed to "-".
 * Cut to `maxLength` without leaving a trailing dash. May return "" (e.g. for "!!!").
 */
export function slugify(input: string, maxLength = 180): string {
  const slug = input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.slice(0, maxLength).replace(/-+$/g, '');
}
