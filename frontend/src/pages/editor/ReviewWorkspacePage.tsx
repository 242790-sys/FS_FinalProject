import { ArrowLeft, History } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { getArticle } from '../../api/articles';
import { getErrorCode, getErrorMessage, getStatus } from '../../api/errors';
import { listReviews, reviewArticle, startReview } from '../../api/reviews';
import { AiContextNote } from '../../components/ai/AiContextNote';
import { SummaryHelper } from '../../components/ai/SummaryHelper';
import { ArticleBody } from '../../components/articles/ArticleBody';
import { CoverImage } from '../../components/articles/CoverImage';
import { StatusBadge } from '../../components/articles/StatusBadge';
import { FeedbackThread } from '../../components/comments/FeedbackThread';
import { Avatar } from '../../components/layout/AvatarMenu';
import { RightRailContent } from '../../components/layout/RightRail';
import { FEEDBACK_REQUIRED_MESSAGE } from '../../components/reviews/FeedbackDialog';
import { ReviewActions } from '../../components/reviews/ReviewActions';
import { ReviewTimeline } from '../../components/reviews/ReviewTimeline';
import { Button, ButtonLink } from '../../components/ui/Button';
import { FormError } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageLoader } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { useAuth } from '../../context/auth';
import { mediaUrl, STATUS_LABELS } from '../../lib/articles';
import { formatDate, formatDateTime } from '../../lib/format';
import type { ArticleDetail, Review, ReviewInput } from '../../types';
import '../../components/articles/PopularTags.css';
import '../public/ArticlePage.css';
import './ReviewWorkspacePage.css';

export const DECIDED_ELSEWHERE_MESSAGE =
  'Another editor has already made a decision on this story, so yours wasn’t saved. The page now shows its current status.';
export const OWN_ARTICLE_MESSAGE =
  "You can't review your own story. Another editor needs to review it.";

type LoadState = 'loading' | 'ready' | 'notfound' | 'error';

/** Review workspace: the article as readers will see it, plus decisions (docs/07 §4.3). */
export default function ReviewWorkspacePage() {
  const { id = '' } = useParams();
  // A different article id starts a fresh workspace.
  return <ReviewWorkspace key={id} id={id} />;
}

