import { describe, expect, it } from 'vitest';
import {
  actionPhrase,
  changeSummary,
  entityHref,
  filtersFromParams,
  metaEntries,
  metaValueText,
  normalizeActivity,
  paramsFromFilters,
} from './activity';

const raw = {
  id: 47,
  actor: { id: 'u1', name: 'Wren Hayes', email: 'w@sonder.test', role: 'WRITER' },
  action: 'ARTICLE_SUBMITTED',
  entityType: 'ARTICLE',
  entityId: 'a1',
  metadata: { title: 'AI in Healthcare', from: 'DRAFT', to: 'IN_REVIEW' },
  createdAt: '2026-12-13T10:00:00Z',
};

describe('activity helpers', () => {
  it('normalises both the createdAt/metadata and at/meta shapes', () => {
    const a = normalizeActivity(raw);
    expect(a).toMatchObject({ id: '47', at: raw.createdAt, entityTitle: 'AI in Healthcare' });
    expect(a.actor?.role).toBe('WRITER');
    const b = normalizeActivity({
      id: 'x',
      actor: null,
      action: 'USER_LOGIN',
      entityType: 'USER',
      entityId: 'u2',
      entityTitle: 'Rae',
      ip: '10.0.0.1',
      meta: {},
      at: '2026-12-13T11:00:00Z',
    });
    expect(b).toMatchObject({ at: '2026-12-13T11:00:00Z', entityTitle: 'Rae', ip: '10.0.0.1' });
  });

  it('reads as a sentence and shows status changes in words', () => {
    expect(actionPhrase('ARTICLE_SUBMITTED')).toBe('submitted a story for review');
    expect(actionPhrase('SOMETHING_NEW')).toBe('something new');
    expect(changeSummary(raw.metadata)).toBe('Draft → In review');
    expect(changeSummary({ title: 'x' })).toBeNull();
  });

  it('formats metadata without raw JSON', () => {
    expect(metaValueText(['title', 'body'])).toBe('title, body');
    expect(metaValueText({ name: 'AI', slug: 'ai' })).toBe('AI (ai)');
    expect(metaValueText(true)).toBe('Yes');
    expect(metaValueText('EDITOR')).toBe('Editor');
    expect(metaEntries(raw.metadata).map((e) => e.label)).toEqual(['From', 'To', 'Title']);
  });

  it('links entities to somewhere useful', () => {
    expect(entityHref(normalizeActivity(raw))).toBe('/editor/review/a1');
    expect(entityHref(normalizeActivity({ ...raw, action: 'ARTICLE_DELETED' }))).toBeNull();
    expect(
      entityHref(
        normalizeActivity({ ...raw, entityType: 'COMMUNITY', metadata: { slug: 'night' } }),
      ),
    ).toBe('/communities/night');
    expect(
      entityHref(
        normalizeActivity({
          ...raw,
          action: 'USER_LOGIN',
          entityType: 'USER',
          entityId: 'u1',
          metadata: {},
        }),
      ),
    ).toBe('/admin/users?q=Wren%20Hayes');
    expect(entityHref(normalizeActivity({ ...raw, entityType: 'TAG' }))).toBe('/admin/taxonomy');
  });

  it('round-trips filters through the URL and ignores junk', () => {
    const f = filtersFromParams(
      new URLSearchParams(
        'action=article_approved,USER_LOGIN,bad-code&from=2026-12-01&to=nope&page=2',
      ),
    );
    expect(f.actions).toEqual(['ARTICLE_APPROVED', 'USER_LOGIN']);
    expect(f.from).toBe('2026-12-01');
    expect(f.to).toBe('');
    expect(f.page).toBe(2);
    expect(paramsFromFilters(f).toString()).toBe(
      'action=ARTICLE_APPROVED%2CUSER_LOGIN&from=2026-12-01&page=2',
    );
  });
});
