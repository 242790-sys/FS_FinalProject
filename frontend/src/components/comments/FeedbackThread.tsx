import { useEffect, useId, useState } from 'react';
import { listFeedback, postFeedback } from '../../api/comments';
import { getErrorMessage, getStatus } from '../../api/errors';
import { useNow } from '../../hooks/useNow';
import { commentErrorMessage } from '../../lib/comments';
import type { CommentDto } from '../../types';
import { Button } from '../ui/Button';
import { CommentComposer } from './CommentComposer';
import { CommentBody, CommentHeader } from './CommentItem';
import './Comments.css';

function byOldest(a: CommentDto, b: CommentDto) {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt);
}

/** Flattened, oldest first: a conversation reads top to bottom. */
function asConversation(list: CommentDto[]): CommentDto[] {
  const flat: CommentDto[] = [];
  for (const c of list) {
    flat.push(c);
    for (const r of c.replies ?? []) flat.push(r);
  }
  return flat.sort(byOldest);
}

/**
 * Editorial feedback thread (FR-06.2): private notes between the author and editors,
 * shown in the editor's and the review workspace's right rail. Decisions stay in the
 * review timeline; this is the conversation around them.
 */
export function FeedbackThread({
  articleId,
  heading = 'Notes with the editor',
  intro,
  composerLabel = 'Add a note',
  canPost = true,
}: {
  articleId: string;
  heading?: string;
  intro?: string;
  composerLabel?: string;
  canPost?: boolean;
}) {
  const headingId = useId();
  const now = useNow();
  const [notes, setNotes] = useState<CommentDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listFeedback(articleId)
      .then((list) => {
        if (cancelled) return;
        setNotes(asConversation(list));
        setError(null);
      })
      .catch(
        (err) =>
          !cancelled &&
          setError(getErrorMessage(err, "Couldn't load the notes. Try again in a moment.")),
      );
    return () => {
      cancelled = true;
    };
  }, [articleId, attempt]);

  async function post(body: string): Promise<string | null> {
    try {
      const created = await postFeedback(articleId, { body });
      setNotes((list) => [...(list ?? []), { ...created, replies: [] }]);
      return null;
    } catch (err) {
      if (getStatus(err) === 403) return "You can't add notes to this story.";
      return commentErrorMessage(err);
    }
  }

  return (
    <section className="rail-section feedback-thread" aria-labelledby={headingId}>
      <h2 id={headingId}>{heading}</h2>
      {intro && <p>{intro}</p>}
      {notes === null && !error && <p>Loading notes…</p>}
      {notes === null && error && (
        <>
          <p role="alert">{error}</p>
          <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </>
      )}
      {notes !== null && notes.length === 0 && <p>No notes yet.</p>}
      {notes !== null && notes.length > 0 && (
        <ol className="comment-list" aria-label={heading}>
          {notes.map((c) => (
            <li key={c.id} className="comment" data-state={c.state}>
              <CommentHeader comment={c} now={now} />
              <CommentBody comment={c} />
            </li>
          ))}
        </ol>
      )}
      {canPost && notes !== null && (
        <CommentComposer label={composerLabel} submitLabel="Post note" onSubmit={post} />
      )}
    </section>
  );
}
