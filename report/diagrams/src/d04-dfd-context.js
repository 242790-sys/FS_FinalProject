'use strict';
const L = require('./lib');
const { C, text, rect, arrow, label } = L;

module.exports = function () {
  const W = 1800;
  const H = 1200;
  let b = '';
  const O = [900, 610];
  const R = 150;

  // external entities
  const ents = [
    { n: 'Reader', sub: 'visitor or logged-in reader', c: [170, 610] },
    { n: 'Writer', c: [380, 200] },
    { n: 'Editor', c: [1420, 200] },
    { n: 'Admin', c: [1630, 610] },
    { n: 'AI Service', sub: 'FastAPI, internal', c: [900, 1095] },
  ];
  const EW = 240, EH = 84;

  // flows: [entity index, direction 'in' (entity->system) | 'out', lines[], label offset along normal, along line t]
  const flows = [
    [0, 'in', ['credentials, registration', 'search query and filters', 'like / unlike, comment text', 'article view event'], 520, 690],
    [0, 'out', ['published articles, feed', 'search results, facets', 'related articles, comments', 'notifications, tokens'], 520, 530],
    [1, 'in', ['draft content, cover image', 'AI suggestion request,', 'accept / dismiss', 'submit, restore version', 'feedback reply'], 410, 430],
    [1, 'out', ['drafts, version history', 'AI suggestion (category,', 'confidence, tags)', 'review feedback, status', 'notifications, writer stats'], 730, 280],
    [2, 'in', ['review start, decision', '+ feedback', 'publish command', 'moderation action'], 1075, 285],
    [2, 'out', ['review / publish queues', 'submission + versions', 'comments to moderate', 'notifications, editor stats'], 1390, 430],
    [3, 'in', ['role / active status change', 'category and tag changes', 'log filters'], 1330, 540],
    [3, 'out', ['user list, activity log', 'AI metrics', 'platform analytics'], 1330, 680],
    [4, 'out', ['title + text to classify', 'related-articles query', 'published articles (reindex)'], 760, 900],
    [4, 'in', ['category + confidence,', 'alternatives, tags', 'related ids + scores', 'indexed count'], 1030, 900],
  ];

  const G = 16; // half gap between the two parallel flows
  for (const [ei, dir, lab, side, t] of flows) {
    const e = ents[ei];
    const [ex, ey] = e.c;
    const dx = O[0] - ex, dy = O[1] - ey;
    const len = Math.hypot(dx, dy);
    const u = [dx / len, dy / len];
    const n = [-u[1], u[0]];
    const off = dir === 'in' ? G : -G;
    // start on the entity box border
    const o0 = n[0] * off, o1 = n[1] * off;
    const tx = Math.abs(u[0]) > 1e-6 ? (EW / 2 - Math.sign(u[0]) * o0) / Math.abs(u[0]) : 1e9;
    const ty = Math.abs(u[1]) > 1e-6 ? (EH / 2 - Math.sign(u[1]) * o1) / Math.abs(u[1]) : 1e9;
    const tb = Math.min(tx, ty) + 4;
    const p1 = [ex + u[0] * tb + o0, ey + u[1] * tb + o1];
    // end on the circle border
    const along = Math.sqrt(R * R - off * off) + 4;
    const p2 = [O[0] - u[0] * along + n[0] * off, O[1] - u[1] * along + n[1] * off];
    const pts = dir === 'in' ? [p1, p2] : [p2, p1];
    b += arrow(pts, { color: C.green, sw: 1.8 });
    const cx = side, cy = t;
    b += label(cx, cy, lab, { size: 13 });
  }

  // entities on top
  for (const e of ents) {
    const [cx, cy] = e.c;
    b += rect(cx - EW / 2, cy - EH / 2, EW, EH, { fill: C.sageL, stroke: C.green, sw: 2, rx: 2 });
    b += text(cx, cy + (e.sub ? -2 : 6), e.n, { size: 18, weight: 700, anchor: 'middle', fill: C.green });
    if (e.sub) b += text(cx, cy + 20, e.sub, { size: 13, anchor: 'middle', fill: C.grey, italic: true });
  }
  // process
  b += `<circle cx="${O[0]}" cy="${O[1]}" r="${R}" fill="${C.green}" stroke="${C.green}" stroke-width="2"/>`;
  b += text(O[0], O[1] - 40, '0', { size: 20, weight: 700, anchor: 'middle', fill: C.sage });
  b += text(O[0], O[1] + 0, 'Sonder smart content', { size: 19, weight: 700, anchor: 'middle', fill: '#fff' });
  b += text(O[0], O[1] + 26, 'publishing platform', { size: 19, weight: 700, anchor: 'middle', fill: '#fff' });
  b += text(O[0], O[1] + 56, 'React SPA + NestJS API + PostgreSQL', { size: 13, anchor: 'middle', fill: '#C9D8C2' });

  b += L.legend(40, 1060, [
    { kind: 'box', label: 'external entity', fill: C.sageL, stroke: C.green },
    { kind: 'line', label: 'data flow', stroke: C.green },
  ], { title: 'Notation (Yourdon / DeMarco)' });

  const svg = L.doc(W, H, b, {
    title: 'Sonder: context diagram (DFD level 0)',
    subtitle: 'The whole platform as one process; all data stores are internal to it. The AI service is external: it receives text, returns suggestions, and never reads the database.',
  });
  return { name: '04-dfd-context', svg, W };
};
