import { Link, useNavigate, useParams } from 'react-router';
import { createPost } from '../../api/communities';
import { PostForm } from '../../components/communities/PostForm';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { CommunityStates } from './CommunityStates';
import { useCommunity } from './useCommunity';
import '../../components/communities/Communities.css';

/** `/communities/:slug/new`: members write a post (docs/07 §4.1). */
export default function NewPostPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const { community: c, error, reload } = useCommunity(slug);
  if (!c) return <CommunityStates error={error} onRetry={reload} />;
  const home = `/communities/${c.slug}`;

  return (
    <div className="page">
      <title>{`New post in ${c.name} · Sonder`}</title>
      <div className="page-header">
        <div className="community-header-text">
          <p className="page-kicker">
            <Link to={home}>{c.name}</Link>
          </p>
          <h1>New post</h1>
        </div>
      </div>
      {c.can.takePart ? (
        <PostForm
          submitLabel="Post"
          onCancel={() => navigate(home)}
          onSubmit={async (input) => {
            const post = await createPost(c.id, input);
            // Replace: going back from the post should not land on the empty form.
            navigate(`${home}/posts/${post.id}`, { replace: true });
          }}
        />
      ) : (
        <EmptyState
          message={
            c.archived
              ? 'This community is archived, so nobody can post in it.'
              : 'Only members can post. Join the community first.'
          }
          action={<ButtonLink to={home}>Go to {c.name}</ButtonLink>}
        />
      )}
    </div>
  );
}