function ReviewWorkspace({ id }: { id: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();

  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getArticle(id)
      .then((a) => {
        if (cancelled) return;
        setArticle(a);
        setLoadState('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        const status = getStatus(err);
        if (status === 404 || status === 403) setLoadState('notfound');
        else {
          setLoadError(getErrorMessage(err, "Couldn't load this story. Try again in a moment."));
          setLoadState('error');
        }
      });
    listReviews(id)
      .then((r) => {
        if (cancelled) return;
        setReviews(r);
        setReviewsError(null);
      })
      .catch(() => !cancelled && setReviewsError("Couldn't load the review history."));
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  const isOwn = !!article && !!user && article.author.id === user.id;

  // Opening the workspace tells the author an editor has started (once per visit).
  useEffect(() => {
    if (!article || started.current) return;
    if (article.status !== 'UNDER_REVIEW' || isOwn) return;
    started.current = true;
    startReview(article.id).catch(() => undefined);
  }, [article, isOwn]);

  async function decide(input: ReviewInput): Promise<string | null> {
    if (!article) return null;
    try {
      const updated = await reviewArticle(article.id, input);
      setNotice(null);
      if (input.decision === 'APPROVED' && input.publish) {
        toast(
          'Approved and published',
          updated.slug
            ? { action: { label: 'View article', to: `/article/${updated.slug}` } }
            : undefined,
        );
      } else if (input.decision === 'APPROVED') {
        toast('Approved. It’s in the publish queue.');
      } else if (input.decision === 'CHANGES_REQUESTED') {
        toast('Changes requested');
      } else {
        toast('Article rejected');
      }
      navigate('/editor/queue');
      return null;
    } catch (err) {
      const code = getErrorCode(err);
      const status = getStatus(err);
      if (code === 'FEEDBACK_REQUIRED') return getErrorMessage(err, FEEDBACK_REQUIRED_MESSAGE);
      if (code === 'CANNOT_REVIEW_OWN_ARTICLE' || status === 403) {
        setNotice(OWN_ARTICLE_MESSAGE);
        return null;
      }
      if (code === 'INVALID_TRANSITION' || status === 409) {
        setNotice(DECIDED_ELSEWHERE_MESSAGE);
        setAttempt((n) => n + 1);
        return null;
      }
      return getErrorMessage(err, "Couldn't save your decision. Try again in a moment.");
    }
  }

  if (loadState === 'loading') return <PageLoader label="Loading story…" />;

  if (loadState === 'notfound') {
    return (
      <div className="page">
        <title>Story not found · Sonder</title>
        <div className="page-header">
          <h1>Story not found</h1>
        </div>
        <EmptyState
          message="We couldn't find this story, or it hasn't been submitted for review."
          action={<ButtonLink to="/editor/queue">Go to the review queue</ButtonLink>}
        />
      </div>
    );
  }

  if (loadState === 'error' || !article) {
    return (
      <div className="page">
        <title>Review · Sonder</title>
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

  const a = article;
  const title = a.title.trim() || 'Untitled story';
  const author = { ...a.author, avatarUrl: mediaUrl(a.author.avatarUrl) };
  const submitted = a.submittedAt ?? a.updatedAt;
  const reviewedVersion =
    a.currentVersion && a.currentVersion > 0 ? `Version ${a.currentVersion}` : 'Latest submission';

  const extra =
    a.status === 'APPROVED' ? (
      <p>
        <Link to="/editor/publish">Go to the publish queue</Link>
      </p>
    ) : a.status === 'PUBLISHED' && a.slug ? (
      <p>
        <Link to={`/article/${a.slug}`}>View the live article</Link>
      </p>
    ) : undefined;

  return (
    <div className="page article-page review-page">
      <title>{`Review: ${title} · Sonder`}</title>
      <p className="review-back">
        <Link to="/editor/queue">
          <ArrowLeft size={16} aria-hidden="true" />
          Review queue
        </Link>
      </p>

      <article className="article" aria-labelledby="article-title">
        <header className="article-header">
          <p className="page-kicker review-kicker">
            Reviewing <span aria-hidden="true">·</span> <StatusBadge status={a.status} />
          </p>
          {a.category && <span className="article-category">{a.category.name}</span>}
          <h1 id="article-title" className="article-title">
            {title}
          </h1>
          {a.excerpt && <p className="article-excerpt">{a.excerpt}</p>}
          <div className="article-byline">
            <Avatar user={author} size={40} />
            <div>
              <Link to={`/author/${a.author.id}`} className="article-author">
                {a.author.name}
              </Link>
              <p className="article-meta">
                Submitted <time dateTime={submitted}>{formatDate(submitted)}</time>
                <span aria-hidden="true"> · </span>
                {a.readingMinutes} min read
              </p>
            </div>
          </div>
        </header>

        {a.coverImageUrl && (
          <CoverImage src={a.coverImageUrl} variant="hero" className="article-cover" />
        )}

        {a.bodyHtml ? <ArticleBody html={a.bodyHtml} /> : <p className="muted">No body text.</p>}

        {a.tags.length > 0 && (
          <ul className="tag-links article-tags" aria-label="Tags">
            {a.tags.map((t) => (
              <li key={t.id}>
                <span className="tag-link">{t.name}</span>
              </li>
            ))}
          </ul>
        )}
      </article>

      <ReviewActions
        status={a.status}
        isOwn={isOwn}
        articleTitle={title}
        onDecide={decide}
        extra={extra}
        notice={notice ? <FormError>{notice}</FormError> : undefined}
      />

      <RightRailContent>
        <section className="rail-section" aria-labelledby="review-author-heading">
          <h2 id="review-author-heading">Author</h2>
          <div className="author-card">
            <Avatar user={author} size={40} />
            <p className="author-card-name">
              <Link to={`/author/${a.author.id}`}>{a.author.name}</Link>
            </p>
          </div>
        </section>
        <section className="rail-section">
          <h2>Status</h2>
          <p className="rail-status">
            <StatusBadge status={a.status} />
          </p>
          <dl className="readonly-list rail-info">
            <dt>Version reviewed</dt>
            <dd>{reviewedVersion}</dd>
            <dt>Submitted</dt>
            <dd>
              <time dateTime={submitted}>{formatDateTime(submitted)}</time>
            </dd>
            <dt>Status</dt>
            <dd>{STATUS_LABELS[a.status]}</dd>
          </dl>
          <p>
            <Link to={`/write/${a.id}/versions`} className="rail-history-link">
              <History size={16} aria-hidden="true" className="title-icon" />
              View version history
            </Link>
          </p>
        </section>
        <AiContextNote articleId={a.id} />
        {a.status !== 'DRAFT' && <SummaryHelper articleId={a.id} />}
        <section className="rail-section" aria-labelledby="review-history-heading">
          <h2 id="review-history-heading">Review history</h2>
          {reviewsError ? (
            <p>{reviewsError}</p>
          ) : reviews === null ? (
            <p>Loading…</p>
          ) : (
            <ReviewTimeline
              reviews={reviews}
              emptyText="No decisions yet. This is the first review."
            />
          )}
        </section>
        <FeedbackThread
          articleId={a.id}
          heading="Notes with the author"
          intro="Only the author and editors can see these notes."
          canPost={a.status !== 'PUBLISHED'}
        />
      </RightRailContent>
    </div>
  );
}
