import { describe, expect, it } from 'vitest';
import { makeArticle } from '../test/fixtures';
import { makeUser } from '../test/utils';
import { diffText, htmlToText, restoreCheck, versionReasonLabel } from './versions';

describe('versionReasonLabel', () => {
  it('uses plain wording for each reason', () => {
    expect(versionReasonLabel({ reason: 'CREATE', restoredFrom: null })).toBe('First saved');
    expect(versionReasonLabel({ reason: 'SAVE', restoredFrom: null })).toBe('Saved');
    expect(versionReasonLabel({ reason: 'SUBMIT', restoredFrom: null })).toBe(
      'Submitted for review',
    );
    expect(versionReasonLabel({ reason: 'PUBLISH', restoredFrom: null })).toBe('Published');
    expect(versionReasonLabel({ reason: 'RESTORE', restoredFrom: 3 })).toBe('Restored from v3');
    expect(versionReasonLabel({ reason: 'RESTORE', restoredFrom: null })).toBe('Restored');
  });
});

describe('htmlToText', () => {
  it('keeps paragraphs apart and drops markup', () => {
    expect(
      htmlToText('<p>One <strong>bold</strong> word.</p><h2>Two</h2><ul><li>a</li></ul>'),
    ).toBe('One bold word.\n\nTwo\n\na');
    expect(htmlToText('<p><img src=x onerror="alert(1)">Safe</p>')).toBe('Safe');
    expect(htmlToText(null)).toBe('');
  });
});

describe('diffText', () => {
  it('marks words added and removed', () => {
    const parts = diffText('the quick fox', 'the slow fox');
    expect(parts.filter((p) => p.kind === 'removed').map((p) => p.value.trim())).toEqual(['quick']);
    expect(parts.filter((p) => p.kind === 'added').map((p) => p.value.trim())).toEqual(['slow']);
  });
});

describe('restoreCheck', () => {
  const author = makeUser('WRITER', { id: 'writer-1' });
  it('lets the author restore only while the story is editable', () => {
    expect(restoreCheck(makeArticle({ status: 'DRAFT' }), author).allowed).toBe(true);
    expect(restoreCheck(makeArticle({ status: 'CHANGES_REQUESTED' }), author).allowed).toBe(true);
    const locked = restoreCheck(makeArticle({ status: 'UNDER_REVIEW' }), author);
    expect(locked.allowed).toBe(false);
  });
  it('lets admins restore, but not editors or other writers', () => {
    expect(restoreCheck(makeArticle({ status: 'UNDER_REVIEW' }), makeUser('ADMIN')).allowed).toBe(
      true,
    );
    expect(restoreCheck(makeArticle({ status: 'DRAFT' }), makeUser('EDITOR')).allowed).toBe(false);
    expect(
      restoreCheck(makeArticle({ status: 'DRAFT' }), makeUser('WRITER', { id: 'other' })).allowed,
    ).toBe(false);
  });
});
