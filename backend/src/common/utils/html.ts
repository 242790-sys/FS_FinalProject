import sanitizeHtml from 'sanitize-html';

/** Paths our own uploads are served from (see UploadsController). Only these may be <img src>. */
export const UPLOAD_PUBLIC_PREFIX = '/api/v1/uploads/';
export const UPLOAD_FILE_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

export function isOwnUploadUrl(src: string | undefined): boolean {
  if (!src || !src.startsWith(UPLOAD_PUBLIC_PREFIX)) return false;
  return UPLOAD_FILE_PATTERN.test(src.slice(UPLOAD_PUBLIC_PREFIX.length));
}

const LINK_REL = 'noopener noreferrer nofollow';

/** Allow-list from docs/08-security-and-quality.md §3. Everything else is dropped. */
const ARTICLE_SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'h2',
    'h3',
    'h4',
    'p',
    'br',
    'hr',
    'ul',
    'ol',
    'li',
    'blockquote',
    'pre',
    'code',
    'a',
    'img',
    'strong',
    'em',
    'b',
    'i',
  ],
  allowedAttributes: {
    a: ['href', 'rel', 'title'],
    img: ['src', 'alt', 'title'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: [] },
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, rel: LINK_REL },
    }),
  },
  // Images must point at our own upload path; anything else (remote, data:, javascript:) is removed.
  exclusiveFilter: (frame) =>
    frame.tag === 'img' && !isOwnUploadUrl(frame.attribs.src),
};

/** Sanitises article HTML on the server. Never trust what the editor sends. */
export function sanitizeArticleHtml(html: string): string {
  return sanitizeHtml(html ?? '', ARTICLE_SANITIZE_OPTIONS).trim();
}

const BLOCK_BREAK =
  /<\/(p|h[1-6]|li|blockquote|pre|ul|ol)>|<br\s*\/?>|<hr\s*\/?>/gi;

/** Plain text from (already sanitised) HTML: tags removed, entities decoded, whitespace collapsed. */
export function htmlToText(html: string): string {
  const withBreaks = (html ?? '').replace(BLOCK_BREAK, (m) => `${m} `);
  const text = sanitizeHtml(withBreaks, {
    allowedTags: [],
    allowedAttributes: {},
    nonTextTags: ['script', 'style', 'textarea', 'noscript'],
  });
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&amp;/g, '&');
}

export function countWords(text: string): number {
  const trimmed = (text ?? '').trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export const WORDS_PER_MINUTE = 225;

/** ≈225 wpm, rounded up; 0 only for an empty body. */
export function readingMinutes(text: string): number {
  const words = countWords(text);
  return words === 0 ? 0 : Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
}

export const EXCERPT_FALLBACK_LENGTH = 200;

/** First ~200 characters of the body, cut at a word boundary, with an ellipsis if shortened. */
export function deriveExcerpt(
  text: string,
  maxLength = EXCERPT_FALLBACK_LENGTH,
): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;
  const cut = clean.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s,.;:!?-]+$/, '')}…`;
}
