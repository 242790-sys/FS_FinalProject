'use strict';
const L = require('./lib');
const { C, text, rect, arrow, label } = L;
const { T, ENUMS } = require('./schema');

const RH = 20; // row height
const HH = 32; // header height

module.exports = function () {
  const W = 1840;
  const H = 1960;
  let b = '';
  let lines = '';
  const pos = {};

  function table(name, x, y, w) {
    const t = T[name];
    const h = HH + t.cols.length * RH + 8;
    pos[name] = { x, y, w, h, rows: {} };
    let s = rect(x, y, w, h, { fill: '#fff', stroke: C.green, sw: 1.6, rx: 6 });
    s += `<path d="M${x} ${y + HH} L${x} ${y + 6} Q${x} ${y} ${x + 6} ${y} L${x + w - 6} ${y} Q${x + w} ${y} ${x + w} ${y + 6} L${x + w} ${y + HH} Z" fill="${C.green}"/>`;
    s += text(x + 12, y + 22, name, { size: 15, weight: 700, fill: '#fff' });
    t.cols.forEach(([cn, ty, flags = '', nullable], i) => {
      const ry = y + HH + 4 + i * RH;
      pos[name].rows[cn] = ry + RH / 2;
      if (flags.includes('PK')) s += rect(x + 1.5, ry, w - 3, RH, { fill: C.sageL, stroke: 'none', rx: 0, sw: 0 });
      const badge = flags.replace('PK FK', 'PK,FK');
      s += text(x + 10, ry + 14.5, badge, { size: 10.5, weight: 700, fill: flags.includes('PK') ? C.green : flags.includes('FK') ? C.green2 : C.grey });
      s += text(x + 52, ry + 14.5, cn, { size: 13, weight: flags.includes('PK') ? 700 : 400, fill: nullable ? C.grey : C.ink, italic: false });
      s += text(x + w - 10, ry + 14.5, ty + (nullable ? ' ?' : ''), { size: 12, anchor: 'end', fill: C.grey, mono: true });
    });
    b += s;
  }

  // ------- layout
  const X1 = 40, W1 = 300;
  const X2 = 520, W2 = 340;
  const X4 = 1020, W4 = 330;
  const X5 = 1500, W5 = 300;

  table('article_versions', X2, 170, W2);
  let y = pos.article_versions.y + pos.article_versions.h + 36;
  table('article_reviews', X2, y, W2);
  y += pos.article_reviews.h + 36;
  table('comments', X2, y, W2);
  y += pos.comments.h + 36;
  table('notifications', X2, y, W2);
  y += pos.notifications.h + 36;
  table('ai_suggestions', X2, y, W2);
  y += pos.ai_suggestions.h + 36;
  table('article_likes', X2, y, W2);
  y += pos.article_likes.h + 36;
  table('article_views', X2, y, W2);

  table('users', X1, 700, W1);
  table('activity_logs', X1, 1180, W1);

  table('articles', X4, 560, W4);
  table('categories', X5, 170, W5);
  table('article_tags', X5, 820, W5);
  table('tags', X5, 1000, W5);

  // ------- crow's foot end marks. (px,py) on the entity edge, d = unit vector pointing away from the entity.
  function mark(px, py, dx, dy, kind) {
    const nx = -dy, ny = dx; // perpendicular
    const P = (a, s) => [px + dx * a + nx * s, py + dy * a + ny * s];
    const ln = (p, q) => `<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="${C.green}" stroke-width="1.6"/>`;
    const circ = (a) => { const c = P(a, 0); return `<circle cx="${c[0]}" cy="${c[1]}" r="5" fill="#fff" stroke="${C.green}" stroke-width="1.6"/>`; };
    let s = '';
    if (kind === 'one') s += ln(P(8, -7), P(8, 7)) + ln(P(14, -7), P(14, 7));
    if (kind === 'zeroOne') s += ln(P(8, -7), P(8, 7)) + circ(19);
    if (kind === 'zeroMany' || kind === 'oneMany') s += ln(P(0, -8), P(13, 0)) + ln(P(0, 8), P(13, 0)) + ln(P(0, 0), P(13, 0));
    if (kind === 'zeroMany') s += circ(19);
    if (kind === 'oneMany') s += ln(P(17, -7), P(17, 7));
    return s;
  }
  // orthogonal relation: pts polyline from parent edge to child edge
  function rel(pts, parentKind, childKind) {
    lines += arrow(pts, { color: C.green, sw: 1.5, end: 'none', round: 5 });
    const [a, a2] = [pts[0], pts[1]];
    const [z, z2] = [pts[pts.length - 1], pts[pts.length - 2]];
    const u = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; };
    const d1 = u(a, a2);
    const d2 = u(z, z2);
    lines += mark(a[0], a[1], d1[0], d1[1], parentKind);
    lines += mark(z[0], z[1], d2[0], d2[1], childKind);
  }
  const R = (t, c) => pos[t].rows[c];
  const right = (t) => pos[t].x + pos[t].w;
  const left = (t) => pos[t].x;

  // users -> children in the middle column (channels between X1+W1 and X2)
  const uR = right('users');
  const uRows = (k) => pos.users.y + HH + 14 + k * 26;
  const userKids = [
    ['article_versions', 'created_by', 'one'],
    ['article_reviews', 'reviewer_id', 'one'],
    ['comments', 'author_id', 'one'],
    ['comments', 'moderated_by', 'zeroOne'],
    ['notifications', 'recipient_id', 'one'],
    ['ai_suggestions', 'requested_by', 'one'],
    ['article_likes', 'user_id', 'one'],
    ['article_views', 'viewer_id', 'zeroOne'],
  ];
  userKids.forEach(([t, c, k], i) => {
    const ey = uRows(i);
    const ty = R(t, c);
    // upward lines take channels near the child, downward near users, to avoid crossings
    const ch = ty < ey ? 470 - i * 14 : 380 + (i - 4) * 14;
    rel([[uR, ey], [ch, ey], [ch, ty], [left(t), ty]], k, 'zeroMany');
  });
  // users -> activity_logs (vertical)
  rel([[X1 + 150, pos.users.y + pos.users.h], [X1 + 150, pos.activity_logs.y]], 'zeroOne', 'zeroMany');
  // users -> articles (author_id, published_by) over the top band
  rel([[X1 + 110, pos.users.y], [X1 + 110, 128], [X4 + 90, 128], [X4 + 90, pos.articles.y]], 'one', 'zeroMany');
  rel([[X1 + 190, pos.users.y], [X1 + 190, 146], [X4 + 170, 146], [X4 + 170, pos.articles.y]], 'zeroOne', 'zeroMany');
  lines += label(X4 - 150, 126, 'users → articles.author_id', { size: 12, fill: C.green, anchor: 'end' });
  lines += label(X4 + 70, 148, 'users → articles.published_by', { size: 12, fill: C.green, anchor: 'end' });

  // articles -> middle children (channels between X2+W2 and X4)
  const aL = left('articles');
  const aRow = (k) => pos.articles.y + HH + 14 + k * 30;
  const artKids = [
    ['article_versions', 'article_id', 'one'],
    ['article_reviews', 'article_id', 'one'],
    ['comments', 'article_id', 'one'],
    ['notifications', 'article_id', 'zeroOne'],
    ['ai_suggestions', 'article_id', 'one'],
    ['article_likes', 'article_id', 'one'],
    ['article_views', 'article_id', 'one'],
  ];
  artKids.forEach(([t, c, k], i) => {
    const ey = aRow(i + 1);
    const ty = R(t, c);
    const ch = ty < ey ? 930 + i * 14 : 1000 - (i - 3) * 14;
    rel([[aL, ey], [ch, ey], [ch, ty], [right(t), ty]], k, 'zeroMany');
  });
  // comments self reference parent_id -> id
  {
    const xr = right('comments');
    const y1 = R('comments', 'id');
    const y2 = R('comments', 'parent_id');
    lines += arrow([[xr - 60, pos.comments.y + pos.comments.h], [xr - 60, pos.comments.y + pos.comments.h + 14], [xr + 18, pos.comments.y + pos.comments.h + 14], [xr + 18, y2], [xr, y2]], { color: C.green, sw: 1.5, end: 'none', round: 4 });
    lines += mark(xr - 60, pos.comments.y + pos.comments.h, 0, 1, 'zeroOne');
    lines += mark(xr, y2, 1, 0, 'zeroMany');
    lines += label(xr + 22, y2 + 22, 'parent_id (one reply level)', { size: 11.5, fill: C.green, anchor: 'start' });
    void y1;
  }
  // categories -> articles
  rel([[X5 + 60, pos.categories.y + pos.categories.h], [X5 + 60, R('articles', 'category_id')], [right('articles'), R('articles', 'category_id')]], 'zeroOne', 'zeroMany');
  // categories -> article_versions over the top band
  rel([[X5 + 150, pos.categories.y], [X5 + 150, 110], [X2 + 250, 110], [X2 + 250, pos.article_versions.y]], 'zeroOne', 'zeroMany');
  lines += label(X2 + 260, 110, 'article_versions.category_id (SET NULL)', { size: 12, fill: C.green, anchor: 'start' });
  // articles -> article_tags
  rel([[right('articles'), R('articles', 'id') + 300], [X5 - 50, R('articles', 'id') + 300], [X5 - 50, R('article_tags', 'article_id')], [X5, R('article_tags', 'article_id')]], 'one', 'zeroMany');
  // tags -> article_tags
  rel([[X5 + 150, pos.tags.y], [X5 + 150, pos.article_tags.y + pos.article_tags.h]], 'one', 'zeroMany');

  // enums + legend boxes
  const ex = 1020;
  const ey = 1260;
  b += rect(ex, ey, 780, 250, { fill: C.greyXL, stroke: C.greyL, rx: 8 });
  b += text(ex + 16, ey + 28, 'PostgreSQL enum types', { size: 15, weight: 700, fill: C.green });
  Object.entries(ENUMS).forEach(([k, v], i) => {
    b += text(ex + 16, ey + 60 + i * 38, k, { size: 13, weight: 700, mono: true });
    b += text(ex + 190, ey + 60 + i * 38, v.join(' | '), { size: 12.5, mono: true, fill: C.ink });
  });

  const lx = 1020;
  const ly = 1550;
  b += rect(lx, ly, 780, 300, { fill: '#fff', stroke: C.greyL, rx: 8 });
  b += text(lx + 16, ly + 28, "Notation (crow's foot)", { size: 15, weight: 700, fill: C.green });
  const demo = (yy, kind, txt) => {
    b += `<line x1="${lx + 20}" y1="${yy}" x2="${lx + 80}" y2="${yy}" stroke="${C.green}" stroke-width="1.5"/>`;
    b += mark(lx + 20, yy, 1, 0, kind);
    b += text(lx + 96, yy + 5, txt, { size: 13 });
  };
  demo(ly + 60, 'one', 'exactly one (FK NOT NULL)');
  demo(ly + 92, 'zeroOne', 'zero or one (nullable FK)');
  demo(ly + 124, 'zeroMany', 'zero or many (child rows)');
  b += text(lx + 400, ly + 65, 'PK  primary key (shaded row)', { size: 13 });
  b += text(lx + 400, ly + 97, 'FK  foreign key, UQ  unique', { size: 13 });
  b += text(lx + 400, ly + 129, 'grey name + "?"  nullable column', { size: 13 });
  b += L.lines(lx + 20, ly + 168, [
    'Every line joins the FK column of the child to the parent PK.',
    'activity_logs.entity_id is polymorphic (article / user / comment …), so it has no FK.',
    'articles also keeps counters (view/like/comment_count) maintained in the same',
    'transaction as article_views / article_likes / comments rows.',
    '13 tables, 10 migrations (1797120000000 … 1797811200000).',
  ], { size: 13, fill: C.ink });

  const svg = L.doc(W, H, lines + b, {
    title: 'Sonder: entity relationship diagram (PostgreSQL schema as migrated)',
    subtitle: '',
  });
  return { name: '03-erd', svg, W };
};
