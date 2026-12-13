import {
  clampTitle,
  NOTIFICATION_TITLE_MAX,
  resolveRecipients,
} from './notification-recipients';

describe('resolveRecipients', () => {
  it('returns explicit recipients', () => {
    expect(resolveRecipients({ recipientIds: ['a', 'b'] })).toEqual(['a', 'b']);
  });

  it('adds role users after explicit ones, without duplicates', () => {
    expect(
      resolveRecipients({ recipientIds: ['a', 'b'], roleUserIds: ['b', 'c'] }),
    ).toEqual(['a', 'b', 'c']);
  });

  it('removes excluded users and the actor', () => {
    expect(
      resolveRecipients({
        roleUserIds: ['e1', 'e2', 'e3'],
        excludeIds: ['e2'],
        actorId: 'e3',
      }),
    ).toEqual(['e1']);
  });

  it('never notifies the actor about their own action', () => {
    expect(
      resolveRecipients({ recipientIds: ['author'], actorId: 'author' }),
    ).toEqual([]);
  });

  it('ignores empty ids and handles no input', () => {
    expect(resolveRecipients({ recipientIds: [null, undefined, ''] })).toEqual(
      [],
    );
    expect(resolveRecipients({})).toEqual([]);
  });
});

describe('clampTitle', () => {
  it('keeps short titles and collapses whitespace', () => {
    expect(clampTitle('  New   comment on\nX ')).toBe('New comment on X');
  });

  it('cuts long titles to the column size with an ellipsis', () => {
    const out = clampTitle('x'.repeat(300));
    expect(out).toHaveLength(NOTIFICATION_TITLE_MAX);
    expect(out.endsWith('…')).toBe(true);
  });
});
