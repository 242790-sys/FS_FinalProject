import { ArticleStatus } from '../../common/enums/article-status.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import {
  assertAuthorCanEdit,
  canAuthorEdit,
  canDelete,
  canViewUnpublished,
  statusAfterAuthorEdit,
} from './article-rules';

const S = ArticleStatus;
const author = { id: 'author', role: Role.WRITER };
const otherWriter = { id: 'other', role: Role.WRITER };
const editor = { id: 'editor', role: Role.EDITOR };
const admin = { id: 'admin', role: Role.ADMIN };
const reader = { id: 'reader', role: Role.READER };
const article = (status: ArticleStatus) => ({ authorId: 'author', status });

describe('article editing rules (docs/05 §5)', () => {
  it.each([
    [S.DRAFT, true],
    [S.CHANGES_REQUESTED, true],
    [S.UNDER_REVIEW, false],
    [S.APPROVED, false],
    [S.PUBLISHED, false],
    [S.REJECTED, false],
  ])('author can edit %s: %s', (status, expected) => {
    expect(canAuthorEdit(status)).toBe(expected);
  });

  it.each([S.UNDER_REVIEW, S.APPROVED, S.PUBLISHED, S.REJECTED])(
    'locked status %s raises 409 ARTICLE_LOCKED',
    (status) => {
      try {
        assertAuthorCanEdit(status);
        fail('expected an exception');
      } catch (error) {
        expect(error).toBeInstanceOf(AppException);
        expect((error as AppException).getStatus()).toBe(409);
        expect((error as AppException).getResponse()).toMatchObject({
          error: 'ARTICLE_LOCKED',
        });
      }
    },
  );

  it('a save moves CHANGES_REQUESTED to DRAFT and keeps DRAFT', () => {
    expect(statusAfterAuthorEdit(S.CHANGES_REQUESTED)).toBe(S.DRAFT);
    expect(statusAfterAuthorEdit(S.DRAFT)).toBe(S.DRAFT);
    expect(() => statusAfterAuthorEdit(S.PUBLISHED)).toThrow();
  });

  it('author deletes only drafts; admin deletes anything', () => {
    expect(canDelete(author, article(S.DRAFT))).toBe(true);
    expect(canDelete(author, article(S.CHANGES_REQUESTED))).toBe(false);
    expect(canDelete(author, article(S.PUBLISHED))).toBe(false);
    expect(canDelete(otherWriter, article(S.DRAFT))).toBe(false);
    expect(canDelete(editor, article(S.DRAFT))).toBe(false);
    for (const status of Object.values(S)) {
      expect(canDelete(admin, article(status))).toBe(true);
    }
  });

  it('who can open an unpublished article', () => {
    expect(canViewUnpublished(author, article(S.DRAFT))).toBe(true);
    expect(canViewUnpublished(otherWriter, article(S.UNDER_REVIEW))).toBe(
      false,
    );
    expect(canViewUnpublished(reader, article(S.UNDER_REVIEW))).toBe(false);
    expect(canViewUnpublished(editor, article(S.DRAFT))).toBe(false);
    expect(canViewUnpublished(editor, article(S.UNDER_REVIEW))).toBe(true);
    expect(canViewUnpublished(admin, article(S.DRAFT))).toBe(true);
  });
});
