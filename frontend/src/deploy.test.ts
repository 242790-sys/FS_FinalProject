import { describe, expect, it } from 'vitest';

const files = import.meta.glob('../vercel.json', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;
const config = JSON.parse(files['../vercel.json']) as {
  buildCommand: string;
  outputDirectory: string;
  rewrites: { source: string; destination: string }[];
};

describe('Vercel configuration', () => {
  it('sends API calls to the hosted backend before any page fallback', () => {
    const [api, pages] = config.rewrites;
    expect(api.source).toBe('/api/:path*');
    expect(api.destination).toMatch(/^https:\/\/[^/]+\/api\/:path\*$/);
    // Same-origin API: the SameSite=strict refresh cookie keeps working.
    expect(pages).toEqual({ source: '/(.*)', destination: '/index.html' });
    expect(config.rewrites).toHaveLength(2);
  });

  it('builds the app with the wake-up check switched on', () => {
    expect(config.buildCommand).toContain('VITE_WAKE_CHECK=true');
    expect(config.outputDirectory).toBe('dist');
  });
});
