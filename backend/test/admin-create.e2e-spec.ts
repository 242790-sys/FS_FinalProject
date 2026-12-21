import { randomUUID } from 'crypto';
import { Role } from '../src/common/enums/role.enum';
import { createAdmin } from '../src/database/admin/create-admin';
import {
  createTestApp,
  insertUser,
  login,
  TestContext,
} from './utils/test-app';

describe('Creating the production administrator (e2e)', () => {
  let ctx: TestContext;
  // A fresh strong test value per run.
  const password = `Tq7 ${randomUUID()}`;
  const env = (email: string, pass = password) => ({
    ADMIN_NAME: 'Site Owner',
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD: pass,
  });
  const admins = async () =>
    (
      await ctx.dataSource.query<{ email: string }[]>(
        'SELECT email FROM users WHERE role = $1',
        [Role.ADMIN],
      )
    ).map((r) => r.email);

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it('refuses a weak password or a demo address and writes nothing', async () => {
    await expect(
      createAdmin(ctx.dataSource, env('owner@mysite.io', 'short1')),
    ).rejects.toThrow(/at least 14/);
    await expect(
      createAdmin(ctx.dataSource, env('admin@sonder.test')),
    ).rejects.toThrow(/demo/);
    expect(await admins()).toEqual([]);
  });

  it('never takes over an existing account', async () => {
    await insertUser(ctx.dataSource, {
      email: 'reader@mysite.io',
      role: Role.READER,
    });
    await expect(
      createAdmin(ctx.dataSource, env('reader@mysite.io')),
    ).rejects.toThrow(/already has an account/);
    expect(await admins()).toEqual([]);
  });

  it('creates one administrator who can sign in', async () => {
    await createAdmin(ctx.dataSource, env('owner@mysite.io'));
    expect(await admins()).toEqual(['owner@mysite.io']);
    const session = await login(ctx, 'owner@mysite.io', password);
    expect(session.accessToken).toBeTruthy();
  });

  it('refuses to create a second administrator', async () => {
    await expect(
      createAdmin(ctx.dataSource, env('second@mysite.io')),
    ).rejects.toThrow(/already exists/);
    expect(await admins()).toEqual(['owner@mysite.io']);
  });
});
