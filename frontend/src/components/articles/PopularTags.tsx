import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { listPopularTags } from '../../api/tags';
import type { PopularTag } from '../../types';
import './PopularTags.css';

/** Right-rail list of popular tags as links to their topic pages. */
export function PopularTags({
  title = 'Popular tags',
  exclude,
}: {
  title?: string;
  exclude?: string;
}) {
  const [tags, setTags] = useState<PopularTag[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listPopularTags()
      .then((t) => !cancelled && setTags(t))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const shown = (tags ?? []).filter((t) => t.slug !== exclude).slice(0, 15);

  return (
    <section className="rail-section" aria-labelledby="popular-tags-heading">
      <h2 id="popular-tags-heading">{title}</h2>
      {failed ? (
        <p>Couldn't load tags right now.</p>
      ) : tags === null ? (
        <p>Loading tags…</p>
      ) : shown.length === 0 ? (
        <p>No tags yet.</p>
      ) : (
        <ul className="tag-links">
          {shown.map((t) => (
            <li key={t.id}>
              <Link to={`/tag/${t.slug}`} className="tag-link">
                {t.name}
                <span className="visually-hidden">, {t.count} stories</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
