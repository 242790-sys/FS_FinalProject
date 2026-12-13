'use strict';
const L = require('./lib');
const { C, text, rect, arrow, label } = L;

// Sequence diagram: one authenticated request through the stack, the 401 refresh branch and the error path.
module.exports = function () {
  const W = 2420;
  const lanes = [
    ['React page', 'e.g. ArticleEditorPage'],
    ['src/api/client.ts', 'axios + tokenStore'],
    ['Express middleware', 'requestContext, helmet, cookieParser, CORS'],
    ['Global guards', 'Throttler → JwtAuth → Roles'],
    ['ValidationPipe', 'DTO whitelist, transform'],
    ['Controller', 'thin, e.g. ArticlesController'],
    ['Service', 'business rules, transaction'],
    ['TypeORM', 'repositories, QueryRunner'],
    ['PostgreSQL 16', ''],
  ];
  const X0 = 150, DX = 262;
  const lx = (i) => X0 + i * DX;
  const TOP = 110;
  let b = '';
  const H = 1720;
  const BOT = H - 120;

  lanes.forEach(([n, s], i) => {
    const x = lx(i);
    b += `<line x1="${x}" y1="${TOP + 64}" x2="${x}" y2="${BOT}" stroke="${C.grey}" stroke-width="1.3" stroke-dasharray="6 5"/>`;
  });

  let body = '';
  const msg = (from, to, y, lab, o = {}) => {
    const x1 = lx(from), x2 = lx(to);
    const dir = x2 > x1 ? 1 : -1;
    body += arrow([[x1 + dir * 6, y], [x2 - dir * 6, y]], { color: o.color || C.green, dash: o.ret, end: o.ret ? 'open' : 'arrow', sw: 1.6 });
    const lines = Array.isArray(lab) ? lab : [lab];
    const mx = (x1 + x2) / 2;
    lines.forEach((ln, k) => {
      body += label(mx, y - 8 - (lines.length - 1 - k) * 16, ln, { size: 12.5, fill: o.color || C.ink });
    });
  };
  const self = (i, y, lab, h = 26) => {
    const x = lx(i);
    body += arrow([[x + 6, y], [x + 40, y], [x + 40, y + h], [x + 8, y + h]], { color: C.green, sw: 1.5 });
    const lines = Array.isArray(lab) ? lab : [lab];
    lines.forEach((ln, k) => (body += label(x + 48, y + 8 + k * 16, ln, { size: 12.5, anchor: 'start' })));
  };
  const act = (i, y1, y2) => (b += rect(lx(i) - 6, y1, 12, y2 - y1, { fill: C.sageL, stroke: C.green, sw: 1.2, rx: 1 }));
  const frame = (x1, y1, x2, y2, tag, cond, o = {}) => {
    b += rect(x1, y1, x2 - x1, y2 - y1, { fill: o.fill || 'none', stroke: o.stroke || C.green2, sw: 1.3, rx: 4 });
    const tw = L.textWidth(tag, 13, { weight: 700 }) + 22;
    b += `<path d="M${x1} ${y1} h${tw} v16 l-8 8 h-${tw - 8} Z" fill="${C.sageL}" stroke="${o.stroke || C.green2}" stroke-width="1.3"/>`;
    b += text(x1 + 8, y1 + 17, tag, { size: 13, weight: 700, fill: C.green });
    if (cond) b += text(x1 + tw + 10, y1 + 17, cond, { size: 12.5, italic: true, fill: C.grey });
  };

  // --- main happy path
  let y = TOP + 110;
  b += text(30, y - 12, 'A. Successful request', { size: 15, weight: 700, fill: C.green });
  act(0, y - 6, y + 640);
  msg(0, 1, y + 10, 'api.articles.update(id, dto)');
  y += 40;
  act(1, y - 10, y + 630);
  self(1, y, ['request interceptor: Authorization: Bearer <access token from memory>']);
  y += 60;
  msg(1, 2, y, ['PATCH /api/v1/articles/:id', 'JSON body + cookies (withCredentials)']);
  act(2, y - 4, y + 54);
  self(2, y + 12, ['X-Request-Id, security headers, CORS check']);
  y += 64;
  msg(2, 3, y, 'request');
  act(3, y - 4, y + 120);
  self(3, y + 12, ['ThrottlerGuard: rate limit per IP (stricter on /auth)'], 22);
  self(3, y + 46, ['JwtAuthGuard: verify access JWT, skip if @Public()'], 22);
  self(3, y + 80, ['RolesGuard: compare user.role with @Roles(...)'], 22);
  y += 134;
  msg(3, 4, y, 'allowed');
  act(4, y - 4, y + 40);
  self(4, y + 10, ['validate & transform DTO; unknown fields → 400'], 20);
  y += 54;
  msg(4, 5, y, 'typed DTO + @CurrentUser');
  act(5, y - 4, y + 250);
  y += 34;
  msg(5, 6, y, 'service.update(user, id, dto)');
  act(6, y - 4, y + 190);
  self(6, y + 12, ['ownership + status rules', '(writes only via WorkflowService for status)'], 34);
  y += 66;
  msg(6, 7, y, 'transaction: save, version, log');
  act(7, y - 4, y + 70);
  msg(7, 8, y + 20, 'SQL (parameterised)');
  act(8, y + 14, y + 54);
  msg(8, 7, y + 50, 'rows', { ret: true });
  y += 84;
  msg(7, 6, y, 'entity', { ret: true });
  y += 30;
  msg(6, 5, y, 'result', { ret: true });
  y += 30;
  msg(5, 1, y, ['200 OK JSON (ClassSerializerInterceptor hides password/refresh hashes)'], { ret: true });
  y += 30;
  msg(1, 0, y, 'typed data → re-render', { ret: true });

  // --- refresh branch
  y += 70;
  const fy1 = y;
  b += text(30, y - 12, 'B. Expired access token', { size: 15, weight: 700, fill: C.green });
  y += 40;
  msg(1, 3, y, 'request with expired Bearer token');
  y += 30;
  msg(3, 1, y, '401 Unauthorized', { ret: true, color: '#8A2D2D' });
  y += 20;
  self(1, y, ['refreshForRetry(): one shared in-flight promise', 'for all parallel 401s (single flight)'], 34);
  y += 66;
  msg(1, 5, y, ['POST /api/v1/auth/refresh  (skipAuthRefresh)', 'HttpOnly refresh cookie, Path=/api/v1/auth']);
  y += 14;
  self(5, y, ['AuthService.refresh: verify cookie, rotate token,', 'compare stored token hash, set new cookie'], 34);
  y += 60;
  msg(5, 1, y, 'new access token', { ret: true });
  y += 22;
  self(1, y, ['tokenStore.set(token); retry original once (_retried)'], 20);
  y += 46;
  msg(1, 3, y, 'retried request → continues as in A');
  y += 22;
  b += text(lx(1) + 14, y + 14, 'If refresh fails: onSessionExpired() clears the user and redirects to /login?next=…', { size: 12.5, fill: '#8A2D2D' });
  y += 28;
  frame(18, fy1 + 10, lx(6) + 270, y, 'alt', '[access token expired]');

  // --- error path
  y += 50;
  const ey1 = y;
  b += text(30, y - 12, 'C. Rule violated', { size: 15, weight: 700, fill: C.green });
  y += 40;
  self(6, y - 20, ['throws HttpException, e.g. ConflictException,', 'UnprocessableEntityException, ForbiddenException'], 34);
  y += 40;
  msg(6, 5, y, 'exception', { color: '#8A2D2D' });
  y += 30;
  self(5, y, ['AllExceptionsFilter (global) maps every error to one shape'], 20);
  y += 46;
  msg(5, 1, y, ['4xx/5xx { statusCode, error, message, details?, path, timestamp }', 'e.g. 409 INVALID_TRANSITION, 422 ARTICLE_INCOMPLETE'], { ret: true, color: '#8A2D2D' });
  y += 30;
  msg(1, 0, y, 'rejected promise', { ret: true, color: '#8A2D2D' });
  self(0, y + 10, ['getErrorMessage() / getFieldErrors() → toast or inline field errors'], 20);
  y += 50;
  frame(18, ey1 + 10, lx(8) + 100, y, 'alt', '[guard, validation or business rule fails]');
  const end = y + 40;

  // lifeline heads
  let heads = '';
  lanes.forEach(([n, s], i) => {
    const x = lx(i);
    heads += rect(x - 118, TOP, 236, 60, { fill: i === 8 ? C.green : C.sageL, stroke: C.green, sw: 1.5, rx: 6 });
    heads += text(x, TOP + (s ? 26 : 36), n, { size: 14, weight: 700, anchor: 'middle', fill: i === 8 ? '#fff' : C.green });
    if (s) heads += text(x, TOP + 46, s, { size: 11.5, anchor: 'middle', fill: C.grey });
  });

  const HH = end + 20;
  b = b.replace(new RegExp(`y2="${BOT}"`, 'g'), `y2="${end}"`);
  const svg = L.doc(W, HH, b + body + heads, {
    title: 'Sonder: request flow from React to PostgreSQL',
    subtitle: 'Sequence for an authenticated PATCH; global pipeline order in AppModule: guards (Throttler, JwtAuth, Roles) → ValidationPipe → controller → service → TypeORM; AllExceptionsFilter formats errors',
  });
  return { name: '08-api-flow', svg, W };
};
