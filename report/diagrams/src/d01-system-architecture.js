'use strict';
const L = require('./lib');
const { C, box, group, arrow, label, text, cylinder, rect } = L;

module.exports = function () {
  const W = 1720;
  const H = 1150;
  let b = '';

  // ---------------- Client
  b += group(30, 120, 320, 890, 'Client (browser)');
  b += box(50, 150, 280, 300, {
    title: 'React SPA',
    sub: 'React 19 + TypeScript, built with Vite',
    body: [
      'React Router: public, writer, editor, admin routes; ProtectedRoute checks role',
      'Contexts: Auth, Theme, Notification, Toast',
      'TipTap editor, Recharts dashboards',
    ],
    variant: 'primary',
    size: 13.5,
  });
  b += box(50, 470, 280, 190, {
    title: 'src/api layer (axios)',
    body: [
      'baseURL /api/v1, withCredentials',
      'adds Authorization: Bearer <access JWT> (kept in memory)',
      'on 401: one shared (single-flight) POST /auth/refresh, then retry',
    ],
    variant: 'sage',
    size: 13.5,
  });
  b += box(50, 680, 280, 180, {
    title: 'NotificationProvider',
    body: [
      'polls GET /notifications/unread-count every 30 s while the tab is visible',
      'bell list: GET /notifications',
    ],
    variant: 'plain',
    size: 13.5,
  });
  b += arrow([[190, 450], [190, 470]], { color: C.green });

  // ---------------- API
  const AX = 540;
  const AW = 720;
  b += group(AX, 120, AW, 890, 'NestJS 11 API  (REST, global prefix /api/v1)');

  // pipeline
  b += text(AX + 20, 160, 'Request pipeline (every request)', { size: 14, weight: 700, fill: C.green });
  const rows = [
    ['helmet', 'CORS (credentials)', 'cookie-parser', 'ThrottlerGuard', 'JwtAuthGuard', 'RolesGuard'],
    ['ValidationPipe (DTO)', 'Controller', 'Service', 'TypeORM repository / transaction'],
  ];
  rows.forEach((steps, ri) => {
    let sx = AX + 20 + (ri ? 24 : 0);
    const sy = 172 + ri * 40;
    if (ri) b += arrow([[AX + 20, sy - 6], [AX + 20, sy + 15], [sx - 2, sy + 15]], { sw: 1.4, round: 4 });
    steps.forEach((s, i) => {
      const w = L.textWidth(s, 13) + 16;
      b += rect(sx, sy, w, 30, { fill: ri && i >= 1 ? C.sageL : C.white, stroke: C.sage, rx: 5 });
      b += text(sx + w / 2, sy + 20, s, { size: 13, anchor: 'middle' });
      if (i < steps.length - 1) b += arrow([[sx + w + 1, sy + 15], [sx + w + 13, sy + 15]], { sw: 1.4 });
      sx += w + 14;
    });
  });
  b += text(AX + 20, 266, 'Errors from any step → AllExceptionsFilter → { statusCode, error, message, details?, path, timestamp }', { size: 13, fill: C.grey });

  // module groups
  const mods = [
    { t: 'Identity & access', b: ['AuthModule: register, login, rotating refresh token, logout', 'UsersModule: profile, password, admin role / active status', 'ActivityLogsModule: append-only audit log'] },
    { t: 'Content', b: ['ArticlesModule: drafts CRUD, public feed, cover image', 'CategoriesModule, TagsModule', 'SearchModule: full-text (tsvector, GIN), facets, authors', 'UploadsModule'] },
    { t: 'Editorial workflow', b: ['WorkflowModule: state machine, the only writer of articles.status', 'ReviewsModule: review / publish queues, decisions', 'ArticleVersionsModule: snapshots, history, restore'] },
    { t: 'Engagement', b: ['CommentsModule: public comments, editorial feedback, moderation', 'LikesModule', 'NotificationsModule: in-app notifications'] },
    { t: 'Intelligence & insight', b: ['AiModule: AiClient, suggestions, related articles, re-indexer', 'AnalyticsModule: view tracking, writer / editor / admin dashboards (TTL cache)'] },
    { t: 'Platform', b: ['ConfigModule (Joi-validated env)', 'TypeORM (migrations only, no synchronize)', 'ThrottlerModule', 'HealthModule: GET /health'] },
  ];
  const mw = 222;
  const mh = 180;
  mods.forEach((m, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = AX + 20 + col * (mw + 17);
    const y = 285 + row * (mh + 18);
    b += box(x, y, mw, mh, { title: m.t, body: m.b, variant: i === 2 ? 'accent' : 'plain', size: 13, align: 'left', valign: 'top' });
  });

  // notification service strip
  b += box(AX + 20, 685, AW - 40, 116, {
    title: 'Notification service (in-app, no e-mail / websockets)',
    body: [
      'WorkflowService and CommentsService call NotificationsService.notify() inside the same DB transaction as the change → rows in notifications (NEW_SUBMISSION, REVIEW_STARTED, CHANGES_REQUESTED, APPROVED, REJECTED, PUBLISHED, NEW_COMMENT, COMMENT_REPLY). The SPA polls the unread count; mark read via PATCH.',
    ],
    variant: 'sage',
    size: 13,
    align: 'left',
  });

  b += box(AX + 20, 820, AW - 40, 170, {
    title: 'Responsibilities',
    body: [
      '• Authentication (JWT access token 15 min, httpOnly refresh cookie, bcrypt hashes) and role-based access (READER, WRITER, EDITOR, ADMIN)',
      '• Article lifecycle: draft → review → approve / request changes / reject → publish, with versions, reviews and activity logs (append-only)',
      '• Comments, likes, views, notifications, search and analytics dashboards',
      '• Calls the AI service for suggestions only: AI never approves or publishes, and has no database access',
    ],
    variant: 'plain',
    size: 13,
    align: 'left',
  });

  // ---------------- Right column
  const RX = 1420;
  const RW = 270;
  b += cylinder(RX, 130, RW, 220, 'PostgreSQL 16', ['13 tables, 5 enum types', 'citext, tsvector + GIN', 'CHECK / UNIQUE constraints', 'append-only triggers', '(versions, reviews)'], {});

  b += group(RX - 10, 400, RW + 20, 430, 'AI service (internal)');
  b += box(RX, 425, RW, 225, {
    title: 'Python FastAPI (uvicorn)',
    body: ['POST /classify', 'POST /related', 'POST /reindex', 'GET /health (no token)', 'X-Internal-Token on all but /health'],
    variant: 'primary',
    size: 13.5,
  });
  b += box(RX, 665, RW, 150, {
    title: 'models/',
    body: ['classifier.joblib (TF-IDF + calibrated LR)', 'tag_df.joblib (tag document freq.)', 'metadata.json (version, threshold)', 'in-memory TF-IDF similarity index'],
    variant: 'grey',
    size: 12.5,
    bodyMono: false,
  });

  b += box(RX, 860, RW, 150, {
    title: 'File storage',
    body: ['UPLOAD_DIR (uploads/, persistent volume)', 'Multer (memory) → magic-byte check → sharp re-encode to WebP, EXIF stripped', 'served by GET /api/v1/uploads/:file'],
    variant: 'plain',
    size: 13,
  });

  // ---------------- Arrows client <-> API
  b += arrow([[330, 560], [540, 560]], { color: C.green, start: 'arrow', sw: 2.2 });
  b += label(435, 505, ['HTTPS + JSON', 'REST /api/v1', 'Authorization: Bearer', '<access JWT>'], { size: 12.5 });
  b += label(435, 612, ['Set-Cookie: refresh', '(httpOnly, Path=', '/api/v1/auth)'], { size: 12.5 });
  b += arrow([[330, 770], [540, 770]], { color: C.green, dash: '6 5', end: 'arrow' });
  b += label(435, 795, ['polling, 30 s'], { size: 12.5 });

  // API -> DB
  b += arrow([[1260, 240], [1420, 240]], { color: C.green, sw: 2 });
  b += label(1340, 212, ['TypeORM', '(pg driver)'], { size: 12.5 });
  // API -> AI
  b += arrow([[1260, 540], [1420, 540]], { color: C.green, sw: 2 });
  b += label(1340, 500, ['HTTP + JSON', 'X-Internal-Token', 'timeout, no retry'], { size: 12.5 });
  b += label(1340, 580, ['fallback to tags /', 'category if down'], { size: 12, italic: true, fill: C.grey });
  // API -> uploads
  b += arrow([[1260, 935], [1420, 935]], { color: C.green, sw: 2, start: 'arrow' });
  b += label(1340, 910, ['read / write', 'files'], { size: 12.5 });

  // ---------------- CI/CD
  b += group(30, 1050, 1660, 80, 'CI/CD');
  b += text(50, 1098, 'GitHub Actions (.github/workflows/ci.yml) on push / PR to main and develop:  backend (lint, unit, e2e with postgres:16 service, build)  ·  frontend (lint, test, build, dist artifact)  ·  ai-service (pytest)', { size: 13.5 });

  const svg = L.doc(W, H, b, {
    title: 'Sonder: system architecture',
    subtitle: 'Three deployable parts (React SPA, NestJS API, FastAPI AI service) plus PostgreSQL and file storage',
  });
  return { name: '01-system-architecture', svg, W };
};
