import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { CommentState, CommentType } from '../../common/enums/comment.enum';
import { Role } from '../../common/enums/role.enum';
import {
  canDeleteComment,
  canUseFeedback,
  commentBodyProblems,
  commentCountDelta,
  commentsClosed,
  countsTowardTotal,
  normalizeCommentBody,
  parentProblem,
} from './comment-rules';
import { CreateCommentDto, ModerateCommentDto } from './dto/comment-input.dto';

const { PUBLIC, EDITORIAL } = CommentType;
const { VISIBLE, HIDDEN, DELETED } = CommentState;

function validate(body: unknown, parentId?: unknown) {
  const dto = plainToInstance(CreateCommentDto, { body, parentId });
  return { dto, errors: validateSync(dto) };
}

describe('comment body', () => {
  it('trims, normalises line endings and strips control characters', () => {
    expect(normalizeCommentBody('  hello\r\nworld\r  ')).toBe('hello\nworld');
    expect(normalizeCommentBody('a\u0000b\u0007c\u001Bd\u007Fe')).toBe('abcde');
    expect(normalizeCommentBody('zero\u200Bwidth\u202Eflip\uFEFF')).toBe(
      'zerowidthflip',
    );
    expect(normalizeCommentBody('tab\tkept')).toBe('tab\tkept');
    expect(normalizeCommentBody('a   \nb')).toBe('a\nb');
    expect(normalizeCommentBody('a\n\n\n\n\nb')).toBe('a\n\nb');
  });

  it('keeps HTML as literal text (rendered as text, never as markup)', () => {
    expect(normalizeCommentBody('<script>alert(1)</script>')).toBe(
      '<script>alert(1)</script>',
    );
  });

  it('leaves non-strings for the validators', () => {
    expect(normalizeCommentBody(42)).toBe(42);
    expect(normalizeCommentBody(null)).toBeNull();
  });

  it('accepts 1–2000 characters after trimming', () => {
    expect(validate('ok').errors).toHaveLength(0);
    expect(validate('x'.repeat(2000)).errors).toHaveLength(0);
    expect(validate(`  ${'x'.repeat(2000)}  `).errors).toHaveLength(0);
    expect(validate('x'.repeat(2001)).errors).toHaveLength(1);
    expect(validate('   ').errors).toHaveLength(1);
    expect(validate('\u0000\u0001').errors).toHaveLength(1);
    expect(validate(123).errors).toHaveLength(1);
    expect(validate(undefined).errors).toHaveLength(1);
  });

  it('stores the normalised body on the DTO', () => {
    expect(validate('  hi\r\n there ').dto.body).toBe('hi\n there');
  });

  it('requires parentId to be a uuid when present', () => {
    expect(validate('ok', 'nope').errors).toHaveLength(1);
    expect(
      validate('ok', '6f1c1b8e-8c44-4a52-9d7a-0a0f8a7f1e2b').errors,
    ).toHaveLength(0);
  });

  it('commentBodyProblems mirrors the DTO rules', () => {
    expect(commentBodyProblems('fine')).toEqual([]);
    expect(commentBodyProblems('')).toHaveLength(1);
    expect(commentBodyProblems('x'.repeat(2001))).toHaveLength(1);
    expect(commentBodyProblems(5)).toHaveLength(1);
  });

  it('moderation accepts only HIDDEN or VISIBLE', () => {
    const check = (state: unknown) =>
      validateSync(plainToInstance(ModerateCommentDto, { state })).length;
    expect(check('HIDDEN')).toBe(0);
    expect(check('VISIBLE')).toBe(0);
    expect(check('DELETED')).toBe(1);
    expect(check(undefined)).toBe(1);
  });
});

