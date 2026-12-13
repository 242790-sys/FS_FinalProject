'use strict';
const L = require('./lib');
const { C, arrow, label, text, actor, usecase, rect } = L;

module.exports = function () {
  const W = 1900;
  const H = 1720;
  let b = '';
  const UW = 228;
  const UH = 58;
  const X = { L: 480, M: 790, A: 1090, R: 1395 };

  const uc = {};
  const def = (id, col, y, t, o = {}) => (uc[id] = { cx: X[col], cy: y, t, o });
  // Visitor
  def('reg', 'L', 180, 'Register (READER or WRITER)');
  def('login', 'L', 250, 'Log in / log out');
  def('browse', 'L', 320, 'Browse feed, categories, tags, authors');
  def('search', 'L', 390, 'Search articles (filters, facets)');
  def('read', 'L', 460, 'Read published article');
  // Reader
  def('like', 'L', 570, 'Like / unlike article');
  def('comment', 'L', 640, 'Comment and reply');
  def('notif', 'L', 710, 'View notifications, mark read');
  def('profile', 'L', 780, 'Edit profile and password');
  // Writer
  def('draft', 'L', 890, 'Create / edit draft');
  def('aisug', 'L', 970, 'Request AI suggestion');
  def('submit', 'L', 1050, 'Submit for review');
  // middle
  def('related', 'M', 390, 'View related articles');
  def('view', 'M', 470, 'Record article view');
  def('cover', 'M', 830, 'Upload cover image');
  def('accept', 'M', 900, 'Accept / dismiss suggestion');
  def('versions', 'M', 1160, 'View version history / restore');
  def('feedback', 'M', 1230, 'Editorial feedback thread');
  def('analytics', 'M', 1300, 'View analytics dashboard (own scope)');
  // AI column
  def('reindex', 'A', 290, 'Re-index published article', { fill: C.sageXL });
  def('similar', 'A', 390, 'Find similar articles', { fill: C.sageXL });
  def('classify', 'A', 970, 'Classify article (category + tags)', { fill: C.sageXL });
  // Editor
  def('review', 'R', 180, 'Review submission (start review)');
  def('decide', 'R', 265, 'Approve / request changes / reject');
  def('publish', 'R', 345, 'Publish approved article');
  def('moderate', 'R', 425, 'Moderate public comments (hide / remove)');
  // Admin
  def('users', 'R', 620, 'Manage users, roles, active status');
  def('taxo', 'R', 690, 'Manage categories and tags');
  def('logs', 'R', 760, 'View activity logs');
  def('aimetrics', 'R', 830, 'View AI metrics');

  // boundary
  b += rect(310, 120, 1290, 1230, { fill: '#FFFFFF', stroke: C.green, sw: 2, rx: 12 });
  b += text(330, 148, 'Sonder platform', { size: 17, weight: 700, fill: C.green });

  // section hints (light)
  const hint = (y, s) => (b += text(330, y, s, { size: 12, fill: C.grey, italic: true }));
  hint(205 - 50, '');

  // edge of ellipse toward a point
  const edge = (id, px, py) => {
    const u = uc[id];
    const dx = px - u.cx;
    const dy = py - u.cy;
    const a = UW / 2;
    const bb = UH / 2;
    const t = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (bb * bb));
    return [u.cx + dx * t, u.cy + dy * t];
  };
  const right = (id) => [uc[id].cx + UW / 2, uc[id].cy];
  const left = (id) => [uc[id].cx - UW / 2, uc[id].cy];

  // actors
  const actors = {
    Visitor: { x: 140, y: 285, note: 'not logged in' },
    Reader: { x: 140, y: 620, note: 'role READER' },
    Writer: { x: 140, y: 1010, note: 'role WRITER' },
    Editor: { x: 1760, y: 180, note: 'role EDITOR' },
    Admin: { x: 1760, y: 640, note: 'role ADMIN' },
    'Editor ': { x: 1760, y: 1180, note: '(same actor)' },
  };
  const ap = (n, side) => [actors[n].x + (side === 'r' ? 24 : -24), actors[n].y + 36];

  const assoc = (n, id) => {
    const side = actors[n].x < 900 ? 'r' : 'l';
    const p = ap(n, side);
    const e = edge(id, p[0], p[1]);
    b += arrow([p, e], { color: C.grey, sw: 1.4, end: 'none' });
  };

  ['reg', 'login', 'browse', 'search', 'read'].forEach((id) => assoc('Visitor', id));
  ['like', 'comment', 'notif', 'profile'].forEach((id) => assoc('Reader', id));
  ['draft', 'aisug', 'submit', 'versions', 'feedback', 'analytics'].forEach((id) => assoc('Writer', id));
  ['review', 'decide', 'publish', 'moderate'].forEach((id) => assoc('Editor', id));
  ['users', 'taxo', 'logs', 'aimetrics'].forEach((id) => assoc('Admin', id));
  ['versions', 'feedback', 'analytics'].forEach((id) => assoc('Editor ', id));

  // include / extend (dashed, open arrow) — from base to included; from extension to base
  const dep = (pts, kind, lx, ly) => {
    b += arrow(pts, { color: C.green, dash: '6 4', end: 'open', sw: 1.4 });
    if (lx !== undefined) b += label(lx, ly, `«${kind}»`, { size: 12, fill: C.green });
  };
  // Read <<include>> Record view
  dep([right('read'), [X.M - UW / 2, 470]], 'include', 635, 452);
  // Related <<extend>> Read
  dep([[X.M - UW / 2, 390], [X.L + UW / 2 - 4, 452]], 'extend', 635, 403);
  // Related <<include>> Find similar
  dep([right('related'), left('similar')], 'include', 940, 390);
  // Publish <<include>> Re-index
  dep([left('publish'), edge('reindex', X.R - UW / 2, 345)], 'include', 1218, 345);
  // Review <<include>> decision
  dep([[X.R, 209], [X.R, 236]], 'include');
  b += label(X.R - 8, 223, '«include»', { size: 12, fill: C.green, anchor: 'end' });
  // cover <<extend>> draft
  dep([[X.M - UW / 2, 830], [X.L + UW / 2 - 6, 880]], 'extend', 635, 845);
  // accept <<extend>> aisug
  dep([[X.M - UW / 2, 900], [X.L + UW / 2 - 4, 962]], 'extend', 635, 921);
  // aisug <<include>> classify
  dep([right('aisug'), left('classify')], 'include', 790, 958);
  // submit <<include>> classify
  dep([right('submit'), edge('classify', X.L + UW / 2, 1050)], 'include', 790, 1028);

  // AI Service secondary actor (system box) at the bottom
  const AIX = 1090;
  const AIY = 1380;
  b += rect(AIX - 95, AIY, 190, 64, { fill: C.green, stroke: C.green });
  b += text(AIX, AIY + 26, '«system»', { size: 12.5, anchor: 'middle', fill: '#C9D8C2' });
  b += text(AIX, AIY + 47, 'AI Service', { size: 16, weight: 700, anchor: 'middle', fill: '#FFFFFF' });
  b += text(AIX, AIY + 84, 'secondary actor (FastAPI)', { size: 12.5, anchor: 'middle', fill: C.grey, italic: true });
  b += arrow([[X.A, 999], [X.A, AIY]], { color: C.grey, sw: 1.4, end: 'none' });
  b += arrow([right('similar'), [1240, 390], [1240, 1390], [AIX + 95, 1390]], { color: C.grey, sw: 1.4, end: 'none' });
  b += arrow([[X.A + UW / 2, 290], [1255, 290], [1255, 1405], [AIX + 95, 1405]], { color: C.grey, sw: 1.4, end: 'none' });

  // draw use cases last so they sit on top of lines
  for (const [id, u] of Object.entries(uc)) b += usecase(u.cx, u.cy, UW, UH, u.t, { size: 13.5, ...u.o });

  // actors
  for (const [n, a] of Object.entries(actors)) b += actor(a.x, a.y, n.trim(), { note: a.note });

  // ---- generalisation inset
  const GX = 30;
  const GY = 1390;
  b += rect(GX, GY, 820, 300, { fill: C.sageXL, stroke: C.sage, rx: 10 });
  b += text(GX + 18, GY + 30, 'Actor generalisation (implemented roles)', { size: 15, weight: 700, fill: C.green });
  const g = {
    Visitor: [GX + 90, GY + 60],
    Reader: [GX + 260, GY + 60],
    Writer: [GX + 450, GY + 45],
    Editor: [GX + 450, GY + 165],
    Admin: [GX + 650, GY + 105],
  };
  const gbox = (n) => {
    const [x, y] = g[n];
    b += rect(x - 60, y, 120, 40, { fill: '#fff', stroke: C.green, rx: 6 });
    b += text(x, y + 26, n, { size: 14.5, weight: 700, anchor: 'middle', fill: C.green });
  };
  const gen = (child, parent) => {
    const [cx, cy] = g[child];
    const [px, py] = g[parent];
    const from = [cx - 60, cy + 20];
    const to = [px + 60, py + 20];
    const midx = (from[0] + to[0]) / 2;
    b += arrow([from, [midx, from[1]], [midx, to[1]], [to[0] + 2, to[1]]], { color: C.green, end: 'tri', sw: 1.5, round: 0 });
  };
  gen('Reader', 'Visitor');
  gen('Writer', 'Reader');
  gen('Editor', 'Reader');
  gen('Admin', 'Writer');
  gen('Admin', 'Editor');
  Object.keys(g).forEach(gbox);
  b += L.lines(GX + 18, GY + 240, [
    'A child actor inherits every use case of its parent. Self-registration creates READER or WRITER;',
    'EDITOR and ADMIN are assigned by an Admin. Admin can use all writer, editor and admin screens,',
    'but the workflow still forbids reviewing your own article.',
  ], { size: 13, fill: C.ink });

  // legend
  b += L.legend(1310, 1500, [
    { kind: 'line', label: 'association', stroke: C.grey, end: 'none' },
    { kind: 'line', label: '«include» / «extend» (dashed)', stroke: C.green, dash: '6 4', end: 'open' },
    { kind: 'box', label: 'use case served by the AI service', fill: C.sageXL, stroke: C.green },
  ]);

  const svg = L.doc(W, H, b, {
    title: 'Sonder: UML use case diagram',
    subtitle: 'Primary actors Visitor, Reader, Writer, Editor, Admin; secondary actor AI Service (Editor is drawn twice to keep lines short)',
  });
  return { name: '02-use-case', svg, W };
};
