import { ArrowLeft, GitCompareArrows, History, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { getArticle } from '../../api/articles';
import { getErrorCode, getErrorMessage, getStatus } from '../../api/errors';
import { getVersion, listVersions, restoreVersion } from '../../api/versions';
import { ArticleBody } from '../../components/articles/ArticleBody';
import { StatusBadge } from '../../components/articles/StatusBadge';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button, ButtonLink } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FormError } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageLoader } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { VersionDiff } from '../../components/versions/VersionDiff';
import { useAuth } from '../../context/auth';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useNow } from '../../hooks/useNow';
import { isEmptyHtml, relativeTime, STATUS_LABELS } from '../../lib/articles';
import { formatDateTime } from '../../lib/format';
import { restoreCheck, versionReasonLabel } from '../../lib/versions';
import type { ArticleDetail, ArticleVersion, ArticleVersionSummary } from '../../types';
import '../../components/articles/PopularTags.css';
import '../editor/ReviewWorkspacePage.css';
import '../public/ArticlePage.css';
import './VersionHistoryPage.css';

export const RESTORE_LOCKED_MESSAGE =
  "This story can't be changed right now (it may have been submitted for review), so nothing was restored. The page now shows its current status.";

type LoadState = 'loading' | 'ready' | 'notfound' | 'error';

/** `/write/:id/versions`: every saved version of a story, with compare and restore (docs/07 §4.2). */
export default function VersionHistoryPage() {
  const { id = '' } = useParams();
  return <VersionHistory key={id} id={id} />;
}

