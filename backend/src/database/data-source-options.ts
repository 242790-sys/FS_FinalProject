import { join } from 'path';
import { DataSourceOptions } from 'typeorm';

/** Shared options for the CLI DataSource, seeds and e2e setup. */
export function buildDataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [join(__dirname, '..', '**', '*.entity.{ts,js}')],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
    migrationsTableName: 'typeorm_migrations',
    synchronize: false,
    logging: ['error'],
  };
}
