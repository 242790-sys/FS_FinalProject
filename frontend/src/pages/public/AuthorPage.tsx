import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { getErrorMessage, getStatus } from '../../api/errors';
import { getUserProfile } from '../../api/users';
import { ArticleFeed } from '../../components/articles/ArticleFeed';
import { Avatar } from '../../components/layout/AvatarMenu';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { FormError } from '../../components/ui/Field';
import { PageLoader } from '../../components/ui/Spinner';
import { mediaUrl, plural } from '../../lib/articles';
import { joinedText } from '../../lib/format';
import { searchHref } from '../../lib/search';
import type { UserProfile } from '../../types';
import './AuthorPage.css';

type State =
  | { id: string; status: 'ready'; profile: UserProfile }
  | { id: string; status: 'not-found' }
  | { id: string; status: 'error'; message: string };

/** `/author/:id`: profile header and the author's published stories (docs/07 §4.1). */
export function AuthorPage() {
  const { id = '' } = useParams();
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getUserProfile(id, controller.signal)
      .then((profile) => setState({ id, status: 'ready', profile }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (getStatus(err) === 404 || getStatus(err) === 400) setState({ id, status: 'not-found' });
        else
          setState({
            id,
            status: 'error',
            message: getErrorMessage(err, "Couldn't load this profile. Try again."),
          });
      });
    return () => controller.abort();
  }, [id, attempt]);

  const current = state?.id === id ? state : null;

  if (!current) {
    return (
      <div className="page">
        <title>Author · Sonder</title>
        <PageLoader label="Loading profile…" />
      </div>
    );
  }

  if (current.status === 'not-found') {
    return (
      <div className="page">
        <title>Author not found · Sonder</title>
        <div className="page-header">
          <h1>Author not found</h1>
        </div>
        <EmptyState
          message="We couldn't find this author. The link may be wrong or the account was removed."
          action={<ButtonLink to="/">Go to Home</ButtonLink>}
        />
      </div>
    );
  }

  if (current.status === 'error') {
    return (
      <div className="page">
        <title>Author · Sonder</title>
        <div className="feed-state">
          <FormError>{current.message}</FormError>
          <Button className="retry-button" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const { profile } = current;
  const joined = joinedText(profile.joinedAt);
  const meta = [plural(profile.publishedCount, 'story', 'stories'), joined]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="page">
      <title>{`${profile.name} · Sonder`}</title>
      <header className="page-header author-header">
        <div className="author-header-main">
          <Avatar user={{ ...profile, avatarUrl: mediaUrl(profile.avatarUrl) }} size={72} />
          <div className="author-header-text">
            <h1>{profile.name}</h1>
            {profile.bio && <p className="author-bio">{profile.bio}</p>}
            <p className="author-meta">{meta}</p>
          </div>
        </div>
        {profile.publishedCount > 0 && (
          <ButtonLink to={searchHref({ author: profile.id })} size="sm">
            Search their stories
          </ButtonLink>
        )}
      </header>
      <h2 className="author-stories-heading">Published stories</h2>
      <ArticleFeed
        key={id}
        label={`Stories by ${profile.name}`}
        query={{ author: id, sort: 'newest' }}
        emptyMessage={`${profile.name} hasn't published any stories yet.`}
        emptyAction={<ButtonLink to="/">Go to Home</ButtonLink>}
      />
    </div>
  );
}