function VersionHistory({ id }: { id: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const now = useNow(60_000);
  const isNarrow = useMediaQuery('(max-width: 767px)');
  const previewRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [versions, setVersions] = useState<ArticleVersionSummary[] | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [picked, setPicked] = useState<number | null>(null);
  const [snapshots, setSnapshots] = useState<Record<number, ArticleVersion>>({});
  const [snapshotError, setSnapshotError] = useState<{ n: number; message: string } | null>(null);
  const [compare, setCompare] = useState(false);

  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getArticle(id), listVersions(id)])
      .then(([a, v]) => {
        if (cancelled) return;
        setArticle(a);
        setVersions(v);
        setLoadState('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        const status = getStatus(err);
        if (status === 404 || status === 403) setLoadState('notfound');
        else {
          setLoadError(
            getErrorMessage(err, "Couldn't load the version history. Try again in a moment."),
          );
          setLoadState('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  const currentNumber =
    article && article.currentVersion > 0
      ? article.currentVersion
      : (versions?.[0]?.versionNumber ?? null);
  const selected = picked ?? currentNumber;
  const selectedSummary = versions?.find((v) => v.versionNumber === selected) ?? null;
  const snapshot = selected != null ? snapshots[selected] : undefined;

  // Load the selected version's snapshot once; later visits use the copy we have.
  useEffect(() => {
    if (selected == null || snapshots[selected]) return;
    let cancelled = false;
    getVersion(id, selected)
      .then((v) => {
        if (cancelled) return;
        setSnapshots((s) => ({ ...s, [selected]: v }));
        setSnapshotError((e) => (e?.n === selected ? null : e));
      })
      .catch((err) => {
        if (cancelled) return;
        setSnapshotError({
          n: selected,
          message: getErrorMessage(err, "Couldn't load this version. Try again in a moment."),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [id, selected, snapshots]);

  function select(n: number) {
    setPicked(n);
    setSnapshotError(null);
    // On a phone the preview sits below the list: bring it into view.
    if (isNarrow) previewRef.current?.scrollIntoView?.({ block: 'start' });
  }

  /** Up/Down/Home/End move between versions in the list. */
  function onListKeyDown(e: KeyboardEvent<HTMLOListElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('button.version-item') ?? [],
    );
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i === -1) return;
    e.preventDefault();
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? buttons.length - 1
          : Math.min(buttons.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
    buttons[next]?.focus();
  }

  const isAuthor = !!article && !!user && article.author.id === user.id;
  const back =
    isAuthor || !user || (user.role !== 'EDITOR' && user.role !== 'ADMIN')
      ? { to: `/write/${id}`, label: 'Back to the editor' }
      : { to: `/editor/review/${id}`, label: 'Back to the review' };

  async function confirmRestore() {
    if (selected == null || restoring) return;
    setRestoring(true);
    setRestoreError(null);
    try {
      const updated = await restoreVersion(id, selected);
      setRestoreOpen(false);
      toast(
        updated.currentVersion > 0
          ? `Restored v${selected}. It's now v${updated.currentVersion}.`
          : `Restored v${selected}`,
      );
      navigate(back.to);
    } catch (err) {
      if (getErrorCode(err) === 'ARTICLE_LOCKED' || getStatus(err) === 409) {
        setRestoreOpen(false);
        setNotice(RESTORE_LOCKED_MESSAGE);
        setAttempt((n) => n + 1);
      } else {
        setRestoreError(getErrorMessage(err, "Couldn't restore this version. Try again."));
      }
    } finally {
      setRestoring(false);
    }
  }

  if (loadState === 'loading') return <PageLoader label="Loading version history…" />;

  if (loadState === 'notfound') {
    return (
      <div className="page">
        <title>Story not found · Sonder</title>
        <div className="page-header">
          <h1>Story not found</h1>
        </div>
        <EmptyState
          message="We couldn't find this story, or you don't have access to its history."
          action={<ButtonLink to="/">Go home</ButtonLink>}
        />
      </div>
    );
  }

  if (loadState === 'error' || !article || !versions) {
    return (
      <div className="page">
        <title>Version history · Sonder</title>
        <div className="page-header">
          <h1>Version history</h1>
        </div>
        <FormError>{loadError}</FormError>
        <Button
          className="retry-button"
          onClick={() => {
            setLoadState('loading');
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  const title = article.title.trim() || 'Untitled story';
  const isCurrent = selected != null && selected === currentNumber;
  const check = restoreCheck(article, user);

  return (
    <div className="page versions-page">
      <title>{`Version history: ${title} · Sonder`}</title>
      <p className="review-back">
        <Link to={back.to}>
          <ArrowLeft size={16} aria-hidden="true" />
          {back.label}
        </Link>
      </p>
      <div className="page-header">
        <div>
          <p className="page-kicker">Version history</p>
          <h1>{title}</h1>
          <p>
            {versions.length === 1 ? '1 version' : `${versions.length} versions`}. Every save,
            submission and restore is kept.
          </p>
        </div>
      </div>

      {notice && (
        <div className="versions-notice">
          <FormError>{notice}</FormError>
        </div>
      )}

      {versions.length === 0 ? (
        <EmptyState
          message="No versions yet. A version is kept each time the story is saved."
          action={<ButtonLink to={back.to}>{back.label}</ButtonLink>}
        />
      ) : (
        <div className="versions-layout">
          <section className="versions-list-section" aria-labelledby="versions-list-heading">
            <h2 id="versions-list-heading" className="versions-section-title">
              Versions
            </h2>
            <ol
              ref={listRef}
              className="version-list"
              aria-labelledby="versions-list-heading"
              onKeyDown={onListKeyDown}
            >
              {versions.map((v) => {
                const current = v.versionNumber === currentNumber;
                const on = v.versionNumber === selected;
                return (
                  <li key={v.versionNumber}>
                    <button
                      type="button"
                      className="version-item"
                      aria-pressed={on}
                      aria-controls="version-preview"
                      onClick={() => select(v.versionNumber)}
                    >
                      <span className="version-item-head">
                        <span className="version-item-number">v{v.versionNumber}</span>
                        {current && (
                          <>
                            <span className="visually-hidden">, </span>
                            <span className="version-item-current">Current</span>
                          </>
                        )}
                      </span>
                      <span className="visually-hidden">, </span>
                      <span className="version-item-reason">{versionReasonLabel(v)}</span>
                      <span className="visually-hidden">, </span>
                      <span className="version-item-meta">
                        {v.createdBy.name}
                        <span aria-hidden="true"> · </span>
                        <time dateTime={v.createdAt} title={formatDateTime(v.createdAt)}>
                          {relativeTime(v.createdAt, now)}
                        </time>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>

          <section
            ref={previewRef}
            id="version-preview"
            className="version-preview"
            aria-labelledby="version-preview-heading"
            aria-busy={!snapshot && !snapshotError ? true : undefined}
          >
            {selectedSummary && (
              <header className="version-preview-header">
                <h2 id="version-preview-heading" className="versions-section-title">
                  v{selectedSummary.versionNumber} · {versionReasonLabel(selectedSummary)}
                  {isCurrent && <span className="version-preview-current"> (current)</span>}
                </h2>
                <p className="version-preview-meta">
                  By {selectedSummary.createdBy.name}
                  <span aria-hidden="true"> · </span>
                  <time dateTime={selectedSummary.createdAt}>
                    {formatDateTime(selectedSummary.createdAt)}
                  </time>
                  <span aria-hidden="true"> · </span>
                  Status then: {STATUS_LABELS[selectedSummary.statusAtSave] ?? '—'}
                </p>
              </header>
            )}

            {selectedSummary && (
              <div className="version-actions">
                {isCurrent ? (
                  <p className="version-actions-note">
                    This is the current version. Pick an earlier one to compare or restore it.
                  </p>
                ) : (
                  <>
                    <Button
                      size="sm"
                      aria-pressed={compare}
                      icon={<GitCompareArrows size={16} aria-hidden="true" />}
                      onClick={() => setCompare((c) => !c)}
                      disabled={!snapshot}
                    >
                      Compare with current
                    </Button>
                    {check.allowed ? (
                      <Button
                        size="sm"
                        variant="primary"
                        icon={<RotateCcw size={16} aria-hidden="true" />}
                        disabled={!snapshot}
                        onClick={() => {
                          setRestoreError(null);
                          setRestoreOpen(true);
                        }}
                      >
                        Restore this version
                      </Button>
                    ) : (
                      <p className="version-actions-note">{check.reason}</p>
                    )}
                  </>
                )}
              </div>
            )}

            {snapshotError && snapshotError.n === selected ? (
              <div>
                <FormError>{snapshotError.message}</FormError>
                <Button
                  className="retry-button"
                  size="sm"
                  onClick={() => {
                    setSnapshotError(null);
                    setSnapshots((s) => ({ ...s }));
                  }}
                >
                  Try again
                </Button>
              </div>
            ) : !snapshot ? (
              <p className="muted" role="status">
                Loading version…
              </p>
            ) : compare && !isCurrent ? (
              <VersionDiff version={snapshot} current={article} />
            ) : (
              <article
                className="version-snapshot"
                aria-label={`Version ${snapshot.versionNumber}`}
              >
                {snapshot.category && (
                  <span className="article-category">{snapshot.category.name}</span>
                )}
                <h3 className="version-snapshot-title">
                  {snapshot.title?.trim() || 'Untitled story'}
                </h3>
                {snapshot.excerpt?.trim() && (
                  <p className="version-snapshot-excerpt">{snapshot.excerpt}</p>
                )}
                {isEmptyHtml(snapshot.bodyHtml) ? (
                  <p className="muted">No story text in this version.</p>
                ) : (
                  <ArticleBody html={snapshot.bodyHtml} />
                )}
                {snapshot.tagSlugs.length > 0 ? (
                  <ul className="tag-links article-tags" aria-label="Tags">
                    {snapshot.tagSlugs.map((t) => (
                      <li key={t}>
                        <span className="tag-link">{t}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted version-snapshot-notags">No tags in this version.</p>
                )}
              </article>
            )}
          </section>
        </div>
      )}

      <RightRailContent>
        <section className="rail-section" aria-labelledby="versions-story-heading">
          <h2 id="versions-story-heading">
            <History size={16} aria-hidden="true" className="title-icon" />
            This story
          </h2>
          <p className="rail-status">
            <StatusBadge status={article.status} />
          </p>
          <dl className="readonly-list rail-info">
            <dt>Current version</dt>
            <dd>{currentNumber != null ? `v${currentNumber}` : '—'}</dd>
            <dt>Author</dt>
            <dd>{article.author.name}</dd>
          </dl>
        </section>
        <section className="rail-section">
          <h2>About versions</h2>
          <p>
            Restoring copies an earlier version into the story as a new version. Nothing is deleted,
            so you can always go back.
          </p>
          <p>
            <Link to={back.to}>{back.label}</Link>
          </p>
        </section>
      </RightRailContent>

      <ConfirmDialog
        open={restoreOpen}
        title={`Restore v${selected}?`}
        confirmLabel={`Restore v${selected}`}
        onConfirm={() => void confirmRestore()}
        onCancel={() => !restoring && setRestoreOpen(false)}
        busy={restoring}
        error={restoreError}
      >
        <p>Your current text will be kept as a version too.</p>
      </ConfirmDialog>
    </div>
  );
}
