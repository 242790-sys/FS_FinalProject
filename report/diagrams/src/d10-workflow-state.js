'use strict';
const L = require('./lib');
const { C, text, rect, arrow, label, box } = L;

module.exports = function () {
  const W = 2200;
  let b = '';
  const SW = 270, SH = 92;
  const st = (id, x, y, name, sub, o = {}) => {
    b += rect(x, y, SW, SH, { fill: o.fill || C.sageL, stroke: C.green, sw: o.terminal ? 3.2 : 1.8, rx: 46 });
    if (o.terminal) b += rect(x + 6, y + 6, SW - 12, SH - 12, { fill: 'none', stroke: C.green, sw: 1.2, rx: 40 });
    b += text(x + SW / 2, y + 40, name, { size: 17, weight: 700, anchor: 'middle', fill: o.tc || C.green });
    b += text(x + SW / 2, y + 63, sub, { size: 12.5, anchor: 'middle', fill: o.sc || C.grey });
    return { x, y, cx: x + SW / 2, cy: y + SH / 2, r: x + SW, bt: y + SH };
  };
  const T = (pts, lines, lx, ly, o = {}) => {
    b += arrow(pts, { color: C.green, sw: 2, dash: o.dash });
    lines.forEach((t, i) =>
      (b += label(lx, ly + i * 17, t, { size: i === 0 ? 13.5 : 12.5, weight: i === 0 ? 700 : 400, anchor: o.anchor || 'middle', fill: i === 0 ? C.green : C.ink })));
  };

  const Y1 = 330, Y2 = 690;
  const D = st('D', 280, Y1, 'DRAFT', 'author edits; versions on save');
  const U = st('U', 830, Y1, 'UNDER_REVIEW', 'locked for the author');
  const A = st('A', 1380, Y1, 'APPROVED', 'waiting in publish queue');
  const P = st('P', 1860, Y1, 'PUBLISHED', 'immutable, public', { terminal: true, fill: C.green, tc: '#fff', sc: '#C9D8C2' });
  const CR = st('CR', 830, Y2, 'CHANGES_REQUESTED', 'author may edit');
  const R = st('R', 1380, Y2, 'REJECTED', 'final; not editable', { terminal: true, fill: C.greyXL });

  // initial
  b += `<circle cx="120" cy="${D.cy}" r="16" fill="${C.green}"/>`;
  T([[136, D.cy], [D.x, D.cy]], ['create', 'POST /articles', 'WRITER, ADMIN'], 208, D.cy - 52);

  // SUBMIT
  T([[D.r, D.cy], [U.x, U.cy]], ['SUBMIT', 'WRITER, ADMIN · author only', 'needs title, ≥ 200 words,', 'category, ≤ 5 tags (else 422)'], (D.r + U.x) / 2, D.cy - 100);
  // APPROVE
  T([[U.r, U.cy - 18], [A.x, A.cy - 18]], ['APPROVE', 'EDITOR, ADMIN · not the author'], (U.r + A.x) / 2, U.cy - 70);
  // PUBLISH
  T([[A.r, A.cy], [P.x, P.cy]], ['PUBLISH', 'EDITOR, ADMIN'], (A.r + P.x) / 2, A.cy - 52);
  // APPROVE + publish (T8) arc over top
  T([[U.cx, U.y], [U.cx, 210], [P.cx, 210], [P.cx, P.y]], ['APPROVE with publish: true (T8)', 'approve and publish in one transaction · EDITOR, ADMIN'], (U.cx + P.cx) / 2 + 60, 190);
  // REQUEST_CHANGES
  T([[U.cx - 40, U.bt], [CR.cx - 40, CR.y]], ['REQUEST_CHANGES', 'EDITOR, ADMIN · not the author', 'feedback required'], U.cx - 60, (U.bt + CR.y) / 2 - 18, { anchor: 'end' });
  // REJECT
  T([[U.r - 40, U.bt], [U.r - 40, U.bt + 60], [R.x + 60, U.bt + 60], [R.x + 60, R.y]], ['REJECT', 'EDITOR, ADMIN · not the author', 'feedback required'], R.x + 80, U.bt + 120, { anchor: 'start' });
  // REOPEN_ON_EDIT
  T([[CR.x, CR.cy], [D.cx, CR.cy], [D.cx, D.bt]], ['REOPEN_ON_EDIT', 'first content PATCH by the author', '(no separate action) · WRITER, ADMIN'], D.cx + 20, CR.cy + 30, { anchor: 'start' });
  // self-loops
  T([[D.x + 60, D.y], [D.x + 60, D.y - 50], [D.x + 140, D.y - 50], [D.x + 140, D.y]], ['PATCH (save)'], D.x + 100, D.y - 60);
  T([[U.x + 50, U.y], [U.x + 50, U.y - 50], [U.x + 120, U.y - 50], [U.x + 120, U.y]], ['review/start'], U.x + 85, U.y - 60, { dash: '6 4' });

  // side effects table
  const ty = 900;
  b += text(40, ty, 'Every transition runs in one database transaction (WorkflowService only; no DTO accepts status)', { size: 16, weight: 700, fill: C.green });
  const rows = [
    ['Transition', 'Who', 'Side effects in the same transaction'],
    ['create', 'WRITER, ADMIN', 'article row (DRAFT), first version snapshot, activity log ARTICLE_CREATED'],
    ['SUBMIT', 'author (WRITER, ADMIN)', 'version SUBMIT, submitted_at, AI suggestion recorded, notify all editors NEW_SUBMISSION, log'],
    ['review/start', 'EDITOR, ADMIN', 'no status change; notify author REVIEW_STARTED'],
    ['APPROVE', 'EDITOR, ADMIN, not author', 'review row APPROVED (optional feedback), approved_at, notify author APPROVED, log'],
    ['REQUEST_CHANGES / REJECT', 'EDITOR, ADMIN, not author', 'review row with required feedback, notify author CHANGES_REQUESTED / REJECTED, log'],
    ['REOPEN_ON_EDIT', 'author (WRITER, ADMIN)', 'guarded content update, new version (SAVE), status back to DRAFT, log ARTICLE_UPDATED (from → to)'],
    ['PUBLISH', 'EDITOR, ADMIN', 'version PUBLISH, published_at, published_by, unique slug allocated, notify author PUBLISHED, log; after commit: AI reindex (background)'],
  ];
  const cw = [260, 260, 1600];
  let ry = ty + 18;
  rows.forEach((r, i) => {
    const h = 30;
    b += rect(40, ry, cw[0] + cw[1] + cw[2], h, { fill: i === 0 ? C.green : i % 2 ? '#fff' : C.greyXL, stroke: i === 0 ? C.green : C.greyL, sw: 1, rx: 0 });
    let x = 40;
    r.forEach((c, k) => {
      b += text(x + 12, ry + 20, c, { size: 13, weight: i === 0 || k === 0 ? 700 : 400, fill: i === 0 ? '#fff' : k === 0 ? C.green : C.ink, mono: k === 0 && i > 0 });
      x += cw[k];
    });
    ry += h;
  });

  // rules box
  ry += 24;
  b += box(40, ry, 2120, 112, {
    title: 'Rules enforced on the server',
    body: [
      'Guarded update: UPDATE articles SET status = :to WHERE id = :id AND status = :from; 0 rows → 409 INVALID_TRANSITION (handles two editors acting at once).',
      'Check order: role (403 FORBIDDEN) → author / not-author (403 CANNOT_REVIEW_OWN_ARTICLE) → from-status (409) → feedback (400 FEEDBACK_REQUIRED). PUBLISHED and REJECTED are final.',
      'Delete is a soft delete (deleted_at): the author only while DRAFT, an admin in any status. There is no ARCHIVED status in the enum.',
    ],
    variant: 'plain', size: 13, titleSize: 14.5, align: 'left', valign: 'top',
  });
  ry += 112;

  // legend
  b += L.legend(1900, 690, [
    { kind: 'line', label: 'transition (API action)' },
    { kind: 'line', dash: '6 4', label: 'action without a status change' },
  ]);
  b += rect(1900, 745, 40, 22, { fill: C.sageL, stroke: C.green, sw: 3, rx: 11 });
  b += text(1952, 761, 'double border: final state', { size: 13 });

  const H = ry + 30;
  const svg = L.doc(W, H, b, {
    title: 'Sonder: editorial workflow state machine',
    subtitle: 'article_status values and the transitions in backend/src/modules/workflow/transitions.ts, with the roles allowed for each',
  });
  return { name: '10-workflow-state', svg, W };
};
