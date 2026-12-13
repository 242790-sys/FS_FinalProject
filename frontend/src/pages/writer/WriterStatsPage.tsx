import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { getWriterAnalytics } from '../../api/analytics';
import {
  DashboardError,
  DashboardSection,
  DashboardSkeleton,
} from '../../components/charts/DashboardParts';
import { LineChart } from '../../components/charts/LineChart';
import { RangeSwitch } from '../../components/charts/RangeSwitch';
import { StatFigure, StatFigures } from '../../components/charts/StatFigure';
import { StatusBadge } from '../../components/articles/StatusBadge';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { useRange } from '../../hooks/useRange';
import { useRangeData } from '../../hooks/useRangeData';
import { plural } from '../../lib/articles';
import { formatNumber, nextSort, rangeText, sortRows, type SortState } from '../../lib/analytics';
import type { AnalyticsRange, WriterAnalytics, WriterArticleStats } from '../../types';

/** `/me/stats` — how the writer's stories are doing (FR-10.1, docs/07 §4.2). */
export default function WriterStatsPage() {
  const [range, setRange] = useRange();
  const { state, retry } = useRangeData(
    getWriterAnalytics,
    range,
    "Couldn't load your stats. Try again in a moment.",
  );

  return (
    <div className="page stats-page">
      <title>Stats · Sonder</title>
      <div className="page-header">
        <div>
          <h1>Stats</h1>
          <p>How your stories are doing with readers.</p>
        </div>
        <RangeSwitch value={range} onChange={setRange} />
      </div>

      {state.kind === 'loading' && <DashboardSkeleton label="Loading your stats…" />}
      {state.kind === 'error' && <DashboardError message={state.message} onRetry={retry} />}
      {state.kind === 'ready' && <WriterStats data={state.data} range={range} />}
    </div>
  );
}

function WriterStats({ data, range }: { data: WriterAnalytics; range: AnalyticsRange }) {
  const hasPublished =
    data.articles.some((a) => a.status === 'PUBLISHED') || data.totals.published > 0;
  if (!hasPublished) {
    return (
      <EmptyState
        message="You haven't published a story yet. Stats appear here once one is live."
        action={
          <ButtonLink to="/me/stories" variant="primary">
            Go to My stories
          </ButtonLink>
        }
      />
    );
  }

  const { totals, previousTotals: prev } = data;
  return (
    <>
      <StatFigures label={`Totals for ${rangeText(range)}`}>
        <StatFigure
          label="Views"
          value={totals.views}
          comparison={{ previous: prev?.views, range }}
        />
        <StatFigure
          label="Comments"
          value={totals.comments}
          comparison={{ previous: prev?.comments, range }}
        />
        <StatFigure
          label="Likes"
          value={totals.likes}
          comparison={{ previous: prev?.likes, range }}
        />
        <StatFigure
          label="Published"
          value={totals.published}
          comparison={{ previous: prev?.published, range }}
        />
      </StatFigures>

      <DashboardSection
        id="views-over-time"
        title="Views over time"
        description={`Daily views across all your stories in ${rangeText(range)}.`}
      >
        <LineChart
          data={data.viewsPerDay.map((d) => ({ date: d.date, value: d.views }))}
          valueLabel="Views"
          label={`Line chart of daily views in ${rangeText(range)}. Use "Show as table" for the numbers.`}
        />
        <p className="most-popular">
          {data.mostPopular ? (
            <>
              Most popular:{' '}
              <Link to={`/article/${data.mostPopular.slug}`}>{data.mostPopular.title}</Link> ·{' '}
              {plural(data.mostPopular.views, 'view')} in {rangeText(range)}
            </>
          ) : (
            <span className="dashboard-muted">No views in {rangeText(range)} yet.</span>
          )}
        </p>
      </DashboardSection>

      <DashboardSection
        id="per-story"
        title="Your stories"
        description={`Views, comments and likes in ${rangeText(range)}. Select a column to sort.`}
      >
        <ArticleTable articles={data.articles} />
      </DashboardSection>
    </>
  );
}

type SortKey = 'views' | 'comments' | 'likes';

const SORT_COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'views', label: 'Views' },
  { key: 'comments', label: 'Comments' },
  { key: 'likes', label: 'Likes' },
];

function ArticleTable({ articles }: { articles: WriterArticleStats[] }) {
  const [sort, setSort] = useState<SortState<SortKey>>({ key: 'views', direction: 'descending' });
  const rows = sortRows(articles, sort);

  return (
    <div className="table-scroll">
      <table className="stats-table">
        <caption className="visually-hidden">
          Your stories, sorted by {sort.key} ({sort.direction})
        </caption>
        <thead>
          <tr>
            <th scope="col">Story</th>
            <th scope="col">Status</th>
            {SORT_COLUMNS.map((c) => {
              const active = sort.key === c.key;
              const Icon = !active
                ? ArrowUpDown
                : sort.direction === 'descending'
                  ? ArrowDown
                  : ArrowUp;
              return (
                <th
                  key={c.key}
                  scope="col"
                  className="num"
                  aria-sort={active ? sort.direction : 'none'}
                >
                  <button
                    type="button"
                    className="sort-button"
                    onClick={() => setSort((s) => nextSort(s, c.key))}
                  >
                    {c.label}
                    <Icon size={14} aria-hidden="true" />
                  </button>
                </th>
              );
            })}
            <th scope="col" className="num">
              All-time views
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <th scope="row">
                {a.status === 'PUBLISHED' ? (
                  <Link to={`/article/${a.slug}`}>{a.title}</Link>
                ) : (
                  <Link to={`/write/${a.id}`}>{a.title}</Link>
                )}
              </th>
              <td>
                <StatusBadge status={a.status} />
              </td>
              <td className="num">{formatNumber(a.views)}</td>
              <td className="num">{formatNumber(a.comments)}</td>
              <td className="num">{formatNumber(a.likes)}</td>
              <td className="num">{formatNumber(a.totalViews)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
