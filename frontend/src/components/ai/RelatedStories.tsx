import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getRelatedArticles } from '../../api/ai';
import type { ArticleSummary } from '../../types';
import './RelatedStories.css';

/**
 * "Related stories" for readers (docs/07 §4.1). The server picks them by AI similarity or a
 * tag/category fallback; readers don't need to know which. Hidden when there are none or the
 * request fails.
 */
export function RelatedStories({ articleId }: { articleId: string }) {
  const [result, setResult] = useState<{ id: string; items: ArticleSummary[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRelatedArticles(articleId)
      .then((r) => !cancelled && setResult({ id: articleId, items: r.items ?? [] }))
      .catch(() => !cancelled && setResult({ id: articleId, items: [] }));
    return () => {
      cancelled = true;
    };
  }, [articleId]);

  const items = result?.id === articleId ? result.items.filter((a) => a.id !== articleId) : [];
  if (items.length === 0) return null;

  return (
    <section className="rail-section related-stories" aria-labelledby="related-stories-heading">
      <h2 id="related-stories-heading">Related stories</h2>
      <ul>
        {items.map((a) => (
          <li key={a.id}>
            {a.slug ? (
              <Link to={`/article/${a.slug}`} className="related-title">
                {a.title}
              </Link>
            ) : (
              <span className="related-title">{a.title}</span>
            )}
            <span className="related-meta">
              {a.author.name}
              <span aria-hidden="true"> · </span>
              {a.readingMinutes} min read
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
