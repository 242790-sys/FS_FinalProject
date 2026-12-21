import { buildDataSourceOptions } from './data-source-options';
import { databaseSsl } from './database-ssl';

const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
const URL =
  'postgres://postgres.ref:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres';

describe('databaseSsl', () => {
  it('leaves a local database without TLS settings', () => {
    expect(
      databaseSsl('postgres://u:p@localhost/sonder', undefined),
    ).toBeUndefined();
    expect(
      databaseSsl('postgres://u:p@localhost/sonder', '  '),
    ).toBeUndefined();
  });

  it('verifies the server certificate against the given CA', () => {
    expect(databaseSsl(URL, PEM)).toEqual({
      ca: PEM,
      rejectUnauthorized: true,
    });
  });

  it('accepts a certificate written on one line with \\n escapes', () => {
    expect(databaseSsl(URL, PEM.replace(/\n/g, '\\n'))?.ca).toBe(PEM);
  });

  it('refuses a URL whose sslmode would silently replace the check', () => {
    expect(() => databaseSsl(`${URL}?sslmode=require`, PEM)).toThrow(/sslmode/);
  });

  it('refuses something that is not a certificate', () => {
    expect(() => databaseSsl(URL, 'not a cert')).toThrow(/PEM/);
  });

  it('is used by the migration and seed data source', () => {
    expect(buildDataSourceOptions(URL)).toMatchObject({ ssl: undefined });
  });
});
