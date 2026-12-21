import { EyeOff, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  commentOnPost,
  deletePost,
  deletePostComment,
  getPost,
  listPostComments,
  moderatePost,
  moderatePostComment,
  updatePost,
  updatePostComment,
} from '../../api/communities';
import { getErrorMessage } from '../../api/errors';
import { CommentsSection, type CommentSource } from '../../components/comments/CommentsSection';
import { PostForm } from '../../components/communities/PostForm';
import { useLoad } from '../../components/communities/useLoad';
import { Avatar } from '../../components/layout/AvatarMenu';
import { Button, ButtonLink } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { FormError } from '../../components/ui/Field';
import { PageLoader } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { useAuth } from '../../context/auth';
import { mediaUrl } from '../../lib/articles';
import { formatDateTime } from '../../lib/format';
import '../../components/communities/Communities.css';

const POST_COMMENTS: CommentSource = {
  list: listPostComments,
  post: commentOnPost,
  remove: deletePostComment,
  moderate: moderatePostComment,
  edit: updatePostComment,
  countsVisibleOnly: true,
};

/** `/communities/:slug/posts/:id`: one post and its comments (docs/07 §4.1). */
export default function PostPage() {
  const { id = '' } = useParams();
  const { user, status } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const viewer = status === 'loading' ? null : (user?.id ?? 'visitor');
  const state = useLoad(
    viewer && `${id}|${viewer}`,
    () => getPost(id),
    "Couldn't load this post. Try again in a moment.",
  );
  // The post being edited, so that opening another one doesn't start in the form.
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (state.error?.status === 404) {
    return (
      <div className="page">
        <title>Post not found · Sonder</title>
        <h1>Post not found</h1>
        <EmptyState
          message="It may have been deleted, or only members can see it."
          action={<ButtonLink to="/communities">See all communities</ButtonLink>}
        />
      </div>
    );
  }
  if (state.error) {
    return (
      <div className="page">
        <FormError>{state.error.message}</FormError>
        <Button className="retry-button" onClick={state.reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (state.loading || !state.data) return <PageLoader label="Loading post…" />;

  const post = state.data;
  const home = `/communities/${post.community.slug}`;
  const hidden = post.state === 'HIDDEN';
  const title = post.title ?? 'Post removed';

  async function run(action: () => Promise<void>, failed: string) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(getErrorMessage(err, failed));
    } finally {
      setBusy(false);
    }
  }
  const moderate = () =>
    run(async () => {
      state.setData(await moderatePost(post.id, hidden ? 'VISIBLE' : 'HIDDEN'));
      toast(hidden ? 'Post restored' : 'Post hidden from members');
    }, "Couldn't change the post. Try again.");

  return (
    <div className="page">
      <title>{`${title} · ${post.community.name} · Sonder`}</title>
      <article className="post">
        <p className="page-kicker">
          <Link to={home}>{post.community.name}</Link>
        </p>
        {editing === post.id && post.can.edit ? (
          <>
            <h1>Edit post</h1>
            <PostForm
              initial={{ title: post.title ?? '', body: post.body ?? '' }}
              submitLabel="Save post"
              onCancel={() => setEditing(null)}
              onSubmit={async (input) => {
                state.setData(await updatePost(post.id, input));
                setEditing(null);
                toast('Post saved');
              }}
            />
          </>
        ) : (
          <>
            <h1>{title}</h1>
            <p className="comment-meta">
              <Avatar
                user={{ ...post.author, avatarUrl: mediaUrl(post.author.avatarUrl) }}
                size={28}
              />
              <Link to={`/author/${post.author.id}`} className="comment-author">
                {post.author.name}
              </Link>
              <span aria-hidden="true">·</span>
              <time dateTime={post.createdAt}>{formatDateTime(post.createdAt)}</time>
              {post.editedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span title={formatDateTime(post.editedAt)}>Edited</span>
                </>
              )}
            </p>
            {hidden && (
              <p className="community-notice">
                {post.can.moderate
                  ? "A moderator removed this post. Other people can't read it or its comments."
                  : 'A moderator removed this post.'}
              </p>
            )}
            {post.body !== null && <p className="community-text">{post.body}</p>}
            {(post.can.edit || post.can.moderate || post.can.remove) && (
              <div className="comment-actions">
                {post.can.edit && (
                  <button
                    type="button"
                    className="comment-action"
                    onClick={() => setEditing(post.id)}
                  >
                    <Pencil size={16} aria-hidden="true" />
                    Edit post
                  </button>
                )}
                {post.can.moderate && (
                  <button
                    type="button"
                    className="comment-action"
                    disabled={busy}
                    onClick={moderate}
                  >
                    {hidden ? (
                      <RotateCcw size={16} aria-hidden="true" />
                    ) : (
                      <EyeOff size={16} aria-hidden="true" />
                    )}
                    {hidden ? 'Restore post' : 'Hide post'}
                  </button>
                )}
                {post.can.remove && (
                  <button
                    type="button"
                    className="comment-action"
                    disabled={busy}
                    onClick={() => {
                      setActionError(null);
                      setAsking(true);
                    }}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    Delete post
                  </button>
                )}
              </div>
            )}
            {actionError && !asking && <FormError>{actionError}</FormError>}
          </>
        )}
      </article>

      {post.body !== null && (
        <CommentsSection
          key={post.id}
          articleId={post.id}
          articlePath={`${home}/posts/${post.id}`}
          initialCount={post.commentCount}
          source={POST_COMMENTS}
          rights={{
            comment: post.can.comment,
            moderate: post.can.moderate,
            closedNote: hidden ? (
              'Nobody can comment while the post is hidden.'
            ) : post.community.archived ? (
              'This community is archived, so comments are closed.'
            ) : (
              <>
                Only members can comment. <Link to={home}>Go to {post.community.name} to join</Link>
              </>
            ),
          }}
        />
      )}

      <ConfirmDialog
        open={asking}
        title="Delete post?"
        confirmLabel="Delete post"
        busy={busy}
        error={actionError}
        onCancel={() => setAsking(false)}
        onConfirm={() =>
          run(async () => {
            await deletePost(post.id);
            toast('Post deleted');
            navigate(home, { replace: true });
          }, "Couldn't delete the post. Try again.")
        }
      >
        <p>
          {post.author.id === user?.id ? 'Your post' : 'This post'} and its comments will no longer
          be shown to anyone. This can’t be undone.
        </p>
      </ConfirmDialog>
    </div>
  );
}
