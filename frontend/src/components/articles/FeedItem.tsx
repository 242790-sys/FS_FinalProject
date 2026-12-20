import { Eye, Heart, MessageCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatDate } from '../../lib/format';
import { mediaUrl, plural } from '../../lib/articles';
import type { ArticleSummary } from '../../types';
import { Avatar } from '../layout/AvatarMenu';
import { CoverImage } from './CoverImage';
import './FeedItem.css';

interface FeedItemProps {
  article: ArticleSummary;
  /** Heading level for the title, so it fits the page outline. */
  headingLevel?: 2 | 3;
  /** Shown instead of the excerpt, e.g. a search headline with highlighted matches. */
  snippet?: ReactNode;
  /** Control below the story details, e.g. the Save button in the Library. */
  action?: ReactNode;
}

/**
 * One story in a feed (docs/07 §5): author line → title → excerpt, thumbnail on the right
 * from 768 px, reading time and counts below. Divider, no card.
 */
export function FeedItem({ article, headingLevel = 2, snippet, action }: FeedItemProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const href = article.slug ? `/article/${article.slug}` : undefined;
  const date = article.publishedAt ?? article.createdAt;
  const titleId = `feed-title-${article.id}`;

  return (
    <article className="feed-item" aria-labelledby={titleId}>
      <div className="feed-item-text">
        <p className="feed-meta">
          <Avatar
            user={{ ...article.author, avatarUrl: mediaUrl(article.author.avatarUrl) }}
            size={24}
          />
          <Link to={`/author/${article.author.id}`} className="feed-author">
            {article.author.name}
          </Link>
          {article.category && (
            <>
              <span aria-hidden="true">in</span>
              <Link to={`/category/${article.category.slug}`} className="feed-category">
                {article.category.name}
              </Link>
            </>
          )}
          <span aria-hidden="true">·</span>
          <time dateTime={date}>{formatDate(date)}</time>
        </p>

        <Heading className="feed-title" id={titleId}>
          {href ? <Link to={href}>{article.title}</Link> : article.title}
        </Heading>

        {snippet ? (
          <p className="feed-excerpt feed-snippet">{snippet}</p>
        ) : (
          article.excerpt && <p className="feed-excerpt">{article.excerpt}</p>
        )}

        <ul className="feed-stats" aria-label="Story details">
          <li>{article.readingMinutes} min read</li>
          <li>
            <span role="img" aria-label={plural(article.viewCount, 'view')} className="feed-stat">
              <Eye size={16} aria-hidden="true" />
              {article.viewCount.toLocaleString()}
            </span>
          </li>
          <li>
            <span role="img" aria-label={plural(article.likeCount, 'like')} className="feed-stat">
              <Heart size={16} aria-hidden="true" />
              {article.likeCount.toLocaleString()}
            </span>
          </li>
          <li>
            <span
              role="img"
              aria-label={plural(article.commentCount, 'comment')}
              className="feed-stat"
            >
              <MessageCircle size={16} aria-hidden="true" />
              {article.commentCount.toLocaleString()}
            </span>
          </li>
        </ul>

        {action && <div className="feed-action">{action}</div>}
      </div>

      {article.coverImageUrl && (
        <div className="feed-thumb" aria-hidden="true">
          {href ? (
            <Link to={href} tabIndex={-1}>
              <CoverImage src={article.coverImageUrl} variant="thumb" />
            </Link>
          ) : (
            <CoverImage src={article.coverImageUrl} variant="thumb" />
          )}
        </div>
      )}
    </article>
  );
}
