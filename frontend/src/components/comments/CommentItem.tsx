import { Link } from 'react-router';
import { relativeTime, mediaUrl } from '../../lib/articles';
import { removedText } from '../../lib/comments';
import { formatDateTime } from '../../lib/format';
import type { CommentDto } from '../../types';
import { Avatar } from '../layout/AvatarMenu';
import './Comments.css';

/** Author, time and body (or the removed placeholder) of one comment. */
export function CommentHeader({ comment: c, now }: { comment: CommentDto; now: number }) {
  return (
    <p className="comment-meta">
      <Avatar user={{ ...c.author, avatarUrl: mediaUrl(c.author.avatarUrl) }} size={28} />
      <Link to={`/author/${c.author.id}`} className="comment-author">
        {c.author.name}
      </Link>
      <span aria-hidden="true">·</span>
      <time dateTime={c.createdAt} title={formatDateTime(c.createdAt)}>
        {relativeTime(c.createdAt, Math.max(now, Date.parse(c.createdAt) || 0))}
      </time>
      {c.editedAt && c.state === 'VISIBLE' && (
        <>
          <span aria-hidden="true">·</span>
          <span title={formatDateTime(c.editedAt)}>Edited</span>
        </>
      )}
    </p>
  );
}

/**
 * The body, or "Removed by a moderator" / "Comment deleted". With `showHidden`
 * (moderators), a hidden comment whose text the server still sends is shown too,
 * labelled, so it can be judged before restoring.
 */
export function CommentBody({
  comment: c,
  showHidden = false,
}: {
  comment: CommentDto;
  showHidden?: boolean;
}) {
  if (c.state === 'VISIBLE' && c.body !== null) return <p className="comment-body">{c.body}</p>;
  const removed = removedText(c.state) ?? 'Comment unavailable';
  if (showHidden && c.state === 'HIDDEN' && c.body) {
    return (
      <>
        <p className="comment-removed">{removed}. Readers can't see this text:</p>
        <p className="comment-body comment-body-hidden">{c.body}</p>
      </>
    );
  }
  return <p className="comment-removed">{removed}</p>;
}
