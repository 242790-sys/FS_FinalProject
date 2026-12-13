import { HttpStatus } from '@nestjs/common';
import { ArticleStatus as S } from '../../common/enums/article-status.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import {
  ALL_WORKFLOW_ACTIONS,
  assertTransitionAllowed,
  invalidTransitionMessage,
  submitProblems,
  TRANSITIONS,
} from './transitions';

const AUTHOR = 'author-id';
const writer = { id: AUTHOR, role: Role.WRITER };
const otherWriter = { id: 'w2', role: Role.WRITER };
const editor = { id: 'ed', role: Role.EDITOR };
const admin = { id: 'adm', role: Role.ADMIN };
const reader = { id: 'r', role: Role.READER };

function errorOf(fn: () => unknown): { status: number; code: string } {
  try {
    fn();
  } catch (e) {
    const ex = e as AppException;
    const body = ex.getResponse() as { error: string };
    return { status: ex.getStatus(), code: body.error };
  }
  throw new Error('expected an exception');
}

describe('TRANSITIONS table (docs/05 §4)', () => {
  it('matches the documented state machine exactly', () => {
    expect(TRANSITIONS).toEqual({
      SUBMIT: {
        from: [S.DRAFT],
        to: S.UNDER_REVIEW,
        roles: [Role.WRITER, Role.ADMIN],
        authorOnly: true,
      },
      APPROVE: {
        from: [S.UNDER_REVIEW],
        to: S.APPROVED,
        roles: [Role.EDITOR, Role.ADMIN],
        notAuthor: true,
      },
      REQUEST_CHANGES: {
        from: [S.UNDER_REVIEW],
        to: S.CHANGES_REQUESTED,
        roles: [Role.EDITOR, Role.ADMIN],
        notAuthor: true,
        feedback: true,
      },
      REJECT: {
        from: [S.UNDER_REVIEW],
        to: S.REJECTED,
        roles: [Role.EDITOR, Role.ADMIN],
        notAuthor: true,
        feedback: true,
      },
      REOPEN_ON_EDIT: {
        from: [S.CHANGES_REQUESTED],
        to: S.DRAFT,
        roles: [Role.WRITER, Role.ADMIN],
        authorOnly: true,
      },
      PUBLISH: {
        from: [S.APPROVED],
        to: S.PUBLISHED,
        roles: [Role.EDITOR, Role.ADMIN],
      },
    });
  });

  it('never leaves PUBLISHED or REJECTED (terminal states)', () => {
    for (const action of ALL_WORKFLOW_ACTIONS) {
      const from = TRANSITIONS[action].from as readonly S[];
      expect(from).not.toContain(S.PUBLISHED);
      expect(from).not.toContain(S.REJECTED);
    }
  });
});

