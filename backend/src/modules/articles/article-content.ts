import {
  htmlToText,
  readingMinutes,
  sanitizeArticleHtml,
} from '../../common/utils/html';

export interface ArticleContent {
  bodyHtml: string;
  bodyText: string;
  readingMinutes: number;
}

/** Sanitises the body and derives the plain text and reading time stored alongside it. */
export function buildArticleContent(rawHtml: string): ArticleContent {
  const bodyHtml = sanitizeArticleHtml(rawHtml);
  const bodyText = htmlToText(bodyHtml);
  return { bodyHtml, bodyText, readingMinutes: readingMinutes(bodyText) };
}
