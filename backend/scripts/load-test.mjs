#!/usr/bin/env node
/**
 * NFR-01 load check: 50 connections for 20 s against the public feed, search and search
 * facets, printing
 * p95 latency per scenario. Needs a running API with seeded data:
 *
 *   npm run start:prod   (or start:dev)   then   npm run load-test
 *
 * Options (env): LOAD_BASE_URL (default http://localhost:3000/api/v1), LOAD_CONNECTIONS (50),
 * LOAD_DURATION (20 seconds), LOAD_QUERY (search text, default "machine learning").
 * The API rate limit applies per IP: start the API with a high THROTTLE_GLOBAL_LIMIT
 * (e.g. 1000000) for this run, otherwise most responses are 429s.
 */
import autocannon from 'autocannon';

const base = (
  process.env.LOAD_BASE_URL ?? 'http://localhost:3000/api/v1'
).replace(/\/$/, '');
const connections = Number(process.env.LOAD_CONNECTIONS ?? 50);
const duration = Number(process.env.LOAD_DURATION ?? 20);
const query = process.env.LOAD_QUERY ?? 'machine learning';
const P95_BUDGET_MS = 2000;

const scenarios = [
  { name: 'feed     GET /articles', path: '/articles' },
  {
    name: 'search   GET /articles?q=',
    path: `/articles?q=${encodeURIComponent(query)}`,
  },
  {
    name: 'facets   GET /search/facets?q=',
    path: `/search/facets?q=${encodeURIComponent(query)}`,
  },
];

/** autocannon reports p90/p97_5/p99; p95 is interpolated between p90 and p97.5. */
function p95(latency) {
  if (typeof latency.p95 === 'number') return latency.p95;
  const { p90, p97_5: p975 } = latency;
  return p90 + ((p975 - p90) * (95 - 90)) / (97.5 - 90);
}

async function run({ name, path }) {
  const url = `${base}${path}`;
  const probe = await fetch(url).catch((e) => ({
    ok: false,
    status: e.message,
  }));
  if (!probe.ok) {
    throw new Error(
      `${url} is not reachable (status ${probe.status}). Is the API running?`,
    );
  }
  const result = await autocannon({ url, connections, duration });
  const non2xx = result.non2xx ?? 0;
  const value = p95(result.latency);
  return {
    name,
    requests: result.requests.total,
    rps: Math.round(result.requests.average),
    p50: result.latency.p50,
    p95: Math.round(value),
    p99: result.latency.p99,
    errors: result.errors + result.timeouts,
    non2xx,
    pass: value < P95_BUDGET_MS && non2xx === 0 && result.errors === 0,
  };
}

const rows = [];
for (const s of scenarios) {
  console.log(
    `Running ${s.name} (${connections} connections, ${duration}s)...`,
  );
  rows.push(await run(s));
}
console.table(rows);
for (const r of rows) {
  console.log(
    `${r.name}: p95 = ${r.p95} ms ${r.pass ? 'PASS' : 'FAIL'} (budget < ${P95_BUDGET_MS} ms, non-2xx ${r.non2xx})`,
  );
}
process.exitCode = rows.every((r) => r.pass) ? 0 : 1;
