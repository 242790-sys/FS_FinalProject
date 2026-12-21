/**
 * node-postgres pool options for TypeORM's `extra`. Unset keeps the driver's default
 * (10 connections), so local development is unchanged. On a serverless host every
 * instance opens its own pool, so DATABASE_POOL_MAX keeps the total under what the
 * Supabase pooler allows.
 */
export function databasePoolOptions(
  max: number | undefined,
): { max: number } | undefined {
  return max === undefined ? undefined : { max };
}
