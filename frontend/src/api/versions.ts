import type { ArticleDetail, ArticleVersion, ArticleVersionSummary } from '../types';
import { api } from './client';

const enc = encodeURIComponent;

/** Every version of an article, newest first. Author, editors and admins. */
export async function listVersions(articleId: string): Promise<ArticleVersionSummary[]> {
  const res = await api.get<ArticleVersionSummary[]>(`/articles/${enc(articleId)}/versions`);
  return res.data;
}

/** The full snapshot of one version. */
export async function getVersion(articleId: string, n: number): Promise<ArticleVersion> {
  const res = await api.get<ArticleVersion>(`/articles/${enc(articleId)}/versions/${n}`);
  return res.data;
}

/**
 * Copies version `n` back into the article as a new version (201). Author while the story
 * is editable, or an admin; 409 `ARTICLE_LOCKED` otherwise.
 */
export async function restoreVersion(articleId: string, n: number): Promise<ArticleDetail> {
  const res = await api.post<ArticleDetail>(`/articles/${enc(articleId)}/versions/${n}/restore`);
  return res.data;
}
