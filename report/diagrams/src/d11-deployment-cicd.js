'use strict';
const L = require('./lib');
const { C, text, arrow, box, label, group, rect } = L;

module.exports = function () {
  const W = 2300;
  let b = '';
  const F = (pts, lab, lx, ly, o = {}) => {
    b += arrow(pts, { color: o.color || C.green, sw: 1.7, dash: o.dash, start: o.start });
    if (lab) (Array.isArray(lab) ? lab : [lab]).forEach((t, i) => (b += label(lx, ly + i * 16, t, { size: 12.5, anchor: o.anchor || 'middle' })));
  };

  // ================= CI band
  b += group(30, 110, W - 60, 470, 'Continuous integration: .github/workflows/ci.yml (GitHub Actions)');

  // git branches
  const gx = 70, gy = 170;
  b += text(gx, gy, 'Git branches', { size: 15, weight: 700, fill: C.green });
  const br = (y, name, col) => {
    b += `<line x1="${gx + 110}" y1="${y}" x2="${gx + 470}" y2="${y}" stroke="${col}" stroke-width="3"/>`;
    b += text(gx, y + 5, name, { size: 13.5, weight: 700, mono: true, fill: col });
  };
  br(gy + 50, 'main', C.green);
  br(gy + 130, 'develop', C.green2);
  br(gy + 210, 'feature/*', C.grey);
  const dot = (x, y, c) => (b += `<circle cx="${x}" cy="${y}" r="8" fill="#fff" stroke="${c}" stroke-width="3"/>`);
  [220, 330].forEach((x) => dot(gx + x, gy + 210, C.grey));
  [200, 360].forEach((x) => dot(gx + x, gy + 130, C.green2));
  dot(gx + 440, gy + 50, C.green);
  F([[gx + 338, gy + 202], [gx + 352, gy + 138]], null);
  F([[gx + 368, gy + 122], [gx + 432, gy + 58]], null);
  b += label(gx + 270, gy + 172, 'PR → develop', { size: 12 });
  b += label(gx + 330, gy + 90, 'PR → main', { size: 12 });
  b += L.lines(gx, gy + 260, [
    'Conventional commits (feat(workflow): …).',
    'CI runs on push and pull_request to main and develop;',
    'concurrency group cancels superseded runs.',
  ], { size: 12.5, lh: 17, fill: C.grey });

  // trigger
  F([[gx + 490, 340], [620, 340]], 'push / PR', 555, 330);

  // jobs
  const jx = 630, jw = 520, jg = 30;
  const job = (i, title, steps, extra) => {
    const x = jx + i * (jw + jg);
    b += box(x, 160, jw, 46, { title, variant: 'primary', titleSize: 14.5 });
    let y = 220;
    steps.forEach((s, k) => {
      b += box(x + 20, y, jw - 40, 34, { title: s, variant: k === steps.length - 1 && extra ? 'grey' : 'sage', titleSize: 12.5, titleWeight: 400 });
      if (k < steps.length - 1) F([[x + jw / 2, y + 34], [x + jw / 2, y + 44]], null);
      y += 44;
    });
    return x;
  };
  // runs on ubuntu-latest
  job(0, 'backend  (ubuntu, Node 24)', ['service container postgres:16 (sonder_test)', 'CREATE EXTENSION citext', 'npm ci', 'npm run lint  (ESLint)', 'npm test  (Jest unit)', 'npm run test:e2e  (Supertest + real DB)', 'npm run build  (nest build)']);
  job(1, 'frontend  (ubuntu, Node 24)', ['npm ci', 'npm run lint', 'npm test  (Vitest + Testing Library)', 'npm run build  (tsc + Vite)', 'upload-artifact frontend-dist (7 days)'], true);
  job(2, 'ai-service  (ubuntu, Python 3.15)', ['pip install -r requirements.txt', 'python -m pytest -q', 'tests train on data/sample (no download)'], true);
  b += text(jx, 560, 'The three jobs run in parallel; any failure marks the commit or PR as failed.', { size: 12.5, fill: C.grey });

  // ================= deployment
  const DY = 640;
  b += group(30, DY, W - 60, 740, 'Production deployment plan (backend/README.md checklist, verified locally; the project is not deployed to a public host)');

  // browser
  b += box(70, DY + 290, 260, 110, { title: 'Browser', body: ['React SPA', 'HTTPS only'], variant: 'sage', size: 12.5, titleSize: 15 });

  // server boundary
  const SX = 420, SY = DY + 60, SWd = 1420, SH = 640;
  b += rect(SX, SY, SWd, SH, { fill: '#fff', stroke: C.green, sw: 1.6, rx: 8, dash: '8 5' });
  b += text(SX + 16, SY + 28, 'Application host (one Linux VM / server)', { size: 14.5, weight: 700, fill: C.green });

  // reverse proxy
  b += box(SX + 40, SY + 200, 340, 210, {
    title: 'Reverse proxy',
    body: ['terminates TLS (cookie is Secure)', 'serves frontend dist/ with', 'SPA fallback to index.html', '/api/ → API on PORT (3000)', 'same origin, so the refresh cookie', 'stays SameSite=Strict'],
    variant: 'primary', size: 12.5, titleSize: 14.5,
  });
  F([[330, DY + 345], [SX + 40, DY + 345]], 'HTTPS 443', 375, DY + 335);

  // node
  const NX = SX + 470, NW = 400;
  b += box(NX, SY + 60, NW, 220, {
    title: 'NestJS API: node dist/main',
    body: ['process manager (systemd, pm2, container)', 'NODE_ENV=production, TRUST_PROXY=1', 'secrets from env (JWT secrets, AI token)', 'npm ci → npm run build →', 'npm run migration:run (after a backup)', 'health: GET /api/v1/health'],
    variant: 'sage', size: 12.5, titleSize: 14.5,
  });
  F([[SX + 380, SY + 250], [SX + 425, SY + 250], [SX + 425, SY + 170], [NX, SY + 170]], '/api/*', SX + 425, SY + 210);

  // uploads
  b += L.cylinder(NX, SY + 340, NW, 120, 'UPLOAD_DIR volume', ['WebP covers and avatars (sharp)', 'served via GET /api/v1/uploads/:file']);
  F([[NX + NW / 2, SY + 280], [NX + NW / 2, SY + 340]], 'read / write', NX + NW / 2 + 12, SY + 315, { anchor: 'start', start: 'arrow' });

  // AI
  const AX = SX + 960, AW = 420;
  b += box(AX, SY + 60, AW, 200, {
    title: 'ai-service: uvicorn',
    body: ['app.main:app --host 127.0.0.1 --port 8000', '--workers 1 (related index is per process)', 'AI_ENV=production (no /docs)', 'X-Internal-Token shared with the API', 'not reachable from the internet'],
    variant: 'sage', size: 12.5, titleSize: 14.5,
  });
  F([[NX + NW, SY + 160], [AX, SY + 160]], ['HTTP, internal', 'token'], (NX + NW + AX) / 2, SY + 140, { start: 'none' });

  // postgres
  b += L.cylinder(AX, SY + 330, AW, 150, 'PostgreSQL 16', ['citext extension, 10 migrations', 'local or managed instance', 'dev: docker-compose.yml (postgres:16 + pgdata)']);
  F([[NX + NW, SY + 230], [NX + NW + 50, SY + 230], [NX + NW + 50, SY + 400], [AX, SY + 400]], 'TypeORM (pg)', NX + NW + 50, SY + 320);

  // backups
  b += box(AX, SY + 520, AW, 96, {
    title: 'Backups',
    body: ['scripts/backup-db.ps1: pg_dump -Fc → backups/ (keep N)', 'scripts/restore-db.ps1 to restore'],
    variant: 'grey', size: 12.5, titleSize: 14,
  });
  F([[AX + AW / 2, SY + 520], [AX + AW / 2, SY + 480]], null);

  // CI artifact hand-off
  b += box(SX + 40, SY + 470, 340, 130, {
    title: 'Release steps',
    body: ['1  CI green on main', '2  build frontend dist + backend dist', '3  back up DB, run migrations', '4  restart API; train/copy models/'],
    variant: 'plain', size: 12.5, titleSize: 14, align: 'left',
  });

  // right notes
  b += box(1880, DY + 60, 370, 250, {
    title: 'Security at the edge',
    body: ['Only 443 open; API and AI bind to 127.0.0.1', 'helmet: HSTS, CSP, no X-Powered-By; CORS_ORIGIN allow-list', 'refresh cookie: HttpOnly, Secure, SameSite=Strict, Path=/api/v1/auth', 'rate limits from ThrottlerGuard (TRUST_PROXY=1 so client IPs are real)', 'uploads checked by magic bytes and re-encoded'],
    variant: 'plain', size: 12.5, titleSize: 14.5, align: 'left', valign: 'top',
  });
  b += box(1880, DY + 340, 370, 150, {
    title: 'Not automated',
    body: ['There is no CD job: CI builds and tests, deployment is manual by the checklist.', 'models/ are trained offline (training/train.py) and copied with the service.'],
    variant: 'grey', size: 12.5, titleSize: 14.5, align: 'left', valign: 'top',
  });

  const H = DY + 740 + 30;
  const svg = L.doc(W, H, b, {
    title: 'Sonder: CI pipeline and deployment',
    subtitle: 'Three parallel GitHub Actions jobs on every push / PR; the documented single-host production layout behind a TLS reverse proxy',
  });
  return { name: '11-deployment-cicd', svg, W };
};
