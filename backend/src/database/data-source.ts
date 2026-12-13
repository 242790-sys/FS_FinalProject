import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './data-source-options';
import { loadEnv, requireEnv } from './load-env';

/**
 * DataSource used by the TypeORM CLI (migration:run / revert / generate).
 * Set DB_TARGET=test to point it at DATABASE_URL_TEST.
 */
loadEnv();
const url =
  process.env.DB_TARGET === 'test'
    ? requireEnv('DATABASE_URL_TEST')
    : requireEnv('DATABASE_URL');

export default new DataSource(buildDataSourceOptions(url));