describe('assertTransitionAllowed', () => {
  const at = (status: S, authorId = AUTHOR) => ({ authorId, status });

  it('lets the author submit a draft', () => {
    expect(() =>
      assertTransitionAllowed('SUBMIT', writer, at(S.DRAFT)),
    ).not.toThrow();
  });

  it('hides another writer’s article (404) and blocks a non-author admin (403)', () => {
    expect(
      errorOf(() =>
        assertTransitionAllowed('SUBMIT', otherWriter, at(S.DRAFT)),
      ),
    ).toEqual({ status: HttpStatus.NOT_FOUND, code: 'NOT_FOUND' });
    expect(
      errorOf(() => assertTransitionAllowed('SUBMIT', admin, at(S.DRAFT))),
    ).toEqual({ status: HttpStatus.FORBIDDEN, code: 'NOT_ARTICLE_AUTHOR' });
  });

  it('rejects roles not in the rule', () => {
    expect(
      errorOf(() =>
        assertTransitionAllowed('APPROVE', writer, at(S.UNDER_REVIEW)),
      ),
    ).toEqual({ status: HttpStatus.FORBIDDEN, code: 'FORBIDDEN' });
    expect(
      errorOf(() => assertTransitionAllowed('PUBLISH', reader, at(S.APPROVED))),
    ).toEqual({ status: HttpStatus.FORBIDDEN, code: 'FORBIDDEN' });
  });

  it('forbids reviewing your own article', () => {
    for (const action of ['APPROVE', 'REQUEST_CHANGES', 'REJECT'] as const) {
      expect(
        errorOf(() =>
          assertTransitionAllowed(
            action,
            editor,
            at(S.UNDER_REVIEW, editor.id),
            {
              feedback: 'x',
            },
          ),
        ),
      ).toEqual({
        status: HttpStatus.FORBIDDEN,
        code: 'CANNOT_REVIEW_OWN_ARTICLE',
      });
    }
  });

  it.each([S.DRAFT, S.CHANGES_REQUESTED, S.APPROVED, S.PUBLISHED, S.REJECTED])(
    'approving from %s is INVALID_TRANSITION (409)',
    (status) => {
      expect(
        errorOf(() => assertTransitionAllowed('APPROVE', editor, at(status))),
      ).toEqual({ status: HttpStatus.CONFLICT, code: 'INVALID_TRANSITION' });
    },
  );

  it.each([
    S.DRAFT,
    S.UNDER_REVIEW,
    S.CHANGES_REQUESTED,
    S.PUBLISHED,
    S.REJECTED,
  ])('publishing from %s is INVALID_TRANSITION (409)', (status) => {
    expect(
      errorOf(() => assertTransitionAllowed('PUBLISH', editor, at(status))),
    ).toEqual({ status: HttpStatus.CONFLICT, code: 'INVALID_TRANSITION' });
  });

  it('requires non-blank feedback to request changes or reject', () => {
    for (const action of ['REQUEST_CHANGES', 'REJECT'] as const) {
      for (const feedback of [undefined, null, '', '   ']) {
        expect(
          errorOf(() =>
            assertTransitionAllowed(action, editor, at(S.UNDER_REVIEW), {
              feedback,
            }),
          ),
        ).toEqual({
          status: HttpStatus.BAD_REQUEST,
          code: 'FEEDBACK_REQUIRED',
        });
      }
      expect(() =>
        assertTransitionAllowed(action, editor, at(S.UNDER_REVIEW), {
          feedback: 'Please cite sources.',
        }),
      ).not.toThrow();
    }
    expect(() =>
      assertTransitionAllowed('APPROVE', admin, at(S.UNDER_REVIEW)),
    ).not.toThrow();
  });

  it('lets only the author reopen a CHANGES_REQUESTED article', () => {
    expect(() =>
      assertTransitionAllowed(
        'REOPEN_ON_EDIT',
        writer,
        at(S.CHANGES_REQUESTED),
      ),
    ).not.toThrow();
    expect(
      errorOf(() =>
        assertTransitionAllowed('REOPEN_ON_EDIT', writer, at(S.UNDER_REVIEW)),
      ).code,
    ).toBe('INVALID_TRANSITION');
  });
});

describe('invalidTransitionMessage', () => {
  it('names the current status in plain language', () => {
    expect(invalidTransitionMessage('APPROVE', S.DRAFT)).toBe(
      'This article is a draft. Submit it for review before approving.',
    );
    expect(invalidTransitionMessage('PUBLISH', S.UNDER_REVIEW)).toMatch(
      /in review.*Only approved articles can be published/,
    );
  });

  it('has a message for every action and status', () => {
    for (const action of ALL_WORKFLOW_ACTIONS) {
      for (const status of Object.values(S)) {
        expect(invalidTransitionMessage(action, status).length).toBeGreaterThan(
          10,
        );
      }
    }
  });
});

describe('submitProblems', () => {
  const words = (n: number) =>
    Array.from({ length: n }, () => 'word').join(' ');

  it('accepts a complete article', () => {
    expect(
      submitProblems({
        title: 'A title',
        bodyText: words(200),
        categoryId: 'c',
        tagCount: 5,
      }),
    ).toEqual([]);
  });

  it('lists every missing piece with its field', () => {
    const problems = submitProblems({
      title: '  ',
      bodyText: words(199),
      categoryId: null,
      tagCount: 6,
    });
    expect(problems.map((p) => p.field)).toEqual([
      'title',
      'bodyHtml',
      'categoryId',
      'tags',
    ]);
    expect(problems[1].message).toContain('199');
  });
});
