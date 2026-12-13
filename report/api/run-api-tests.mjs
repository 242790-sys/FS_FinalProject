#!/usr/bin/env node
/**
 * Sonder API test run — real HTTP requests against a running backend.
 *
 *   node report/api/run-api-tests.mjs            (from the project root)
 *   API_BASE_URL=http://localhost:3000/api/v1 node report/api/run-api-tests.mjs
 *
 * Needs: the API running on a seeded dev database, the AI service running, Node 18+.
 * The seed password is read from backend/.env at runtime (dotenv from backend/node_modules)
 * and is never printed or written: request bodies show passwords as "••••", tokens and
 * cookies are written as "<redacted>".
 *
 * Writes report/api/api-test-results.md and report/api/api-test-results.json.
 *
 * Data the run leaves in the database (all harmless, nothing is published):
 *  - two "[API test] …" articles, both soft-deleted at the end (one after a full
 *    review round: changes requested → resubmitted → rejected);
 *  - their versions, review rows, AI suggestion, notifications and activity-log entries
 *    (append-only tables, kept by design);
 *  - one reader comment on a seeded published article, soft-deleted (state DELETED);
 *  - a like that is added and removed again (net zero).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHmac, randomBytes } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const BACKEND = join(ROOT, 'backend');
const BASE = (process.env.API_BASE_URL ?? 'http://localhost:3000/api/v1').replace(/\/$/, '');

// ---------------------------------------------------------------- secrets (never output)
const requireBackend = createRequire(join(BACKEND, 'package.json'));
const dotenv = requireBackend('dotenv');
const ENV = dotenv.parse(readFileSync(join(BACKEND, '.env')));
const SEED_PASSWORD = ENV.SEED_PASSWORD;
if (!SEED_PASSWORD) {
  console.error('SEED_PASSWORD is not set in backend/.env — cannot log in the seeded users.');
  process.exit(2);
}
const USERS = {
  admin: 'admin@sonder.test',
  editor: 'editor1@sonder.test',
  writer: 'writer1@sonder.test',
  reader: 'reader1@sonder.test',
};
const tokens = {}; // role -> access token (memory only)
const userIds = {}; // role -> user id (from the setup logins)
const secretValues = new Set([SEED_PASSWORD]);

// ---------------------------------------------------------------- redaction & trimming
const MASK = '••••';
const SECRET_KEYS = /^(accessToken|refreshToken|token|refresh_token)$/i;
const JWT_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;

function scrubString(s) {
  let out = s.replace(JWT_RE, '<redacted>');
  for (const v of secretValues) if (v && out.includes(v)) out = out.split(v).join('<redacted>');
  return out;
}

/** Redacts tokens/passwords; shortens long strings and arrays so the evidence stays readable. */
function redact(value, { forRequest = false, depth = 0 } = {}) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    const s = scrubString(value);
    return s.length > 140 ? `${s.slice(0, 137)}…` : s;
  }
  if (Array.isArray(value)) {
    const items = value.slice(0, 2).map((v) => redact(v, { forRequest, depth: depth + 1 }));
    if (value.length > 2) items.push(`… (+${value.length - 2} more)`);
    return items;
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/password/i.test(k)) out[k] = MASK;
      else if (SECRET_KEYS.test(k)) out[k] = '<redacted>';
      else out[k] = redact(v, { forRequest, depth: depth + 1 });
    }
    return out;
  }
  return value;
}

function trimLines(obj, max = 25) {
  if (obj === undefined || obj === '') return '(empty body)';
  const text = typeof obj === 'string' ? scrubString(obj) : JSON.stringify(obj, null, 2);
  const lines = text.split('\n');
  if (lines.length <= max) return text;
  return [...lines.slice(0, max - 1), `… (${lines.length - (max - 1)} more lines)`].join('\n');
}

// ---------------------------------------------------------------- HTTP
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let requestCount = 0;

async function http(method, path, { as, token, body, raw } = {}) {
  const headers = { Accept: 'application/json' };
  const bearer = token ?? (as ? tokens[as] : undefined);
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  let payload;
  if (raw !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = raw;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    requestCount++;
    const res = await fetch(BASE + path, { method, headers, body: payload });
    const text = await res.text();
    let json;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = text;
    }
    // Back off once if this run trips the global/login limiter (e.g. two runs in one minute).
    if (res.status === 429 && attempt === 0) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 61, 65);
      console.log(`  429 on ${method} ${path} — waiting ${wait}s and retrying once`);
      await sleep(wait * 1000);
      continue;
    }
    return {
      status: res.status,
      body: json,
      setCookie: res.headers.get('set-cookie') ? '<redacted>' : undefined,
    };
  }
}

