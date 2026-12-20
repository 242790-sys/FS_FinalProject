import { Bookmark } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { saveArticle, unsaveArticle } from '../../api/bookmarks';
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
  saved: boolean;
  /** In a list of stories: names the story for screen readers. */
  title?: string;
}

/**
 * Save toggle (aria-pressed), same behaviour as LikeButton: updates straight away, rolls
 * back if the server says no, and asks logged-out visitors to log in and come back.
 */
export function SaveButton({ articleId, articlePath, saved: initialSaved, title }: Props) {
  const { user } = useAuth();
  const [saved, setSaved] = useState(initialSaved);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(false);
  const pending = useRef(false);

  async function toggle() {
    if (!user) {
      setPrompt(true);
      return;
    }
    if (pending.current) return;
    pending.current = true;
    const next = !saved;
    setSaved(next);
    setError(null);
    try {
      if (next) await saveArticle(articleId);
      else await unsaveArticle(articleId);
    } catch (err) {
      setSaved(!next);
      setError(
        getErrorMessage(
          err,
          next
            ? "Couldn't save this story. Try again."
            : "Couldn't remove this story from your Library. Try again.",
        ),
      );
    } finally {
      pending.current = false;
    }
  }

  const pressed = !!user && saved;

  return (
    <div className="like-row">
      <Button
        className="like-button"
        size={title ? 'sm' : undefined}
        aria-pressed={pressed}
        icon={<Bookmark size={18} aria-hidden="true" />}
        onClick={toggle}
      >
        {pressed ? 'Saved' : 'Save'}
        {title && <span className="visually-hidden">: {title}</span>}
      </Button>
      {prompt && !user && (
        <p className="like-note" role="status">
          <Link to={loginPath(articlePath)}>Log in to save this story</Link>
        </p>
      )}
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}
