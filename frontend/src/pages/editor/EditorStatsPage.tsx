import { Link } from 'react-router';
import { getEditorAnalytics } from '../../api/analytics';
import { BarChart } from '../../components/charts/BarChart';
import {
  DashboardError,
  DashboardSection,
  DashboardSkeleton,
} from '../../components/charts/DashboardParts';
import { RangeSwitch } from '../../components/charts/RangeSwitch';
import { StatFigure, StatFigures } from '../../components/charts/StatFigure';
import { useNow } from '../../hooks/useNow';
import { useRange } from '../../hooks/useRange';
import { useRangeData } from '../../hooks/useRangeData';
import { relativeTime } from '../../lib/articles';
import { activityPhrase, humanizeHours, rangeText } from '../../lib/analytics';
import { formatDateTime } from '../../lib/format';
import type { AnalyticsRange, EditorAnalytics } from '../../types';

/** `/editor/stats` — the review desk at a glance (FR-10.2, docs/07 §4.3). */
export default function EditorStatsPage() {
  const [range, setRange] = useRange();
  const { state, retry } = useRangeData(
    getEditorAnalytics,
    range,
    "Couldn't load the editorial stats. Try again in a moment.",
  );

  return (
    <div className="page stats-page">
      <title>Editorial stats · Sonder</title>
      <div className="page-header">
        <div>
          <h1>Editorial stats</h1>
          <p>What's waiting, how long reviews take, and recent decisions.</p>
        </div>
        <RangeSwitch value={range} onChange={setRange} />
      </div>

      {state.kind === 'loading' && <DashboardSkeleton label="Loading editorial stats…" />}
      {state.kind === 'error' && <DashboardError message={state.message} onRetry={retry} />}
      {state.kind === 'ready' && <EditorStats data={state.data} range={range} />}
    </div>
  );
}

function EditorStats({ data, range }: { data: EditorAnalytics; range: AnalyticsRange }) {
  const now = useNow();
  const anyDecisions = data.decisionsPerWeek.some(
    (w) => w.approved + w.changesRequested + w.rejected > 0,
  );

  return (
    <>
      <StatFigures label="Editorial desk">
        <StatFigure
          label="Pending reviews"
          value={data.pendingReviews}
          note={<Link to="/editor/queue">Open review queue</Link>}
        />
        <StatFigure
          label="Awaiting publish"
          value={data.awaitingPublish}
          note={<Link to="/editor/publish">Open publish queue</Link>}
        />
        <StatFigure
          label="Average time in review"
          value={humanizeHours(data.avgTimeInReviewHours)}
          note={
            data.avgTimeInReviewHours === null
              ? `No reviews finished in ${rangeText(range)}`
              : `Stories decided in ${rangeText(range)}`
          }
        />
        <StatFigure
          label="Your decisions"
          value={data.myDecisions}
          note={`In ${rangeText(range)}`}
        />
      </StatFigures>

      <DashboardSection
        id="decisions"
        title="Decisions per week"
        description="Approved, changes requested and not accepted, by every editor."
      >
        {anyDecisions ? (
          <BarChart
            stacked
            data={data.decisionsPerWeek}
            series={[
              { key: 'approved', label: 'Approved', tone: 'accent' },
              { key: 'changesRequested', label: 'Changes requested', tone: 'neutral' },
              { key: 'rejected', label: 'Not accepted', tone: 'hatched' },
            ]}
            label={`Stacked bar chart of review decisions per week in ${rangeText(range)}. Use "Show as table" for the numbers.`}
          />
        ) : (
          <p className="dashboard-muted">No decisions in {rangeText(range)}.</p>
        )}
      </DashboardSection>

      <DashboardSection id="activity" title="Recent activity">
        {data.recentActivity.length === 0 ? (
          <p className="dashboard-muted">Nothing has happened on the desk yet.</p>
        ) : (
          <ul className="activity-list">
            {data.recentActivity.map((item, i) => (
              <li key={`${item.at}-${i}`}>
                <strong>{item.actor.name}</strong> {activityPhrase(item.action)}{' '}
                {item.article ? (
                  <Link to={`/editor/review/${item.article.id}`}>{item.article.title}</Link>
                ) : (
                  'a story'
                )}
                <time dateTime={item.at} title={formatDateTime(item.at)}>
                  {relativeTime(item.at, now)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </DashboardSection>
    </>
  );
}
