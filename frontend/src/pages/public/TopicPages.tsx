import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import type { ArticleSort } from '../../types';
import { listCategories } from '../../api/categories';
import { searchTags } from '../../api/tags';
import { ArticleFeed } from '../../components/articles/ArticleFeed';
import { PopularTags } from '../../components/articles/PopularTags';
import { RightRailContent } from '../../components/layout/RightRail';
import { ButtonLink } from '../../components/ui/Button';
import { TabNav } from '../../components/ui/TabNav';
import type { Category } from '../../types';
import { searchHref } from '../../lib/search';

function useSort(): ArticleSort {
  const [params] = useSearchParams();
  return params.get('sort') === 'popular' ? 'popular' : 'newest';
}

function SortTabs({ base, sort }: { base: string; sort: ArticleSort }) {
  return (
    <TabNav
      label="Sort stories"
      current={sort}
      items={[
        { key: 'newest', label: 'Latest', to: base },
        { key: 'popular', label: 'Popular', to: `${base}?sort=popular` },
      ]}
    />
  );
}

/** `/category/:slug` — published stories in one category. */
export function CategoryPage() {
  const { slug = '' } = useParams();
  const sort = useSort();
  const [categories, setCategories] = useState<Category[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listCategories()
      .then((c) => !cancelled && setCategories(c))
      .catch(() => !cancelled && setCategories([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const category = categories?.find((c) => c.slug === slug);
  const name = category?.name ?? slug.replace(/-/g, ' ');
  const base = `/category/${encodeURIComponent(slug)}`;

  return (
    <div className="page">
      <title>{`${name} · Sonder`}</title>
      <div className="page-header">
        <div>
          <p className="page-kicker">Category</p>
          <h1>{name}</h1>
          {category?.description && <p>{category.description}</p>}
        </div>
        <ButtonLink
          to={searchHref({ category: slug })}
          size="sm"
          icon={<Search size={16} aria-hidden="true" />}
        >
          Search within {name}
        </ButtonLink>
      </div>
      <SortTabs base={base} sort={sort} />
      <ArticleFeed
        key={`${slug}:${sort}`}
        label={`Stories in ${name}`}
        query={{ category: slug, sort }}
        emptyMessage={`No stories in ${name} yet.`}
        emptyAction={<ButtonLink to="/">See all stories</ButtonLink>}
      />
      <RightRailContent>
        <section className="rail-section">
          <h2>Communities</h2>
          <p>
            <Link to={`/communities?topic=${encodeURIComponent(slug)}`}>
              Communities about this topic
            </Link>
          </p>
        </section>
        <PopularTags title="Related tags" />
      </RightRailContent>
    </div>
  );
}

/** `/tag/:slug` — published stories with one tag. */
export function TagPage() {
  const { slug = '' } = useParams();
  const sort = useSort();
  const [name, setName] = useState<{ slug: string; name: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    searchTags(slug, controller.signal)
      .then((tags) => {
        const match = tags.find((t) => t.slug === slug);
        if (match) setName({ slug, name: match.name });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [slug]);

  const label = name?.slug === slug ? name.name : slug.replace(/-/g, ' ');
  const base = `/tag/${encodeURIComponent(slug)}`;

  return (
    <div className="page">
      <title>{`${label} · Sonder`}</title>
      <div className="page-header">
        <div>
          <p className="page-kicker">Tag</p>
          <h1>{label}</h1>
        </div>
        <ButtonLink
          to={searchHref({ tags: [slug] })}
          size="sm"
          icon={<Search size={16} aria-hidden="true" />}
        >
          Search within {label}
        </ButtonLink>
      </div>
      <SortTabs base={base} sort={sort} />
      <ArticleFeed
        key={`${slug}:${sort}`}
        label={`Stories tagged ${label}`}
        query={{ tags: [slug], sort }}
        emptyMessage={`No stories tagged ${label} yet.`}
        emptyAction={<ButtonLink to="/">See all stories</ButtonLink>}
      />
      <RightRailContent>
        <PopularTags title="Related tags" exclude={slug} />
      </RightRailContent>
    </div>
  );
}
