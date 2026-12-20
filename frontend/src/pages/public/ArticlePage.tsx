import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { recordArticleView } from '../../api/analytics';
import { getArticleBySlug } from '../../api/articles';
import { getErrorMessage, getStatus } from '../../api/errors';
import { RelatedStories } from '../../components/ai/RelatedStories';
import { ArticleBody } from '../../components/articles/ArticleBody';
import { CoverImage } from '../../components/articles/CoverImage';
import { LikeButton } from '../../components/articles/LikeButton';
import { ReadingProgress } from '../../components/articles/ReadingProgress';
import { SaveButton } from '../../components/articles/SaveButton';
import { CommentsSection } from '../../components/comments/CommentsSection';
import { Avatar } from '../../components/layout/AvatarMenu';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button, ButtonLink } from '../../components/ui/Button';
import { FormError } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageLoader } from '../../components/ui/Spinner';
import { useAuth } from '../../context/auth';
import { formatDate } from '../../lib/format';
import { mediaUrl, plural } from '../../lib/articles';
import type { ArticleDetail } from '../../types';
import './ArticlePage.css';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; article: ArticleDetail }
  | { kind: 'notfound' }
  | { kind: 'error'; message: string };

/** Reader view of a published story (docs/07 §4.1). */
export function ArticlePage() {
  const { slug = '' } = useParams();
  const { user, status } = useAuth();
  // `likedByMe` and `savedByMe` depend on who is asking, so the story reloads when that changes.
  const viewer = status === 'loading' ? null : (user?.id ?? 'anonymous');
  const key = `${slug}|${viewer ?? ''}`;
  const [state, setState] = useState<{ key: string; value: State }>({
    key,
    value: { kind: 'loading' },
  });
  const [attempt, setAttempt] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  // Live counts after a like or a new comment (the rail shows them too).
  const [likes, setLikes] = useState<{ key: string; count: number } | null>(null);
  const [commentCount, setCommentCount] = useState<{ key: string; count: number } | null>(null);

  // A new slug (or viewer) starts in the loading state.
  if (state.key !== key) setState({ key, value: { kind: 'loading' } });

  useEffect(() => {
    // Wait for the session check so the request carries the token (likedByMe).
    if (viewer === null) return;
    let cancelled = false;
    getArticleBySlug(slug)
      .then((article) => !cancelled && setState({ key, value: { kind: 'ready', article } }))
      .catch((err) => {
        if (cancelled) return;
        setState({
          key,
          value:
            getStatus(err) === 404
              ? { kind: 'notfound' }
              : {
                  kind: 'error',
                  message: getErrorMessage(err, "Couldn't load this story. Try again in a moment."),
                },
        });
      });
    return () => {
      cancelled = true;
    };
  }, [slug, viewer, key, attempt]);

  // Count one view per story per mount (FR-10.1). The ref survives StrictMode's second effect
  // run and the reload after the session check, so the request goes out once. Authors reading
  // their own story and anything not published are not counted. Failures are ignored.
  const viewedRef = useRef<string | null>(null);
  const loaded = state.value.kind === 'ready' ? state.value.article : null;
  const viewTarget =
    loaded && loaded.status === 'PUBLISHED' && loaded.author.id !== user?.id ? loaded.id : null;
  useEffect(() => {
    if (!viewTarget || viewedRef.current === viewTarget) return;
    viewedRef.current = viewTarget;
    recordArticleView(viewTarget).catch(() => {});
  }, [viewTarget]);

  const s = state.value;

  if (s.kind === 'loading') return <PageLoader label="Loading story…" />;

  if (s.kind === 'notfound') {
    return (
      <div className="page">
        <title>Story not found · Sonder</title>
        <div className="page-header">
          <h1>Story not found</h1>
        </div>
        <EmptyState
          message="This story doesn't exist or isn't published."
          action={<ButtonLink to="/">Go to Home</ButtonLink>}
        />
      </div>
    );
  }

  if (s.kind === 'error') {
    return (
      <div className="page">
        <title>Sonder</title>
        <FormError>{s.message}</FormError>
        <Button
          className="retry-button"
          onClick={() => {
            setState({ key, value: { kind: 'loading' } });
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  const a = s.article;
  const date = a.publishedAt ?? a.createdAt;
  const author = { ...a.author, avatarUrl: mediaUrl(a.author.avatarUrl) };
  const articlePath = `/article/${slug}`;
  const likeCount = likes?.key === key ? likes.count : a.likeCount;
  const comments = commentCount?.key === key ? commentCount.count : a.commentCount;

  return (
    <>
      <ReadingProgress bodyRef={bodyRef} />
      <div className="page article-page">
        <title>{`${a.title} · Sonder`}</title>
        <article className="article" aria-labelledby="article-title">
          <header className="article-header">
            {a.category && (
              <Link to={`/category/${a.category.slug}`} className="article-category">
                {a.category.name}
              </Link>
            )}
            <h1 id="article-title" className="article-title">
              {a.title}
            </h1>
            {a.excerpt && <p className="article-excerpt">{a.excerpt}</p>}
            <div className="article-byline">
              <Avatar user={author} size={40} />
              <div>
                <Link to={`/author/${a.author.id}`} className="article-author">
                  {a.author.name}
                </Link>
                <p className="article-meta">
                  <time dateTime={date}>{formatDate(date)}</time>
                  <span aria-hidden="true"> · </span>
                  {a.readingMinutes} min read
                </p>
              </div>
            </div>
          </header>

          {a.coverImageUrl && (
            <CoverImage src={a.coverImageUrl} variant="hero" className="article-cover" />
          )}

          <ArticleBody ref={bodyRef} html={a.bodyHtml} />

          {a.tags.length > 0 && (
            <ul className="tag-links article-tags" aria-label="Tags">
              {a.tags.map((t) => (
                <li key={t.id}>
                  <Link to={`/tag/${t.slug}`} className="tag-link">
                    {t.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <div className="article-engagement">
            <LikeButton
              key={key}
              articleId={a.id}
              articlePath={articlePath}
              liked={!!a.likedByMe}
              count={a.likeCount}
              onChange={(next) => setLikes({ key, count: next.count })}
            />
            <SaveButton
              key={`save:${key}`}
              articleId={a.id}
              articlePath={articlePath}
              saved={!!a.savedByMe}
            />
          </div>
        </article>

        <CommentsSection
          key={key}
          articleId={a.id}
          articlePath={articlePath}
          initialCount={a.commentCount}
          onCountChange={(count) => setCommentCount({ key, count })}
        />

        <RightRailContent>
          <section className="rail-section" aria-labelledby="author-card-heading">
            <h2 id="author-card-heading" className="visually-hidden">
              About the author
            </h2>
            <div className="author-card">
              <Avatar user={author} size={48} />
              <div>
                <p className="author-card-name">
                  <Link to={`/author/${a.author.id}`}>{a.author.name}</Link>
                </p>
                <p>Writer on Sonder</p>
              </div>
            </div>
          </section>
          <RelatedStories articleId={a.id} />
          <section className="rail-section">
            <h2>Article info</h2>
            <dl className="readonly-list rail-info">
              <dt>Published</dt>
              <dd>{formatDate(a.publishedAt)}</dd>
              <dt>Reading time</dt>
              <dd>{a.readingMinutes} min</dd>
              {a.category && (
                <>
                  <dt>Category</dt>
                  <dd>
                    <Link to={`/category/${a.category.slug}`}>{a.category.name}</Link>
                  </dd>
                </>
              )}
              <dt>Views</dt>
              <dd>{plural(a.viewCount, 'view')}</dd>
              <dt>Likes</dt>
              <dd>{plural(likeCount, 'like')}</dd>
              <dt>Comments</dt>
              <dd>{plural(comments, 'comment')}</dd>
            </dl>
          </section>
        </RightRailContent>
      </div>
    </>
  );
}