async function login(role) {
  const res = await http('POST', '/auth/login', {
    body: { email: USERS[role], password: SEED_PASSWORD },
  });
  if (res.status !== 200 || !res.body?.accessToken) {
    throw new Error(`Setup login for ${role} failed with ${res.status} (${res.body?.error ?? ''})`);
  }
  tokens[role] = res.body.accessToken;
  userIds[role] = res.body.user?.id;
  secretValues.add(res.body.accessToken);
  return res;
}

// ---------------------------------------------------------------- test runner
const results = [];
const setupLog = [];
let seq = 0;

/**
 * @param {object} t
 *  purpose, method, path, as (role whose token is sent) | token | auth label,
 *  body (shown with passwords masked), raw (string body), expected (number | number[]),
 *  check(res) -> true | string (reason for failure), note
 */
async function test(t) {
  const id = `API-${String(++seq).padStart(2, '0')}`;
  const res = await http(t.method, t.path, { as: t.as, token: t.token, body: t.body, raw: t.raw });
  const expected = Array.isArray(t.expected) ? t.expected : [t.expected];
  let pass = expected.includes(res.status);
  let reason = pass ? '' : `expected ${expected.join(' or ')}, got ${res.status}`;
  if (pass && t.check) {
    let r;
    try {
      r = t.check(res);
    } catch (e) {
      r = `check threw: ${e.message}`;
    }
    if (r !== true) {
      pass = false;
      reason = typeof r === 'string' ? r : 'response check failed';
    }
  }
  const authLabel =
    t.authLabel ?? (t.as ? `Bearer <${t.as} token, redacted>` : t.token ? 'Bearer <redacted>' : 'none');
  const entry = {
    id,
    group: t.group,
    purpose: t.purpose,
    method: t.method,
    path: t.path,
    auth: authLabel,
    requestBody:
      t.body !== undefined ? redact(t.body, { forRequest: true }) : t.raw !== undefined ? scrubString(t.raw) : null,
    expectedStatus: expected.join(' or '),
    actualStatus: res.status,
    errorCode: res.body && typeof res.body === 'object' && !Array.isArray(res.body) ? (res.body.error ?? null) : null,
    responseBody: trimLines(redact(res.body)),
    setCookie: res.setCookie ?? null,
    result: pass ? 'PASS' : 'FAIL',
    failureReason: reason || null,
    note: t.note ?? null,
  };
  results.push(entry);
  console.log(`${id} ${entry.result.padEnd(4)} ${t.method.padEnd(6)} ${t.path}  → ${res.status}${reason ? `  (${reason})` : ''}`);
  return res;
}

// ---------------------------------------------------------------- fixtures
const RUN = new Date().toISOString().slice(0, 16).replace('T', ' ');
const P = (s) => `<p>${s}</p>`;
const LONG_BODY = [
  'This article was created by the automated API test run for the Sonder project report. It exists only to exercise the editorial workflow through the public REST interface, and the test script removes it again when the run is finished.',
  'Machine learning systems are now part of many software products. Teams collect data, train a model, check how well it performs on examples it has never seen and then deploy it behind an interface that other programs can call. Each step brings its own risks, from biased training data to models that silently drift as the world changes around them.',
  'Good engineering practice helps. Version the data and the model together, log every prediction with the model version that produced it, and keep a human in the loop for decisions that matter. Measure acceptance: when people can accept or ignore a suggestion, the rate at which they accept it is a simple and honest signal of whether the model is useful.',
  'Testing matters as much for an API as for a model. Every endpoint should reject bad input with a clear message, refuse callers without the right role, and keep the data consistent when two people act at the same time. Automated tests that call the real server are the cheapest way to show that these promises hold in practice and keep holding after each change to the code.',
]
  .map(P)
  .join('');
const SHORT_BODY = P('Too short to submit for review.');

function hasDetailField(res, field) {
  const d = res.body?.details;
  return Array.isArray(d) && d.some((x) => x.field === field) ? true : `details has no "${field}" entry`;
}
const isUuid = (s) => /^[0-9a-f-]{36}$/i.test(s ?? '');

/** HS256 JWT with exp in the past, signed with a random throwaway key (not the server secret). */
function forgedExpiredJwt() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ sub: randomUUID(), role: 'ADMIN', iat: now - 7200, exp: now - 3600 });
  const sig = createHmac('sha256', randomBytes(32)).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

