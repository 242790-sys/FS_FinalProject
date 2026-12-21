import configuration from '../config/configuration';
import { envValidationSchema } from '../config/env.validation';
import { databasePoolOptions } from './database-pool';

describe('database pool size', () => {
  const base = {
    DATABASE_URL: 'postgres://u:p@localhost:5432/sonder',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
  };
  const saved = process.env.DATABASE_POOL_MAX;
  afterEach(() => {
    if (saved === undefined) delete process.env.DATABASE_POOL_MAX;
    else process.env.DATABASE_POOL_MAX = saved;
  });

  it('keeps the driver default when DATABASE_POOL_MAX is unset', () => {
    delete process.env.DATABASE_POOL_MAX;
    expect(configuration().database.poolMax).toBeUndefined();
    expect(databasePoolOptions(undefined)).toBeUndefined();
  });

  it('caps the pool when DATABASE_POOL_MAX is set', () => {
    process.env.DATABASE_POOL_MAX = '3';
    expect(configuration().database.poolMax).toBe(3);
    expect(databasePoolOptions(3)).toEqual({ max: 3 });
  });

  it('accepts only a whole number from 1 to 100', () => {
    const check = (v: string) =>
      envValidationSchema.validate(
        { ...base, DATABASE_POOL_MAX: v },
        { allowUnknown: true },
      ).error;
    expect(check('3')).toBeUndefined();
    for (const bad of ['0', '-1', '2.5', 'many', '101']) {
      expect(check(bad)).toBeDefined();
    }
  });
});
