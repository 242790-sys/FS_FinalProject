import { Role } from '../src/common/enums/role.enum';
import {
  API,
  createTestApp,
  expectErrorShape,
  insertUser,
  TestContext,
} from './utils/test-app';

describe('Rate limiting (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    // Use the production default for login (10/min) in this suite.
    ctx = await createTestApp({ THROTTLE_LOGIN_LIMIT: '10' });
    await insertUser(ctx.dataSource, {
      email: 'victim@sonder.test',
      role: Role.READER,
    });
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  it('returns 429 after 10 login attempts in a minute', async () => {
    for (let i = 0; i < 10; i++) {
      await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: 'victim@sonder.test', password: `guess${i}xyz` })
        .expect(401);
    }
    const res = await ctx
      .http()
      .post(`${API}/auth/login`)
      .send({ email: 'victim@sonder.test', password: 'guess10xyz' })
      .expect(429);
    expectErrorShape(res.body, 429, 'TOO_MANY_REQUESTS');
  });
});
