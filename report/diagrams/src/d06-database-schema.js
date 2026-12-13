'use strict';
const L = require('./lib');
const { C, text, rect } = L;
const { T, ENUMS } = require('./schema');

const FK = {
  'activity_logs.actor_id': 'users SET NULL',
  'article_tags.article_id': 'articles CASCADE',
  'article_tags.tag_id': 'tags CASCADE',
  'articles.author_id': 'users RESTRICT',
  'articles.category_id': 'categories RESTRICT',
  'articles.published_by': 'users RESTRICT',
  'article_versions.article_id': 'articles CASCADE',
  'article_versions.category_id': 'categories SET NULL',
  'article_versions.created_by': 'users RESTRICT',
  'article_reviews.article_id': 'articles CASCADE',
  'article_reviews.reviewer_id': 'users RESTRICT',
  'comments.article_id': 'articles CASCADE',
  'comments.author_id': 'users RESTRICT',
  'comments.parent_id': 'comments CASCADE',
  'comments.moderated_by': 'users SET NULL',
  'notifications.recipient_id': 'users CASCADE',
  'notifications.article_id': 'articles CASCADE',
  'article_likes.article_id': 'articles CASCADE',
  'article_likes.user_id': 'users CASCADE',
  'ai_suggestions.article_id': 'articles CASCADE',
  'ai_suggestions.requested_by': 'users RESTRICT',
  'article_views.article_id': 'articles CASCADE',
  'article_views.viewer_id': 'users SET NULL',
};

const DEFAULTS = {
  'users.role': "'READER'",
  'users.is_active': 'true',
  'articles.status': "'DRAFT'",
  'articles.body_html': "''",
  'articles.body_text': "''",
  'activity_logs.metadata': "'{}'",
  'comments.type': "'PUBLIC'",
  'comments.state': "'VISIBLE'",
  'ai_suggestions.alternative_categories': "'[]'",
  'ai_suggestions.suggested_tags': "'{}'",
  'ai_suggestions.category_confidence': '0',
  'article_versions.tag_slugs': "'{}'",
};

module.exports = function () {
  const W = 2240;
  const CW = 530;
  const GAP = 22;
  const X0 = 32;
  const Y0 = 110;
  const cols = [Y0, Y0, Y0, Y0];
  let b = '';
  const RH = 19;

  const order = ['users', 'articles', 'article_versions', 'comments', 'ai_suggestions', 'activity_logs', 'article_reviews', 'notifications', 'categories', 'tags', 'article_tags', 'article_likes', 'article_views'];

  for (const name of order) {
    const t = T[name];
    // choose shortest column
    let ci = 0;
    for (let i = 1; i < 4; i++) if (cols[i] < cols[ci] - 1) ci = i;
    const x = X0 + ci * (CW + GAP);
    let y = cols[ci];
    const y0 = y;
    let s = '';
    // header
    s += `<path d="M${x} ${y + 30} L${x} ${y + 6} Q${x} ${y} ${x + 6} ${y} L${x + CW - 6} ${y} Q${x + CW} ${y} ${x + CW} ${y + 6} L${x + CW} ${y + 30} Z" fill="${C.green}"/>`;
    s += text(x + 12, y + 21, name, { size: 15, weight: 700, fill: '#fff' });
    s += text(x + CW - 12, y + 21, `${t.cols.length} columns`, { size: 12, anchor: 'end', fill: '#C9D8C2' });
    y += 36;
    // column header
    s += text(x + 12, y + 10, 'column', { size: 11, weight: 700, fill: C.grey });
    s += text(x + 190, y + 10, 'type', { size: 11, weight: 700, fill: C.grey });
    s += text(x + 318, y + 10, 'key / null / default / references', { size: 11, weight: 700, fill: C.grey });
    y += 16;
    t.cols.forEach(([cn, ty, flags = '', nullable], i) => {
      if (i % 2 === 1) s += rect(x + 1, y, CW - 2, RH, { fill: C.greyXL, stroke: 'none', rx: 0, sw: 0 });
      const key = `${name}.${cn}`;
      const parts = [];
      if (flags.includes('PK')) parts.push('PK');
      if (flags.includes('UQ')) parts.push('UQ');
      if (FK[key]) parts.push('FK → ' + FK[key]);
      if (nullable) parts.push('nullable');
      if (DEFAULTS[key]) parts.push('= ' + DEFAULTS[key]);
      s += text(x + 12, y + 14, cn, { size: 12.5, weight: flags.includes('PK') ? 700 : 400 });
      s += text(x + 190, y + 14, ty, { size: 11.5, mono: true, fill: C.green2 });
      s += text(x + 318, y + 14, parts.join('  '), { size: 11.5, fill: parts[0] === 'PK' ? C.green : C.ink });
      y += RH;
    });
    // constraints
    const notes = [...t.checks];
    if (notes.length) {
      y += 8;
      s += text(x + 12, y + 10, 'Constraints and rules', { size: 11.5, weight: 700, fill: C.green });
      y += 14;
      for (const c of notes) {
        for (const ln of L.wrap('• ' + c, CW - 26, 12)) {
          s += text(x + 14, y + 12, ln, { size: 12 });
          y += 16;
        }
      }
    }
    if (t.idx.length) {
      y += 6;
      s += text(x + 12, y + 10, 'Indexes', { size: 11.5, weight: 700, fill: C.green });
      y += 14;
      for (const c of t.idx) {
        for (const ln of L.wrap('• ' + c, CW - 26, 12)) {
          s += text(x + 14, y + 12, ln, { size: 12 });
          y += 16;
        }
      }
    }
    y += 10;
    b += rect(x, y0, CW, y - y0, { fill: '#fff', stroke: C.green, sw: 1.4, rx: 6 }) + s;
    cols[ci] = y + GAP;
  }

  // enums card in the shortest column
  let ci = 0;
  for (let i = 1; i < 4; i++) if (cols[i] < cols[ci]) ci = i;
  const ex = X0 + ci * (CW + GAP);
  let ey = cols[ci];
  const e0 = ey;
  let es = text(ex + 12, ey + 24, 'Enum types and extensions', { size: 15, weight: 700, fill: C.green });
  ey += 40;
  for (const [k, v] of Object.entries(ENUMS)) {
    es += text(ex + 12, ey + 12, k, { size: 12.5, weight: 700, mono: true });
    ey += 18;
    for (const ln of L.wrap(v.join(', '), CW - 30, 12, { mono: true })) {
      es += text(ex + 24, ey + 12, ln, { size: 12, mono: true, fill: C.green2 });
      ey += 17;
    }
    ey += 4;
  }
  es += L.lines(ex + 12, ey + 14, [
    'Extensions: citext (case-insensitive e-mail); gen_random_uuid() for uuid keys.',
    'Triggers: forbid_append_only_change on article_versions and',
    'article_reviews (BEFORE UPDATE OR DELETE); check_comment_parent on comments.',
    'synchronize is off: the schema comes only from the 10 migrations.',
  ], { size: 12, lh: 17 });
  ey += 4 * 17 + 14;
  b += rect(ex, e0, CW, ey - e0, { fill: C.sageXL, stroke: C.sage, sw: 1.4, rx: 6 }) + es;
  cols[ci] = ey + GAP;

  const H = Math.max(...cols) + 10;
  const svg = L.doc(W, H, b, {
    title: 'Sonder: database schema (PostgreSQL 16)',
    subtitle: 'All 13 tables with column types, keys, nullability, defaults, foreign-key delete rules, CHECK / UNIQUE constraints and indexes',
  });
  return { name: '06-database-schema', svg, W };
};
