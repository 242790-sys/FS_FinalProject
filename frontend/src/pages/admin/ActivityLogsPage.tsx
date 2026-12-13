import { ChevronDown, ChevronRight } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { listActivityActions, listActivityLogs } from '../../api/admin';
import { getErrorMessage } from '../../api/errors';
import { ActionFilter } from '../../components/admin/ActionFilter';
import { ActorFilter } from '../../components/admin/ActorFilter';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button } from '../../components/ui/Button';
import { FormError, Input, Select } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import { useNow } from '../../hooks/useNow';
import {
  ACTIVITY_ENTITY_TYPES,
  ACTIVITY_PAGE_SIZES,
  KNOWN_ACTIVITY_ACTIONS,
  actionPhrase,
  changeSummary,
  dateBounds,
  entityHref,
  entityLabel,
  filtersFromParams,
  hasActiveFilters,
  metaEntries,
  normalizeActivity,
  paramsFromFilters,
  roleLabel,
  type ActivityFilters,
  type ActivityRow,
} from '../../lib/activity';
import { relativeTime } from '../../lib/articles';
import { formatDateTime } from '../../lib/format';
import type { PageMeta } from '../../types';
import './ActivityLogsPage.css';

const LOAD_FAILED = "Couldn't load the activity log. Check your connection and try again.";

function Target({ row, gone }: { row: ActivityRow; gone: boolean }) {
  // `gone`: a later entry on this page deleted the same entity, so there is no page to open.
  const href = gone ? null : entityHref(row);
  const name =
    row.entityTitle ??
    (row.entityId ? `${entityLabel(row.entityType)} ${row.entityId.slice(0, 8)}` : null);
  if (!name) return <span className="muted">{entityLabel(row.entityType)}</span>;
  return (
    <div>
      <div className="cell-sub">{entityLabel(row.entityType)}</div>
      {href ? (
        <Link to={href} className="activity-target">
          {name}
        </Link>
      ) : (
        <span className="activity-target">
          {name}
          {/_DELETED$/.test(row.action) && <span className="muted"> (deleted)</span>}
        </span>
      )}
    </div>
  );
}

function MetaList({ row }: { row: ActivityRow }) {
  const entries = metaEntries(row.meta);
  return (
    <dl className="readonly-list activity-meta">
      <dt>When</dt>
      <dd>
        <time dateTime={row.at}>{formatDateTime(row.at)}</time>
      </dd>
      {row.actor?.email && (
        <>
          <dt>Actor email</dt>
          <dd>{row.actor.email}</dd>
        </>
      )}
      {row.entityId && (
        <>
          <dt>{entityLabel(row.entityType)} ID</dt>
          <dd>
            <code>{row.entityId}</code>
          </dd>
        </>
      )}
      {row.ip && (
        <>
          <dt>IP (hashed)</dt>
          <dd>{row.ip}</dd>
        </>
      )}
      {entries.map((e) => (
        <Fragment key={e.key}>
          <dt>{e.label}</dt>
          <dd>{e.value}</dd>
        </Fragment>
      ))}
      {row.entityId && (
        <>
          <dt>More</dt>
          <dd>
            <Link
              to={`/admin/activity?${new URLSearchParams({ entityType: row.entityType, entityId: row.entityId }).toString()}`}
            >
              All activity for this {entityLabel(row.entityType).toLowerCase()}
            </Link>
          </dd>
        </>
      )}
      {entries.length === 0 && (
        <>
          <dt>Details</dt>
          <dd className="muted">Nothing else was recorded.</dd>
        </>
      )}
    </dl>
  );
}

