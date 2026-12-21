import type { TlsOptions } from 'tls';

/**
 * TLS for a hosted database (Supabase). Off unless DATABASE_CA_CERT holds the provider's
 * CA certificate (PEM), so a local PostgreSQL is unchanged. With it, the server
 * certificate is fully verified, not just encrypted.
 *
 * node-postgres lets `sslmode` in the URL override these options, so the URL must not
 * carry one when the certificate is set.
 */
export function databaseSsl(
  url: string,
  caCert: string | undefined = process.env.DATABASE_CA_CERT,
): TlsOptions | undefined {
  const ca = caCert?.trim();
  if (!ca) return undefined;
  if (/[?&]ssl(mode)?=/i.test(url)) {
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
