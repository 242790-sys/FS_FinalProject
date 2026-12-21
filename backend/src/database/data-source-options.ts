import { join } from 'path';
import { DataSourceOptions } from 'typeorm';
import { databaseSsl } from './database-ssl';

/** Shared options for the CLI DataSource, seeds and e2e setup. */
export function buildDataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    ssl: databaseSsl(url),
    entities: [join(__dirname, '..', '**', '*.entity.{ts,js}')],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
    migrationsTableName: 'typeorm_migrations',
    synchronize: false,
    logging: ['error'],
  };
}
