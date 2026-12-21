import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { listCategories } from '../../api/categories';
import { ArticleFeed } from '../../components/articles/ArticleFeed';
import { PopularTags } from '../../components/articles/PopularTags';
import { RightRailContent } from '../../components/layout/RightRail';
import { ButtonLink } from '../../components/ui/Button';
import { TabNav } from '../../components/ui/TabNav';
import { useAuth } from '../../context/auth';
import { WRITE_ROLES } from '../../routes/navigation';
import type { ArticleListQuery } from '../../api/articles';
import type { Category } from '../../types';

/** Home feed (docs/07 §4.1): Latest · Popular · one tab per category. */
export function HomePage() {
  const { user } = useAuth();
  const canWrite = !!user && WRITE_ROLES.includes(user.role);
  const [params] = useSearchParams();
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    let cancelled = false;
    listCategories()
      .then((c) => !cancelled && setCategories(c))
      .catch(() => undefined); // The Latest/Popular tabs still work without categories.
    return () => {
      cancelled = true;
    };
  }, []);

  const categorySlug = params.get('category');
  const popular = params.get('feed') === 'popular';
  const current = categorySlug ? `c:${categorySlug}` : popular ? 'popular' : 'latest';
  const category = categories.find((c) => c.slug === categorySlug);

  const query: Omit<ArticleListQuery, 'page' | 'limit'> = categorySlug
    ? { category: categorySlug, sort: 'newest' }
    : { sort: popular ? 'popular' : 'newest' };

  const feedName = categorySlug ? (category?.name ?? 'Category') : popular ? 'Popular' : 'Latest';

  return (
    <div className="page">
      <title>{current === 'latest' ? 'Sonder' : `${feedName} · Sonder`}</title>
      <h1 className="visually-hidden">Home</h1>

      <TabNav
        label="Feeds"
        current={current}
        items={[
          { key: 'latest', label: 'Latest', to: '/' },
          { key: 'popular', label: 'Popular', to: '/?feed=popular' },
          ...categories.map((c) => ({
            key: `c:${c.slug}`,
            label: c.name,
            to: `/?category=${encodeURIComponent(c.slug)}`,
          })),
        ]}
      />

      <ArticleFeed
        key={current}
        label={`${feedName} stories`}
        query={query}
        emptyMessage={categorySlug ? `No stories in ${feedName} yet.` : 'No stories published yet.'}
        emptyAction={
          canWrite ? (
            <ButtonLink to="/write" variant="primary">
              Write a story
            </ButtonLink>
          ) : categorySlug ? (
            <ButtonLink to="/">See all stories</ButtonLink>
          ) : !user ? (
            <ButtonLink to="/register" variant="primary">
              Create account
            </ButtonLink>
          ) : undefined
        }
      />

      <RightRailContent>
        <PopularTags />
        {canWrite ? (
          <section className="rail-section rail-cta">
            <h2>Start writing</h2>
            <p>Have an idea? Start a draft — only you can see it until you submit it.</p>
            <ButtonLink to="/write" variant="primary" size="sm" className="rail-action">
              Write a story
            </ButtonLink>
          </section>
        ) : !user ? (
          <section className="rail-section rail-cta">
            <h2>Start writing</h2>
            <p>Create a writer account to draft stories and send them to our editors.</p>
            <ButtonLink to="/register" variant="primary" size="sm" className="rail-action">
              Get started
            </ButtonLink>
          </section>
        ) : null}
      </RightRailContent>
    </div>
  );
}
