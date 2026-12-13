import { EntityManager, Repository } from 'typeorm';
import { Role } from '../../common/enums/role.enum';
import { Notification } from './entities/notification.entity';
import { NotificationsService } from './notifications.service';

/** A fake EntityManager that records the role query and the inserted rows. */
function fakeManager(roleUsers: string[]) {
  const inserted: Record<string, unknown>[][] = [];
  const query = jest.fn((sql: string, params: unknown[]) => {
    void sql;
    void params;
    return Promise.resolve(roleUsers.map((id) => ({ id })));
  });
  const qb = {
    insert: () => qb,
    into: () => qb,
    values: (rows: Record<string, unknown>[]) => {
      inserted.push(rows);
      return qb;
    },
    execute: jest.fn(() => Promise.resolve({})),
  };
  const manager = {
    query,
    createQueryBuilder: jest.fn(() => qb),
  } as unknown as EntityManager;
  return { manager, query, inserted, qb };
}

describe('NotificationsService.notify', () => {
  const service = new NotificationsService(
    {} as unknown as Repository<Notification>,
  );
  const base = {
    type: 'NEW_SUBMISSION' as const,
    title: 'New submission: X',
    link: '/editor/review/1',
    articleId: 'art',
  };

  it('resolves `role` to active users with that role, minus excluded and actor', async () => {
    const { manager, query, inserted } = fakeManager(['e1', 'e2', 'admin-e']);
    await service.notify(manager, {
      ...base,
      role: Role.EDITOR,
      excludeIds: ['e2'],
      actorId: 'admin-e',
    });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/role = \$1 AND is_active/);
    expect(params).toEqual([Role.EDITOR]);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toEqual([
      {
        recipientId: 'e1',
        type: 'NEW_SUBMISSION',
        title: 'New submission: X',
        link: '/editor/review/1',
        articleId: 'art',
      },
    ]);
  });

  it('writes through the passed manager (the caller transaction)', async () => {
    const { manager, inserted } = fakeManager([]);
    await service.notify(manager, {
      ...base,
      type: 'APPROVED',
      recipientIds: ['author'],
      actorId: 'editor',
    });
    expect(
      (manager.createQueryBuilder as jest.Mock).mock.calls.length,
    ).toBeGreaterThan(0);
    expect(inserted[0].map((r) => r.recipientId)).toEqual(['author']);
  });

  it('skips the insert when nobody is left (actor is the only recipient)', async () => {
    const { manager, query, inserted } = fakeManager([]);
    await service.notify(manager, {
      ...base,
      type: 'PUBLISHED',
      recipientIds: ['admin-author'],
      actorId: 'admin-author',
    });
    expect(query).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
  });

  it('propagates insert failures so the caller transaction rolls back', async () => {
    const { manager, qb } = fakeManager([]);
    qb.execute.mockRejectedValueOnce(new Error('insert failed'));
    await expect(
      service.notify(manager, { ...base, recipientIds: ['a'] }),
    ).rejects.toThrow('insert failed');
  });

  it('truncates long titles to 140 characters', async () => {
    const { manager, inserted } = fakeManager([]);
    await service.notify(manager, {
      ...base,
      recipientIds: ['a'],
      title: `New submission: ${'y'.repeat(200)}`,
    });
    expect((inserted[0][0].title as string).length).toBe(140);
  });
});
