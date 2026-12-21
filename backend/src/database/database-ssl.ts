import type { TlsOptions } from 'tls';
import { isLocalDatabase } from './admin/admin-rules';

/**
 * TLS for a hosted database (Supabase). Off unless DATABASE_CA_CERT holds the provider's
 * CA certificate (PEM), so a local PostgreSQL is unchanged. With it, the server
 * certificate is fully verified, not just encrypted.
 *
 * node-postgres lets `sslmode` in the URL override these options, so the URL must not
 * carry one when the certificate is set.
 *
 * A database that is not on this computer is never reached unencrypted by accident:
 * without the certificate its URL must say how to use TLS itself (`sslmode`).
 */
export function databaseSsl(
  url: string,
  caCert: string | undefined = process.env.DATABASE_CA_CERT,
): TlsOptions | undefined {
  const ca = caCert?.trim();
  const urlSetsTls = /[?&]ssl(mode)?=/i.test(url);
  if (!ca) {
    if (urlSetsTls || isLocalDatabase(url)) return undefined;
    throw new Error(
      'Refusing an unencrypted connection to a database that is not on this computer. Set DATABASE_CA_CERT (or sslmode in DATABASE_URL).',
    );
  }
  if (urlSetsTls) {
    throw new Error(
      'DATABASE_URL must not contain sslmode when DATABASE_CA_CERT is set: the certificate check would be replaced.',
    );
  }
  // One-line env values may carry "\n" escapes instead of line breaks.
  const pem = ca.replace(/\\n/g, '\n');
  if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
    throw new Error('DATABASE_CA_CERT must be a PEM certificate.');
  }
  return { ca: pem, rejectUnauthorized: true };
}
