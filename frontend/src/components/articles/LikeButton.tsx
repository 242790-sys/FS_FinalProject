import { Heart } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { likeArticle, unlikeArticle } from '../../api/articles';
import { getErrorMessage } from '../../api/errors';
import { useAuth } from '../../context/auth';
import { loginPath } from '../../routes/landing';
import { Button } from '../ui/Button';
import { FieldError } from '../ui/Field';
import '../comments/Comments.css';

interface Props {
  articleId: string;
  /** Path to come back to after logging in. */
  articlePath: string;
  liked: boolean;
  count: number;
  onChange?: (state: { liked: boolean; count: number }) => void;
}

/**
 * Like toggle (aria-pressed) with a count. Updates straight away and rolls back if the
 * server says no. Logged-out visitors get a prompt to log in and come back.
 */
export function LikeButton({
  articleId,
  articlePath,
  liked: initialLiked,
  count: initialCount,
  onChange,
}: Props) {
  const { user } = useAuth();
  const [state, setState] = useState({ liked: initialLiked, count: initialCount });
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(false);
  const pending = useRef(false);

  function apply(next: { liked: boolean; count: number }) {
    setState(next);
    onChange?.(next);
  }

  async function toggle() {
    if (!user) {
      setPrompt(true);
      return;
    }
    if (pending.current) return;
    pending.current = true;
    const before = state;
    const next = {
      liked: !before.liked,
      count: Math.max(0, before.count + (before.liked ? -1 : 1)),
    };
    apply(next);
    setError(null);
    try {
      if (next.liked) await likeArticle(articleId);
      else await unlikeArticle(articleId);
    } catch (err) {
      apply(before);
      setError(
        getErrorMessage(
          err,
          next.liked
            ? "Couldn't save your like. Try again."
            : "Couldn't remove your like. Try again.",
        ),
      );
    } finally {
      pending.current = false;
    }
  }

  const countText = `${state.count.toLocaleString()} ${state.count === 1 ? 'like' : 'likes'}`;

  return (
    <div className="like-row">
      <Button
        className="like-button"
        aria-pressed={!!user && state.liked}
        icon={<Heart size={18} aria-hidden="true" />}
        onClick={toggle}
      >
        {user && state.liked ? 'Liked' : 'Like'}
        <span aria-hidden="true"> · {state.count.toLocaleString()}</span>
        <span className="visually-hidden">, {countText}</span>
      </Button>
      {prompt && !user && (
        <p className="like-note" role="status">
          <Link to={loginPath(articlePath)}>Log in to like this story</Link>
        </p>
      )}
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}