describe('comment_count bookkeeping', () => {
  it('counts only VISIBLE PUBLIC comments', () => {
    expect(countsTowardTotal(PUBLIC, VISIBLE)).toBe(true);
    expect(countsTowardTotal(PUBLIC, HIDDEN)).toBe(false);
    expect(countsTowardTotal(PUBLIC, DELETED)).toBe(false);
    expect(countsTowardTotal(EDITORIAL, VISIBLE)).toBe(false);
  });

  it.each([
    [PUBLIC, null, VISIBLE, 1], // new public comment
    [EDITORIAL, null, VISIBLE, 0], // new feedback
    [PUBLIC, VISIBLE, HIDDEN, -1], // hide
    [PUBLIC, HIDDEN, VISIBLE, 1], // restore
    [PUBLIC, VISIBLE, DELETED, -1], // delete visible
    [PUBLIC, HIDDEN, DELETED, 0], // delete hidden: already not counted
    [PUBLIC, VISIBLE, VISIBLE, 0],
    [PUBLIC, HIDDEN, HIDDEN, 0],
    [EDITORIAL, VISIBLE, DELETED, 0],
  ] as const)('%s %s → %s = %d', (type, from, to, delta) => {
    expect(commentCountDelta(type, from, to)).toBe(delta);
  });

  it('a hide/restore/delete cycle never goes below what was added', () => {
    let count = 0;
    count += commentCountDelta(PUBLIC, null, VISIBLE);
    count += commentCountDelta(PUBLIC, VISIBLE, HIDDEN);
    count += commentCountDelta(PUBLIC, HIDDEN, VISIBLE);
    count += commentCountDelta(PUBLIC, VISIBLE, HIDDEN);
    count += commentCountDelta(PUBLIC, HIDDEN, DELETED);
    expect(count).toBe(0);
  });
});

describe('comment permissions and replies', () => {
  const author = { id: 'author', role: Role.WRITER };
  const otherWriter = { id: 'w2', role: Role.WRITER };
  const reader = { id: 'r', role: Role.READER };
  const editor = { id: 'e', role: Role.EDITOR };
  const admin = { id: 'a', role: Role.ADMIN };
  const article = { authorId: 'author' };

  it('feedback thread: author, editors and admins only', () => {
    expect(canUseFeedback(author, article)).toBe(true);
    expect(canUseFeedback(editor, article)).toBe(true);
    expect(canUseFeedback(admin, article)).toBe(true);
    expect(canUseFeedback(otherWriter, article)).toBe(false);
    expect(canUseFeedback(reader, article)).toBe(false);
  });

  it('delete: own comment, or editors and admins', () => {
    const own = { authorId: 'r' };
    expect(canDeleteComment(reader, own)).toBe(true);
    expect(canDeleteComment(otherWriter, own)).toBe(false);
    expect(canDeleteComment(author, own)).toBe(false);
    expect(canDeleteComment(editor, own)).toBe(true);
    expect(canDeleteComment(admin, own)).toBe(true);
  });

  const parent = {
    articleId: 'art',
    parentId: null,
    type: PUBLIC,
    state: VISIBLE,
  };

  it('accepts a reply to a visible top-level comment of the same thread', () => {
    expect(parentProblem(parent, 'art', PUBLIC)).toBeNull();
  });

  it('rejects missing, nested, cross-article, cross-type and removed parents', () => {
    expect(parentProblem(null, 'art', PUBLIC)).toMatch(/does not exist/);
    expect(parentProblem({ ...parent, parentId: 'p' }, 'art', PUBLIC)).toMatch(
      /one level/,
    );
    expect(parentProblem(parent, 'other', PUBLIC)).toMatch(/different/);
    expect(parentProblem(parent, 'art', EDITORIAL)).toMatch(/different/);
    expect(parentProblem({ ...parent, state: HIDDEN }, 'art', PUBLIC)).toMatch(
      /removed/,
    );
    expect(parentProblem({ ...parent, state: DELETED }, 'art', PUBLIC)).toMatch(
      /removed/,
    );
  });

  it('COMMENTS_CLOSED is a 409', () => {
    const error = commentsClosed(ArticleStatus.UNDER_REVIEW);
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toEqual(
      expect.objectContaining({ error: 'COMMENTS_CLOSED' }),
    );
  });
});
