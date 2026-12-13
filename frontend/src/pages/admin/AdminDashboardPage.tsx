import { Link } from 'react-router';
import { getAdminAnalytics } from '../../api/analytics';
import { BarChart } from '../../components/charts/BarChart';
import {
  DashboardError,
  DashboardSection,
  DashboardSkeleton,
} from '../../components/charts/DashboardParts';
import { LineChart } from '../../components/charts/LineChart';
import { RangeSwitch } from '../../components/charts/RangeSwitch';
import { StatFigure, StatFigures } from '../../components/charts/StatFigure';
import { useRange } from '../../hooks/useRange';
import { useRangeData } from '../../hooks/useRangeData';
import { STATUS_LABELS } from '../../lib/articles';
import { formatNumber, RANGE_DAYS, rangeText } from '../../lib/analytics';
import { ROLE_LABELS, type AdminAnalytics, type AnalyticsRange, type WeekCount } from '../../types';

const toPoints = (weeks: WeekCount[]) => weeks.map((w) => ({ date: w.week, value: w.count }));

/** `/admin` — the platform at a glance, in sections (FR-10.3, docs/07 §4.4). */
export default function AdminDashboardPage() {
  const [range, setRange] = useRange();
  const { state, retry } = useRangeData(
    getAdminAnalytics,
    range,
    "Couldn't load the dashboard. Try again in a moment.",
  );

  return (
    <div className="page stats-page">
      <title>Dashboard · Sonder</title>
      <div className="page-header">
        <div>
          <h1>Dashboard</h1>
          <p>People, content and engagement across Sonder.</p>
        </div>
        <RangeSwitch value={range} onChange={setRange} />
      </div>

      {state.kind === 'loading' && <DashboardSkeleton label="Loading the dashboard…" />}
      {state.kind === 'error' && <DashboardError message={state.message} onRetry={retry} />}
      {state.kind === 'ready' && <AdminStats data={state.data} range={range} />}
    </div>
  );
}

function AdminStats({ data, range }: { data: AdminAnalytics; range: AnalyticsRange }) {
  const period = rangeText(range);
  return (
    <>
      <p className="dashboard-muted dashboard-note">
        Totals are all-time. The sections below cover {period}.
      </p>
      <StatFigures label="All-time totals">
        <StatFigure label="Users" value={data.totals.users} />
        <StatFigure label="Published stories" value={data.totals.publishedArticles} />
        <StatFigure label="Comments" value={data.totals.comments} />
        <StatFigure label="Views" value={data.totals.views} />
      </StatFigures>

      <DashboardSection
        id="people"
        title="People"
        description={`Accounts by role, and new registrations per week in ${period}.`}
      >
        <div className="dashboard-split">
          <div>
            <h3>Users by role</h3>
            <ul className="count-list">
              {data.usersByRole.map((r) => (
                <li key={r.role}>
                  <span>{ROLE_LABELS[r.role] ?? r.role}</span>
                  <span className="count">{formatNumber(r.count)}</span>
                </li>
              ))}
            </ul>
            <p className="dashboard-muted">
              <Link to="/admin/users">Manage users</Link>
            </p>
          </div>
          <div>
            <h3>Registrations per week</h3>
            <LineChart
              interval="week"
              data={toPoints(data.registrationsPerWeek)}
              valueLabel="Registrations"
              label={`Line chart of new registrations per week in ${period}. Use "Show as table" for the numbers.`}
            />
          </div>
        </div>
      </DashboardSection>

      <DashboardSection
        id="content"
        title="Content"
        description={`Stories by status right now, and stories published per week in ${period}.`}
      >
        <div className="dashboard-split">
          <div>
            <h3>Stories by status</h3>
            <ul className="count-list">
              {data.articlesByStatus.map((s) => (
                <li key={s.status}>
                  <span>{STATUS_LABELS[s.status] ?? s.status}</span>
                  <span className="count">{formatNumber(s.count)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Published per week</h3>
            <BarChart
              data={data.publishedPerWeek.map((w) => ({ week: w.week, published: w.count }))}
              series={[{ key: 'published', label: 'Published', tone: 'accent' }]}
              label={`Bar chart of stories published per week in ${period}. Use "Show as table" for the numbers.`}
            />
          </div>
        </div>
      </DashboardSection>

      <DashboardSection
        id="engagement"
        title="Engagement"
        description={`Story views and reader comments per week in ${period}.`}
      >
        <div className="dashboard-pair">
          <div>
            <h3>Views per week</h3>
            <LineChart
              interval="week"
              data={toPoints(data.viewsPerWeek)}
              valueLabel="Views"
              label={`Line chart of story views per week in ${period}. Use "Show as table" for the numbers.`}
            />
          </div>
          <div>
            <h3>Comments per week</h3>
            <BarChart
              data={data.commentsPerWeek.map((w) => ({ week: w.week, comments: w.count }))}
              series={[{ key: 'comments', label: 'Comments', tone: 'accent' }]}
              label={`Bar chart of comments per week in ${period}. Use "Show as table" for the numbers.`}
            />
          </div>
        </div>
      </DashboardSection>

      <DashboardSection
        id="top-categories"
        title="Top categories"
        description={`Published stories (all-time) per category, ranked by views in ${period}.`}
      >
        {data.topCategories.length === 0 ? (
          <p className="dashboard-muted">No published stories in {period}.</p>
        ) : (
          <div className="table-scroll">
            <table className="stats-table">
              <caption className="visually-hidden">Top categories</caption>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col" className="num">
                    Published
                  </th>
                  <th scope="col" className="num">
                    Views ({RANGE_DAYS[range]} days)
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.topCategories.map((c) => (
                  <tr key={c.slug}>
                    <th scope="row">
                      <Link to={`/category/${c.slug}`}>{c.name}</Link>
                    </th>
                    <td className="num">{formatNumber(c.published)}</td>
                    <td className="num">{formatNumber(c.views)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DashboardSection>
    </>
  );
}