// ---------------------------------------------------------------- the run
async function main() {
  console.log(`Sonder API tests against ${BASE}\n`);
  const startedAt = new Date().toISOString();

  // ---- setup: log in the other three seeded users (writer login is a recorded test)
  for (const role of ['admin', 'editor', 'reader']) {
    const r = await login(role);
    setupLog.push(`POST /auth/login as ${USERS[role]} → ${r.status}`);
  }
  const cats = await http('GET', '/categories');
  const category = cats.body.find((c) => c.slug === 'technology') ?? cats.body[0];
  const popular = await http('GET', '/tags/popular?limit=5');
  const tagNames = popular.body.slice(0, 2).map((t) => t.name);
  setupLog.push(`GET /categories → ${cats.status} (using "${category.name}")`);
  setupLog.push(`GET /tags/popular → ${popular.status} (using existing tags ${tagNames.join(', ')})`);

  // ================================================================ Health
  await test({
    group: 'Health',
    purpose: 'Health check reports API, database and AI service status (public)',
    method: 'GET',
    path: '/health',
    expected: 200,
    check: (r) => (r.body.status === 'ok' && r.body.db === 'up' ? true : 'status/db not ok'),
  });

  // ================================================================ Auth
  const loginRes = await test({
    group: 'Auth',
    purpose: 'Valid login (writer) returns an access token, the user and a refresh cookie',
    method: 'POST',
    path: '/auth/login',
    body: { email: USERS.writer, password: SEED_PASSWORD },
    expected: 200,
    check: (r) =>
      r.body.accessToken && r.body.user?.role === 'WRITER' && r.setCookie ? true : 'token/user/cookie missing',
  });
  tokens.writer = loginRes.body?.accessToken;
  if (tokens.writer) secretValues.add(tokens.writer);
  else throw new Error('Writer login failed; cannot continue.');

  await test({
    group: 'Auth',
    purpose: 'Invalid login (wrong password) is rejected without saying which part was wrong',
    method: 'POST',
    path: '/auth/login',
    body: { email: USERS.writer, password: 'WrongPassword123' },
    expected: 401,
    check: (r) => (r.body.error === 'INVALID_CREDENTIALS' ? true : `error=${r.body.error}`),
  });

  await test({
    group: 'Auth',
    purpose: 'Register without the required email field fails validation with field details',
    method: 'POST',
    path: '/auth/register',
    body: { name: 'API Test Person', password: 'ApiTest12345', role: 'READER' },
    expected: [400, 422],
    check: (r) => hasDetailField(r, 'email'),
    note:
      'Nothing is created (validation fails before the service runs). Status and field are right, but the message for a MISSING email is "Email is too long." — see Findings F-1.',
  });

  await test({
    group: 'Auth',
    purpose: 'Protected route without a token → 401',
    method: 'GET',
    path: '/auth/me',
    expected: 401,
  });

  const tampered = tokens.writer.slice(0, -4) + (tokens.writer.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  secretValues.add(tampered);
  await test({
    group: 'Auth',
    purpose: 'Tampered token (signature changed) → 401',
    method: 'GET',
    path: '/auth/me',
    token: tampered,
    authLabel: 'Bearer <tampered writer token, redacted>',
    expected: 401,
  });

  const forged = forgedExpiredJwt();
  secretValues.add(forged);
  await test({
    group: 'Auth',
    purpose: 'Expired, forged JWT (exp 1 h ago, role ADMIN, signed with a wrong key) → 401',
    method: 'GET',
    path: '/admin/users',
    token: forged,
    authLabel: 'Bearer <forged expired JWT, redacted>',
    expected: 401,
  });

  await test({
    group: 'Auth',
    purpose: 'Current user with a valid token',
    method: 'GET',
    path: '/auth/me',
    as: 'writer',
    expected: 200,
    check: (r) => (r.body.email === USERS.writer ? true : 'wrong user'),
  });

  // ================================================================ Authorisation
  await test({
    group: 'Authorisation',
    purpose: 'Writer calls an admin endpoint → 403',
    method: 'GET',
    path: '/admin/users',
    as: 'writer',
    expected: 403,
  });

  await test({
    group: 'Authorisation',
    purpose: 'Reader tries to create an article → 403',
    method: 'POST',
    path: '/articles',
    as: 'reader',
    body: { title: '[API test] reader should not be able to create this' },
    expected: 403,
  });

  await test({
    group: 'Authorisation',
    purpose: 'AI metrics are admin-only: writer → 403',
    method: 'GET',
    path: '/admin/ai/metrics',
    as: 'writer',
    expected: 403,
  });

  await test({
    group: 'Authorisation',
    purpose: 'AI metrics as admin → 200 with acceptance/agreement rates',
    method: 'GET',
    path: '/admin/ai/metrics',
    as: 'admin',
    expected: 200,
    check: (r) => ('categoryAcceptance' in r.body && 'agreement' in r.body ? true : 'metrics shape'),
  });

  // ================================================================ Invalid IDs
  await test({
    group: 'Invalid IDs',
    purpose: 'Malformed (non-UUID) article id',
    method: 'GET',
    path: '/articles/not-a-uuid',
    as: 'writer',
    expected: 404,
    check: (r) => (r.body.error === 'NOT_FOUND' ? true : `error=${r.body.error}`),
    note:
      'Design decision in the code (common/pipes/uuid-param.pipe.ts): a malformed :id is treated as "not found" (404 NOT_FOUND), not 400, so ids that cannot exist and ids that do not exist look the same.',
  });

  await test({
    group: 'Invalid IDs',
    purpose: 'Well-formed but unknown UUID → 404',
    method: 'GET',
    path: `/articles/${randomUUID()}`,
    as: 'writer',
    expected: 404,
  });

  // ================================================================ Article CRUD
  const created = await test({
    group: 'Articles (CRUD)',
    purpose: 'Writer creates a draft article',
    method: 'POST',
    path: '/articles',
    as: 'writer',
    body: {
      title: `[API test] CRUD article ${RUN}`,
      excerpt: 'Created by the API test run; deleted at the end.',
      bodyHtml: P('Draft body written by the API test script.'),
      tags: [tagNames[0]],
    },
    expected: 201,
    check: (r) => (r.body.status === 'DRAFT' && isUuid(r.body.id) ? true : 'not a DRAFT with id'),
  });
  const crudId = created.body?.id;

  await test({
    group: 'Articles (CRUD)',
    purpose: 'Author reads the draft by id',
    method: 'GET',
    path: `/articles/${crudId}`,
    as: 'writer',
    expected: 200,
    check: (r) => (r.body.id === crudId ? true : 'wrong article'),
  });

  await test({
    group: 'Articles (CRUD)',
    purpose: 'Another role cannot read someone else\'s draft (editor → 404, drafts are author/admin only)',
    method: 'GET',
    path: `/articles/${crudId}`,
    as: 'editor',
    expected: 404,
  });

  await test({
    group: 'Articles (CRUD)',
    purpose: 'Author updates the title and category',
    method: 'PATCH',
    path: `/articles/${crudId}`,
    as: 'writer',
    body: { title: `[API test] CRUD article (edited) ${RUN}`, categoryId: category.id },
    expected: 200,
    check: (r) => (r.body.title.includes('(edited)') && r.body.category?.id === category.id ? true : 'not updated'),
  });

  await test({
    group: 'Articles (CRUD)',
    purpose: 'Client cannot set the status directly (unknown field rejected by the whitelist)',
    method: 'PATCH',
    path: `/articles/${crudId}`,
    as: 'writer',
    body: { status: 'PUBLISHED' },
    expected: 400,
    check: (r) => (r.body.error === 'VALIDATION_ERROR' ? true : `error=${r.body.error}`),
  });

  await test({
    group: 'Articles (CRUD)',
    purpose: 'Author deletes the draft (soft delete)',
    method: 'DELETE',
    path: `/articles/${crudId}`,
    as: 'writer',
    expected: 204,
  });

  await test({
    group: 'Articles (CRUD)',
    purpose: 'Deleted article is gone → 404',
    method: 'GET',
    path: `/articles/${crudId}`,
    as: 'writer',
    expected: 404,
  });

  // ================================================================ Workflow
  const wf = await test({
    group: 'Workflow',
    purpose: 'Writer creates a draft for the workflow test (too short, no category yet)',
    method: 'POST',
    path: '/articles',
    as: 'writer',
    body: { title: `[API test] Workflow article ${RUN}`, bodyHtml: SHORT_BODY },
    expected: 201,
  });
  const wfId = wf.body?.id;

  await test({
    group: 'Workflow',
    purpose: 'Submit an incomplete draft → 422 with field-level details',
    method: 'POST',
    path: `/articles/${wfId}/submit`,
    as: 'writer',
    expected: 422,
    check: (r) => {
      if (r.body.error !== 'ARTICLE_INCOMPLETE') return `error=${r.body.error}`;
      const a = hasDetailField(r, 'bodyHtml');
      return a === true ? hasDetailField(r, 'categoryId') : a;
    },
  });

  await test({
    group: 'Workflow',
    purpose: 'Writer completes the draft (≥ 200 words, category, tags)',
    method: 'PATCH',
    path: `/articles/${wfId}`,
    as: 'writer',
    body: { bodyHtml: LONG_BODY, categoryId: category.id, tags: tagNames },
    expected: 200,
    check: (r) => (r.body.category?.id === category.id && r.body.tags?.length === tagNames.length ? true : 'not saved'),
    note: 'bodyHtml is about 230 words; it is shortened in this report.',
  });

  await test({
    group: 'AI',
    purpose: 'AI suggestion for the author\'s draft (category, alternatives, tags, related)',
    method: 'POST',
    path: `/articles/${wfId}/ai/suggest`,
    as: 'writer',
    expected: 200,
    check: (r) =>
      r.body.category?.label && Array.isArray(r.body.tags) && r.body.modelVersion ? true : 'suggestion shape',
  });

  await test({
    group: 'Workflow',
    purpose: 'Writer submits the complete draft → UNDER_REVIEW',
    method: 'POST',
    path: `/articles/${wfId}/submit`,
    as: 'writer',
    expected: 200,
    check: (r) => (r.body.status === 'UNDER_REVIEW' ? true : `status=${r.body.status}`),
  });

  await test({
    group: 'Workflow',
    purpose: 'Article is locked while under review: author edit → 409',
    method: 'PATCH',
    path: `/articles/${wfId}`,
    as: 'writer',
    body: { title: `[API test] Workflow article ${RUN} (edit while locked)` },
    expected: 409,
    check: (r) => (r.body.error === 'ARTICLE_LOCKED' ? true : `error=${r.body.error}`),
  });

  await test({
    group: 'Workflow',
    purpose: 'Editor review queue contains the submitted article',
    method: 'GET',
    path: '/reviews/queue?limit=50',
    as: 'editor',
    expected: 200,
    check: (r) => (r.body.data?.some((a) => a.id === wfId) ? true : 'article not in queue'),
  });

  await test({
    group: 'Workflow',
    purpose: 'Editor opens the article for review (no status change)',
    method: 'POST',
    path: `/articles/${wfId}/review/start`,
    as: 'editor',
    expected: 200,
  });

  await test({
    group: 'Workflow',
    purpose: 'Writer cannot review (role guard) → 403',
    method: 'POST',
    path: `/articles/${wfId}/review`,
    as: 'writer',
    body: { decision: 'APPROVED' },
    expected: 403,
  });

  await test({
    group: 'Workflow',
    purpose: 'Request changes without feedback → 400 FEEDBACK_REQUIRED',
    method: 'POST',
    path: `/articles/${wfId}/review`,
    as: 'editor',
    body: { decision: 'CHANGES_REQUESTED' },
    expected: 400,
    check: (r) => (r.body.error === 'FEEDBACK_REQUIRED' ? true : `error=${r.body.error}`),
  });

  await test({
    group: 'Workflow',
    purpose: 'Publish is only allowed from APPROVED: publishing an UNDER_REVIEW article → 409',
    method: 'POST',
    path: `/articles/${wfId}/publish`,
    as: 'editor',
    expected: 409,
    check: (r) => (r.body.error === 'INVALID_TRANSITION' ? true : `error=${r.body.error}`),
    note: 'Nothing is published by this test run (publishing cannot be undone).',
  });

  await test({
    group: 'Workflow',
    purpose: 'Invalid decision value → 400 validation error',
    method: 'POST',
    path: `/articles/${wfId}/review`,
    as: 'editor',
    body: { decision: 'MAYBE', feedback: 'n/a' },
    expected: 400,
    check: (r) => hasDetailField(r, 'decision'),
  });

  await test({
    group: 'Workflow',
    purpose: 'Editor requests changes with feedback → CHANGES_REQUESTED',
    method: 'POST',
    path: `/articles/${wfId}/review`,
    as: 'editor',
    body: { decision: 'CHANGES_REQUESTED', feedback: '[API test] Please add a source for the second paragraph.' },
    expected: 200,
    check: (r) => (r.body.status === 'CHANGES_REQUESTED' ? true : `status=${r.body.status}`),
  });

  await test({
    group: 'Reviews',
    purpose: 'Author reads the review history (timeline)',
    method: 'GET',
    path: `/articles/${wfId}/reviews`,
    as: 'writer',
    expected: 200,
    check: (r) => (r.body[0]?.decision === 'CHANGES_REQUESTED' ? true : 'latest review missing'),
  });

  await test({
    group: 'Workflow',
    purpose: 'Author edits after feedback → article moves back to DRAFT',
    method: 'PATCH',
    path: `/articles/${wfId}`,
    as: 'writer',
    body: { excerpt: 'Revised after editor feedback (API test).' },
    expected: 200,
    check: (r) => (r.body.status === 'DRAFT' ? true : `status=${r.body.status}`),
  });

  await test({
    group: 'Workflow',
    purpose: 'Author resubmits → UNDER_REVIEW',
    method: 'POST',
    path: `/articles/${wfId}/submit`,
    as: 'writer',
    expected: 200,
    check: (r) => (r.body.status === 'UNDER_REVIEW' ? true : `status=${r.body.status}`),
  });

  await test({
    group: 'Workflow',
    purpose: 'Editor rejects the resubmission with feedback → REJECTED (final, not published)',
    method: 'POST',
    path: `/articles/${wfId}/review`,
    as: 'editor',
    body: { decision: 'REJECTED', feedback: '[API test] Rejected on purpose by the automated test run.' },
    expected: 200,
    check: (r) => (r.body.status === 'REJECTED' ? true : `status=${r.body.status}`),
  });

  await test({
    group: 'Workflow',
    purpose: 'A second decision on a finished review → 409 INVALID_TRANSITION',
    method: 'POST',
    path: `/articles/${wfId}/review`,
    as: 'editor',
    body: { decision: 'APPROVED' },
    expected: 409,
    check: (r) => (r.body.error === 'INVALID_TRANSITION' ? true : `error=${r.body.error}`),
  });

  // ================================================================ Versions
  const versions = await test({
    group: 'Versions',
    purpose: 'Author lists the article versions (SAVE / SUBMIT snapshots)',
    method: 'GET',
    path: `/articles/${wfId}/versions`,
    as: 'writer',
    expected: 200,
    check: (r) => (r.body.some((v) => v.reason === 'SUBMIT') ? true : 'no SUBMIT snapshot'),
  });
  const firstVersion = Array.isArray(versions.body) ? versions.body[versions.body.length - 1]?.versionNumber : 1;

  await test({
    group: 'Versions',
    purpose: 'Author opens one full version snapshot',
    method: 'GET',
    path: `/articles/${wfId}/versions/${firstVersion}`,
    as: 'writer',
    expected: 200,
  });

  await test({
    group: 'Versions',
    purpose: 'Restore is not allowed on a REJECTED article → 409 ARTICLE_LOCKED',
    method: 'POST',
    path: `/articles/${wfId}/versions/${firstVersion}/restore`,
    as: 'writer',
    expected: 409,
    check: (r) => (r.body.error === 'ARTICLE_LOCKED' ? true : `error=${r.body.error}`),
  });

  // ================================================================ Notifications
  await test({
    group: 'Notifications',
    purpose: 'Writer\'s unread notification count (review decisions were notified)',
    method: 'GET',
    path: '/notifications/unread-count',
    as: 'writer',
    expected: 200,
    check: (r) => (typeof r.body.count === 'number' ? true : 'no count'),
  });

  await test({
    group: 'Notifications',
    purpose: 'Writer lists unread notifications',
    method: 'GET',
    path: '/notifications?unread=true&limit=3',
    as: 'writer',
    expected: 200,
  });

  // ================================================================ Comments & likes
  const feed = await http('GET', '/articles?limit=10&sort=newest');
  let target = null;
  for (const a of feed.body.data) {
    const d = await http('GET', `/articles/slug/${a.slug}`, { as: 'reader' });
    if (d.status === 200 && d.body.likedByMe === false) {
      target = a;
      break;
    }
  }
  target ??= feed.body.data[0];
  setupLog.push(`GET /articles + /articles/slug/:slug → picked a published article the reader has not liked`);

  const comment = await test({
    group: 'Comments',
    purpose: 'Reader comments on a published article → 201',
    method: 'POST',
    path: `/articles/${target.id}/comments`,
    as: 'reader',
    body: { body: '[API test] Comment from the automated test run (deleted right after).' },
    expected: 201,
    check: (r) => (r.body.state === 'VISIBLE' ? true : `state=${r.body.state}`),
  });

  await test({
    group: 'Comments',
    purpose: 'Empty comment body → 400 with field details',
    method: 'POST',
    path: `/articles/${target.id}/comments`,
    as: 'reader',
    body: { body: '   ' },
    expected: 400,
    check: (r) => hasDetailField(r, 'body'),
  });

  await test({
    group: 'Comments',
    purpose: 'Comment on an article that is not published → rejected',
    method: 'POST',
    path: `/articles/${wfId}/comments`,
    as: 'reader',
    body: { body: '[API test] should be refused' },
    expected: [404, 409],
    note: 'README: unpublished → 409 COMMENTS_CLOSED. The actual code is recorded in the result.',
  });

  await test({
    group: 'Comments',
    purpose: 'Public comment list of the article (no login)',
    method: 'GET',
    path: `/articles/${target.id}/comments?limit=2`,
    expected: 200,
  });

  await test({
    group: 'Moderation',
    purpose: 'Reader cannot open the moderation list → 403',
    method: 'GET',
    path: '/moderation/comments',
    as: 'reader',
    expected: 403,
  });

  await test({
    group: 'Comments',
    purpose: 'Reader deletes their own comment (soft delete) → 204',
    method: 'DELETE',
    path: `/comments/${comment.body?.id}`,
    as: 'reader',
    expected: 204,
  });

  await test({
    group: 'Likes',
    purpose: 'Reader likes the article (idempotent) → 204',
    method: 'POST',
    path: `/articles/${target.id}/like`,
    as: 'reader',
    expected: 204,
  });

  await test({
    group: 'Likes',
    purpose: 'Reader removes the like again → 204 (net zero change)',
    method: 'DELETE',
    path: `/articles/${target.id}/like`,
    as: 'reader',
    expected: 204,
  });

  // ================================================================ Search
  await test({
    group: 'Search',
    purpose: 'Full-text search with filters (q + category + sort + pagination)',
    method: 'GET',
    path: `/articles?q=${encodeURIComponent('small business')}&category=business&sort=relevance&page=1&limit=3`,
    expected: 200,
    check: (r) => (r.body.meta && Array.isArray(r.body.data) ? true : 'no data/meta'),
  });

  await test({
    group: 'Search',
    purpose: 'Search facets for the same filters (categories, tags, authors with counts)',
    method: 'GET',
    path: '/search/facets?q=technology',
    expected: 200,
    check: (r) => (Array.isArray(r.body.categories) ? true : 'no facets'),
  });

  await test({
    group: 'Search',
    purpose: 'Date range with from after to → 400 INVALID_DATE_RANGE',
    method: 'GET',
    path: '/articles?from=2026-12-10&to=2026-12-01',
    expected: 400,
    check: (r) => (r.body.error === 'INVALID_DATE_RANGE' ? true : `error=${r.body.error}`),
  });

  await test({
    group: 'Search',
    purpose: 'Unknown sort value → 400 (allow-listed)',
    method: 'GET',
    path: '/articles?sort=drop_table',
    expected: 400,
  });

  // ================================================================ Analytics
  await test({
    group: 'Analytics',
    purpose: 'Unsupported range (5d) → 400',
    method: 'GET',
    path: '/analytics/writer?range=5d',
    as: 'writer',
    expected: 400,
    check: (r) => hasDetailField(r, 'range'),
  });

  await test({
    group: 'Analytics',
    purpose: 'Writer dashboard for the last 7 days',
    method: 'GET',
    path: '/analytics/writer?range=7d',
    as: 'writer',
    expected: 200,
    check: (r) => (r.body.range === '7d' && r.body.totals ? true : 'shape'),
  });

  await test({
    group: 'Analytics',
    purpose: 'Reader cannot open the editor dashboard → 403',
    method: 'GET',
    path: '/analytics/editor',
    as: 'reader',
    expected: 403,
  });

  await test({
    group: 'Analytics',
    purpose: 'Admin dashboard (users by role, articles by status, …)',
    method: 'GET',
    path: '/analytics/admin?range=30d',
    as: 'admin',
    expected: 200,
  });

  // ================================================================ Admin
  await test({
    group: 'Admin',
    purpose: 'Admin lists users filtered by role',
    method: 'GET',
    path: '/admin/users?role=WRITER&limit=3',
    as: 'admin',
    expected: 200,
    check: (r) => (r.body.data?.every((u) => u.role === 'WRITER') ? true : 'role filter not applied'),
  });

  await test({
    group: 'Admin',
    purpose: 'Admin cannot change their own role → 403',
    method: 'PATCH',
    path: `/admin/users/${loginResUserId('admin')}/role`,
    as: 'admin',
    body: { role: 'READER' },
    expected: 403,
    check: (r) => (r.body.error === 'CANNOT_CHANGE_OWN_ROLE' ? true : `error=${r.body.error}`),
  });

  await test({
    group: 'Admin',
    purpose: 'Activity log for the workflow test article (newest first)',
    method: 'GET',
    path: `/admin/activity-logs?entityId=${wfId}&limit=5`,
    as: 'admin',
    expected: 200,
    check: (r) => (r.body.data?.some((l) => l.action === 'ARTICLE_REJECTED') ? true : 'ARTICLE_REJECTED not logged'),
  });

  // ================================================================ Clean-up
  await test({
    group: 'Clean-up',
    purpose: 'Author cannot delete a REJECTED article (drafts only)',
    method: 'DELETE',
    path: `/articles/${wfId}`,
    as: 'writer',
    expected: [403, 409],
    note: 'README: writers may delete their own DRAFT; admins any article.',
  });

  await test({
    group: 'Clean-up',
    purpose: 'Admin soft-deletes the rejected workflow test article → 204',
    method: 'DELETE',
    path: `/articles/${wfId}`,
    as: 'admin',
    expected: 204,
  });

  // ---- logout (also drops the refresh sessions this run created) — not recorded as tests
  for (const role of ['writer', 'editor', 'reader', 'admin']) {
    const r = await http('POST', '/auth/logout', { as: role });
    setupLog.push(`POST /auth/logout as ${role} → ${r.status}`);
  }

  return { startedAt, finishedAt: new Date().toISOString() };
}

function loginResUserId(role) {
  return userIds[role];
}

// ---------------------------------------------------------------- findings (manual review of the evidence)
const FINDINGS = [
  'F-1 (bug, low — wrong user-facing message): a missing required field can be reported with the message of a length rule. ' +
    'POST /auth/register without `email` returns 400 with "Email is too long." (API-04); without `name` it returns "Name can be at most 80 characters." ' +
    'Cause: the global ValidationPipe uses `stopAtFirstError: true` and class-validator evaluates property decorators bottom-up, so `@MaxLength` ' +
    '(declared last) fails first on `undefined`. Status code and field are correct. Fix: declare `@MaxLength` above the presence/format checks or add `@IsDefined` last.',
  'F-2 (documentation): a malformed (non-UUID) id returns 404 NOT_FOUND, not 400 (API-13). This is deliberate in common/pipes/uuid-param.pipe.ts; docs/04-api.md does not state it.',
  'F-3 (documentation): docs/04-api.md lists `POST /articles/:id/views` and `POST /users/me/avatar`; the code has `POST /articles/:id/view` and no avatar upload route.',
  'F-4 (documentation): backend/README.md and analytics-query.dto.ts say an invalid analytics range returns `VALIDATION_FAILED`; the API returns `VALIDATION_ERROR` (API-57), the same code as every other validation error.',
];

// ---------------------------------------------------------------- output
function mdEscape(s) {
  return String(s).replace(/\|/g, '\\|');
}

function writeReports(meta) {
  const passed = results.filter((r) => r.result === 'PASS').length;
  const failed = results.length - passed;
  const json = {
    title: 'Sonder REST API — automated test results',
    baseUrl: BASE,
    ...meta,
    httpRequests: requestCount,
    summary: { total: results.length, passed, failed },
    findings: FINDINGS,
    setup: setupLog,
    cases: results,
  };
  let text = JSON.stringify(json, null, 2);
  text = scrubString(text);
  writeFileSync(join(HERE, 'api-test-results.json'), text + '\n');

  const lines = [];
  lines.push('# Sonder REST API — test results', '');
  lines.push(`Generated by \`report/api/run-api-tests.mjs\` against \`${BASE}\` (seeded development database).`, '');
  lines.push(`- Started: ${meta.startedAt}`, `- Finished: ${meta.finishedAt}`);
  lines.push(`- Test cases: **${results.length}** — **${passed} PASS**, **${failed} FAIL**`);
  lines.push(`- HTTP requests sent (incl. setup): ${requestCount}`);
  lines.push(
    '- Passwords in request bodies are shown as `••••`; access tokens, refresh cookies and `Authorization` headers as `<redacted>`.',
    '- Response bodies are trimmed: at most 25 lines, arrays cut to 2 items, long strings shortened.',
    '',
  );
  lines.push('## Summary', '');
  lines.push('| ID | Area | Purpose | Request | Expected | Actual | Result |');
  lines.push('|----|------|---------|---------|----------|--------|--------|');
  for (const r of results) {
    lines.push(
      `| ${r.id} | ${r.group} | ${mdEscape(r.purpose)} | \`${r.method} ${mdEscape(r.path)}\` | ${r.expectedStatus} | ${r.actualStatus}${r.errorCode ? ` ${r.errorCode}` : ''} | ${r.result === 'PASS' ? 'PASS' : '**FAIL**'} |`,
    );
  }
  lines.push('', '## Findings', '');
  for (const f of FINDINGS) lines.push(`- ${f}`);
  lines.push('', '## Setup (not counted as test cases)', '');
  for (const s of setupLog) lines.push(`- ${s}`);
  lines.push('', '## Test cases', '');
  for (const r of results) {
    lines.push(`### ${r.id} — ${r.purpose}`, '');
    lines.push(`- **Request:** \`${r.method} ${r.path}\``);
    lines.push(`- **Auth:** ${r.auth}`);
    lines.push(`- **Expected status:** ${r.expectedStatus}`);
    lines.push(`- **Actual status:** ${r.actualStatus}${r.errorCode ? ` (\`${r.errorCode}\`)` : ''}`);
    lines.push(`- **Result:** ${r.result === 'PASS' ? 'PASS' : `**FAIL** — ${r.failureReason}`}`);
    if (r.note) lines.push(`- **Note:** ${r.note}`);
    if (r.setCookie) lines.push(`- **Set-Cookie:** ${r.setCookie}`);
    lines.push('', 'Request body:', '');
    lines.push('```json', r.requestBody === null ? '(none)' : JSON.stringify(r.requestBody, null, 2), '```', '');
    lines.push('Response body:', '');
    lines.push('```json', r.responseBody, '```', '');
  }
  writeFileSync(join(HERE, 'api-test-results.md'), scrubString(lines.join('\n')) + '\n');
  return { passed, failed };
}

main()
  .then((meta) => {
    const { passed, failed } = writeReports(meta);
    console.log(`\n${results.length} cases: ${passed} PASS, ${failed} FAIL`);
    console.log('Wrote report/api/api-test-results.md and report/api/api-test-results.json');
    process.exit(failed ? 1 : 0);
  })
  .catch((err) => {
    console.error(`Run aborted: ${scrubString(String(err?.message ?? err))}`);
    try {
      writeReports({ startedAt: null, finishedAt: new Date().toISOString(), aborted: scrubString(String(err?.message)) });
    } catch {}
    process.exit(2);
  });