export default function ActivityLogsPage() {
  const [params, setParams] = useSearchParams();
  const filters = filtersFromParams(params);
  const now = useNow(60_000);

  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  // Key of the request whose result is on screen; anything else means a load is running.
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [actions, setActions] = useState<string[]>([...KNOWN_ACTIVITY_ACTIONS]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dateError, setDateError] = useState<string | null>(null);

  const queryKey = paramsFromFilters({ ...filters, actorName: '' }).toString();

  useEffect(() => {
    const controller = new AbortController();
    listActivityActions(controller.signal)
      .then((list) => {
        if (list.length) setActions(list);
      })
      .catch(() => {
        // Older backends have no /actions endpoint; keep the built-in list.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const f = filtersFromParams(new URLSearchParams(queryKey));
    const controller = new AbortController();
    const key = `${queryKey}#${reload}`;
    listActivityLogs(
      {
        actor: f.actor || undefined,
        action: f.actions.join(',') || undefined,
        entityType: f.entityType || undefined,
        entityId: f.entityId || undefined,
        ...dateBounds(f.from, f.to),
        page: f.page,
        limit: f.limit,
      },
      controller.signal,
    )
      .then((res) => {
        setRows(res.data.map(normalizeActivity));
        setMeta(res.meta);
        setError(null);
        setSettledKey(key);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(getErrorMessage(err, LOAD_FAILED));
        setSettledKey(key);
      });
    return () => controller.abort();
  }, [queryKey, reload]);

  function update(patch: Partial<ActivityFilters>, keepPage = false) {
    const next = { ...filters, ...patch };
    if (!keepPage) next.page = 1;
    setExpanded(new Set());
    setParams(paramsFromFilters(next));
  }

  function setDate(key: 'from' | 'to', value: string) {
    const next = { ...filters, [key]: value };
    if (next.from && next.to && next.from > next.to) {
      setDateError('The "From" date must be on or before the "To" date.');
      return;
    }
    setDateError(null);
    update({ [key]: value });
  }

  function clearAll() {
    setDateError(null);
    setExpanded(new Set());
    setParams(new URLSearchParams());
  }

  function toggle(id: string) {
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const loading = settledKey !== `${queryKey}#${reload}`;
  const filtersActive = hasActiveFilters(filters);
  const columns = 5;
  const deleted = new Set(
    (rows ?? [])
      .filter((r) => /_DELETED$/.test(r.action) && r.entityId)
      .map((r) => `${r.entityType}:${r.entityId}`),
  );

  return (
    <div className="page">
      <title>Activity log · Sonder</title>
      <div className="page-header">
        <div>
          <h1>Activity log</h1>
          <p>A read-only record of who did what, and when.</p>
        </div>
      </div>

      <RightRailContent>
        <section className="rail-section">
          <h2>About this log</h2>
          <ul>
            <li>Entries are added automatically and can't be edited or deleted.</li>
            <li>
              Open a row to see what changed, such as a status moving from Draft to In review.
            </li>
            <li>Filters are kept in the address, so you can share a filtered view.</li>
          </ul>
        </section>
      </RightRailContent>

      <div className="filters activity-filters" role="search" aria-label="Filter activity">
        <ActorFilter
          value={filters.actor}
          selectedName={filters.actorName}
          onChange={(a) => update({ actor: a?.id ?? '', actorName: a?.name ?? '' })}
        />
        <ActionFilter
          options={actions}
          value={filters.actions}
          onChange={(list) => update({ actions: list })}
        />
        <Select
          label="Entity"
          value={filters.entityType}
          onChange={(e) => update({ entityType: e.target.value, entityId: '' })}
        >
          <option value="">Everything</option>
          {ACTIVITY_ENTITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {entityLabel(t)}
            </option>
          ))}
        </Select>
        <Input
          label="From"
          type="date"
          value={filters.from}
          max={filters.to || undefined}
          onChange={(e) => setDate('from', e.target.value)}
          error={dateError ?? undefined}
        />
        <Input
          label="To"
          type="date"
          value={filters.to}
          min={filters.from || undefined}
          onChange={(e) => setDate('to', e.target.value)}
        />
        {filtersActive && (
          <div className="filters-actions">
            <Button onClick={clearAll}>Clear filters</Button>
          </div>
        )}
      </div>

      {filters.entityId && (
        <p className="activity-entity-note">
          Showing activity for one {entityLabel(filters.entityType || 'item').toLowerCase()}.{' '}
          <button type="button" className="link-button" onClick={() => update({ entityId: '' })}>
            Show all
          </button>
        </p>
      )}

      {error && (
        <div className="table-state">
          <FormError>{error}</FormError>
          <Button className="retry-button" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}

      {!error && rows === null && <PageLoader label="Loading activity…" />}

      {!error && rows !== null && rows.length === 0 && (
        <EmptyState
          message={
            filtersActive ? 'No activity matches these filters.' : 'No activity recorded yet.'
          }
          action={filtersActive ? <Button onClick={clearAll}>Clear filters</Button> : undefined}
        />
      )}

      {!error && rows !== null && rows.length > 0 && (
        <div className={loading ? 'loading-overlay' : undefined} aria-busy={loading}>
          <p className="visually-hidden" aria-live="polite">
            {meta ? `${meta.total} entries` : ''}
          </p>
          <div className="table-scroll">
            <table className="data-table activity-table">
              <caption className="visually-hidden">Activity log</caption>
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Who</th>
                  <th scope="col">Did what</th>
                  <th scope="col">Target</th>
                  <th scope="col">
                    <span className="visually-hidden">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const open = expanded.has(row.id);
                  const detailId = `activity-detail-${row.id}`;
                  const change = changeSummary(row.meta);
                  const who = row.actor?.name ?? 'System';
                  return (
                    <Fragment key={row.id}>
                      <tr className={open ? 'is-open' : undefined}>
                        <td data-label="Time">
                          <time dateTime={row.at} title={formatDateTime(row.at)}>
                            {relativeTime(row.at, now)}
                          </time>
                        </td>
                        <td data-label="Who">
                          {row.actor ? (
                            <div>
                              <div className="cell-primary-sm">{row.actor.name}</div>
                              {roleLabel(row.actor.role) && (
                                <div className="cell-sub">{roleLabel(row.actor.role)}</div>
                              )}
                              {row.ip && (
                                <div className="cell-sub activity-ip" title="IP address (hashed)">
                                  IP {row.ip.slice(0, 8)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="muted">System</span>
                          )}
                        </td>
                        <td data-label="Did what">
                          <div>{actionPhrase(row.action)}</div>
                          {change && <div className="cell-sub">{change}</div>}
                        </td>
                        <td data-label="Target">
                          <Target
                            row={row}
                            gone={
                              !!row.entityId && deleted.has(`${row.entityType}:${row.entityId}`)
                            }
                          />
                        </td>
                        <td data-label="Details" className="activity-toggle-cell">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm activity-toggle"
                            aria-expanded={open}
                            aria-controls={detailId}
                            aria-label={`${open ? 'Hide' : 'Show'} details: ${who} ${actionPhrase(row.action)}`}
                            onClick={() => toggle(row.id)}
                          >
                            {open ? (
                              <ChevronDown size={16} aria-hidden="true" />
                            ) : (
                              <ChevronRight size={16} aria-hidden="true" />
                            )}
                            Details
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr id={detailId} className="activity-detail-row">
                          <td colSpan={columns}>
                            <MetaList row={row} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {meta && (
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              limit={meta.limit}
              pageSizes={ACTIVITY_PAGE_SIZES}
              onPageChange={(p) => {
                update({ page: p }, true);
                try {
                  window.scrollTo({ top: 0 });
                } catch {
                  // Not available (tests).
                }
              }}
              onLimitChange={(l) => update({ limit: l })}
              label="Activity pages"
            />
          )}
        </div>
      )}
    </div>
  );
}
