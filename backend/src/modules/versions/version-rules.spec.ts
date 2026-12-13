import { ArticleStatus as S } from '../../common/enums/article-status.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import {
  assertCanRestore,
  canViewVersions,
  contentChanged,
  VersionContent,
} from './version-rules';

const BASE: VersionContent = {
  title: 'Title',
  excerpt: 'Short',
  bodyHtml: '<p>Body</p>',
  categoryId: 'cat-1',
  tagSlugs: ['a', 'b'],
};

function errorOf(fn: () => void): { status: number; code: string } {
  try {
    fn();
  } catch (e) {
    const ex = e as AppException;
    return {
      status: ex.getStatus(),
      code: (ex.getResponse() as { error: string }).error,
    };
  }
  throw new Error('expected a throw');
}

describe('contentChanged (FR-05.1 change detection)', () => {
  it('is true when there is no previous version', () => {
    expect(contentChanged(null, BASE)).toBe(true);
  });

  it('is false for identical content', () => {
    expect(contentChanged(BASE, { ...BASE })).toBe(false);
  });

  it('ignores tag order and duplicates', () => {
    expect(contentChanged(BASE, { ...BASE, tagSlugs: ['b', 'a', 'a'] })).toBe(
      false,
    );
  });

  it('treats empty and null excerpts as the same', () => {
    expect(
      contentChanged({ ...BASE, excerpt: null }, { ...BASE, excerpt: '' }),
    ).toBe(false);
  });

  it.each([
    ['title', { title: 'Other' }],
    ['excerpt', { excerpt: 'Different' }],
    ['body', { bodyHtml: '<p>Body!</p>' }],
    ['category', { categoryId: 'cat-2' }],
    ['category cleared', { categoryId: null }],
    ['tags added', { tagSlugs: ['a', 'b', 'c'] }],
    ['tags removed', { tagSlugs: ['a'] }],
  ])('detects a change in %s', (_label, patch) => {
    expect(contentChanged(BASE, { ...BASE, ...patch })).toBe(true);
  });
});

describe('canViewVersions', () => {
  const article = (status: S) => ({ authorId: 'w1', status });

  it('lets the author see any status', () => {
    for (const status of Object.values(S)) {
      expect(
        canViewVersions({ id: 'w1', role: Role.WRITER }, article(status)),
      ).toBe(true);
    }
  });

  it('hides drafts from editors but shows later statuses', () => {
    const editor = { id: 'e1', role: Role.EDITOR };
    expect(canViewVersions(editor, article(S.DRAFT))).toBe(false);
    expect(canViewVersions(editor, article(S.UNDER_REVIEW))).toBe(true);
    expect(canViewVersions(editor, article(S.CHANGES_REQUESTED))).toBe(true);
  });

  it('hides everything from other writers and readers', () => {
    expect(
      canViewVersions({ id: 'w2', role: Role.WRITER }, article(S.UNDER_REVIEW)),
    ).toBe(false);
    expect(
      canViewVersions({ id: 'r1', role: Role.READER }, article(S.PUBLISHED)),
    ).toBe(false);
  });

  it('lets admins see any status', () => {
    expect(
      canViewVersions({ id: 'a1', role: Role.ADMIN }, article(S.DRAFT)),
    ).toBe(true);
  });
});

describe('assertCanRestore (FR-05.4)', () => {
  const author = { id: 'w1', role: Role.WRITER };
  const admin = { id: 'a1', role: Role.ADMIN };
  const article = (status: S) => ({ authorId: 'w1', status });

  it.each([S.DRAFT, S.CHANGES_REQUESTED])(
    'allows the author and an admin in %s',
    (status) => {
      expect(() => assertCanRestore(author, article(status))).not.toThrow();
      expect(() => assertCanRestore(admin, article(status))).not.toThrow();
    },
  );

  it.each([S.UNDER_REVIEW, S.APPROVED, S.PUBLISHED, S.REJECTED])(
    'rejects %s with 409 ARTICLE_LOCKED, admins included',
    (status) => {
      expect(errorOf(() => assertCanRestore(author, article(status)))).toEqual({
        status: 409,
        code: 'ARTICLE_LOCKED',
      });
      expect(errorOf(() => assertCanRestore(admin, article(status)))).toEqual({
        status: 409,
        code: 'ARTICLE_LOCKED',
      });
    },
  );

  it('gives another writer 404', () => {
    expect(
      errorOf(() =>
        assertCanRestore({ id: 'w2', role: Role.WRITER }, article(S.DRAFT)),
      ),
    ).toEqual({ status: 404, code: 'NOT_FOUND' });
  });

  it('gives an editor who can see the article 403', () => {
    expect(
      errorOf(() =>
        assertCanRestore(
          { id: 'e1', role: Role.EDITOR },
          article(S.CHANGES_REQUESTED),
        ),
      ),
    ).toEqual({ status: 403, code: 'NOT_ARTICLE_AUTHOR' });
  });
});
