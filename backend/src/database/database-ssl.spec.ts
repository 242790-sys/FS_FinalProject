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

  it('never connects to a hosted database unencrypted by accident', () => {
    expect(() => databaseSsl(URL, undefined)).toThrow(/unencrypted/);
    expect(() => databaseSsl(URL, '')).toThrow(/unencrypted/);
    // The URL may still choose TLS itself.
    expect(
      databaseSsl(`${URL}?sslmode=verify-full`, undefined),
    ).toBeUndefined();
    expect(
      databaseSsl('postgres://u:p@127.0.0.1:5432/sonder', undefined),
    ).toBeUndefined();
  });

  it('refuses something that is not a certificate', () => {
    expect(() => databaseSsl(URL, 'not a cert')).toThrow(/PEM/);
  });

  it('is used by the migration, seed and admin data source', () => {
    const local = 'postgres://u:p@localhost:5432/sonder';
    expect(buildDataSourceOptions(local)).toMatchObject({ ssl: undefined });
    expect(() => buildDataSourceOptions(URL)).toThrow(/unencrypted/);
  });
});
