'use strict';
const L = require('./lib');
const { C, text, rect, arrow, label } = L;

module.exports = function () {
  const W = 2240;
  const H = 1760;
  let fl = '';
  let nodes = '';
  const R = 70;

  // ---------------- processes (Yourdon circles)
  const P = {
    1: [480, 260, 'Authenticate'],
    8: [1100, 260, 'Analytics'],
    4: [1720, 260, 'Comments & likes'],
    2: [480, 740, 'Manage articles'],
    3: [1100, 740, 'Editorial workflow'],
    5: [1720, 740, 'Notifications'],
    7: [480, 1200, 'AI suggestion'],
    6: [1100, 1200, 'Search & discovery'],
    9: [1720, 1200, 'Administration'],
  };
  for (const [n, [x, y, t]] of Object.entries(P)) {
    nodes += `<circle cx="${x}" cy="${y}" r="${R}" fill="${C.sageL}" stroke="${C.green}" stroke-width="2"/>`;
    nodes += `<line x1="${x - 52}" y1="${y - 22}" x2="${x + 52}" y2="${y - 22}" stroke="${C.green}" stroke-width="1"/>`;
    nodes += text(x, y - 32, n + '.0', { size: 14, weight: 700, anchor: 'middle', fill: C.green });
    const ls = L.wrap(t, 120, 15, { weight: 700 });
    ls.forEach((s, i) => (nodes += text(x, y + 4 + i * 19 + (ls.length === 1 ? 6 : 0), s, { size: 15, weight: 700, anchor: 'middle', fill: C.ink })));
  }

  // ---------------- data stores (Gane-Sarson style open rectangles)
  const SW = 220;
  const SH = 40;
  const S = {};
  function store(key, id, name, cx, cy, dup = false) {
    S[key] = [cx, cy];
    const x = cx - SW / 2;
    const y = cy - SH / 2;
    nodes += `<rect x="${x}" y="${y}" width="${SW}" height="${SH}" fill="#fff"/>`;
    nodes += `<path d="M${x + SW} ${y} L${x} ${y} L${x} ${y + SH} L${x + SW} ${y + SH}" fill="none" stroke="${C.green}" stroke-width="1.8"/>`;
    nodes += `<line x1="${x + 42}" y1="${y}" x2="${x + 42}" y2="${y + SH}" stroke="${C.green}" stroke-width="1.4"/>`;
    if (dup) nodes += `<line x1="${x + 7}" y1="${y}" x2="${x + 7}" y2="${y + SH}" stroke="${C.green}" stroke-width="1.4"/>`;
    nodes += text(x + 24, y + 26, id, { size: 14, weight: 700, anchor: 'middle', fill: C.green });
    nodes += text(x + 52, y + 26, name, { size: 14 });
  }
  store('D1', 'D1', 'Users', 480, 500);
  store('D2', 'D2', 'Articles / versions', 790, 740);
  store('D3', 'D3', 'Reviews', 1100, 500);
  store('D4', 'D4', 'Comments / likes', 1410, 260);
  store('D8', 'D8', 'Views', 1410, 470);
  store('D5', 'D5', 'Notifications', 1480, 880);
  store('D1b', 'D1', 'Users', 1720, 980, true);
  store('D2b', 'D2', 'Articles, taxonomy', 1440, 1000, true);
  store('D7', 'D7', 'Activity logs', 1440, 1200);
  store('D6b', 'D6', 'AI suggestions', 1720, 1420, true);
  store('D6', 'D6', 'AI suggestions', 480, 1420);

  // ---------------- external entities
  const EW = 200;
  const EH = 70;
  function ent(name, cx, cy, sub, dup = false) {
    nodes += rect(cx - EW / 2, cy - EH / 2, EW, EH, { fill: C.green, stroke: C.green, rx: 2 });
    if (dup) nodes += `<path d="M${cx + EW / 2 - 18} ${cy + EH / 2} L${cx + EW / 2} ${cy + EH / 2 - 18}" stroke="#fff" stroke-width="1.6"/>`;
    nodes += text(cx, cy + (sub ? -3 : 6), name, { size: 16, weight: 700, anchor: 'middle', fill: '#fff' });
    if (sub) nodes += text(cx, cy + 18, sub, { size: 12.5, anchor: 'middle', fill: '#C9D8C2' });
  }
  ent('Any user', 140, 260, 'visitor or any role', true);
  ent('Reader', 1100, 100);
  ent('Writer', 140, 740);
  ent('Editor', 2060, 260);
  ent('Any user', 2060, 740, 'signed-in, any role', true);
  ent('Admin', 2060, 1200);
  ent('AI Service', 820, 1560, 'FastAPI (internal)');

  const F = (pts, lab, lx, ly, o = {}) => {
    fl += arrow(pts, { color: o.color || C.green, sw: 1.6, end: 'arrow', round: 6, start: o.both ? 'arrow' : 'none' });
    if (lab) fl += label(lx, ly, lab, { size: 12.5, anchor: o.anchor || 'middle' });
  };
  // helper: point on circle toward (px,py)
  const cp = (n, px, py) => {
    const [x, y] = P[n];
    const d = Math.hypot(px - x, py - y);
    return [x + ((px - x) / d) * R, y + ((py - y) / d) * R];
  };

  // ----- 1 Authenticate
  F([[240, 248], [410, 248]], 'credentials', 325, 232);
  F([[410, 274], [240, 274]], 'tokens, profile', 325, 292);
  F([[466, 330], [466, 480]], 'read user', 420, 405, { anchor: 'end' });
  F([[494, 480], [494, 331]], 'login time, refresh hash', 504, 405, { anchor: 'start' });

  // ----- Reader
  F([[1100, 135], [1100, 190]], 'view event', 1110, 162, { anchor: 'start' });
  F([[1200, 92], [1720, 92], [1720, 190]], 'comment, like', 1460, 92);
  F([[1690, 194], [1690, 116], [1200, 116]], 'comment threads', 1460, 116);
  F([[1000, 92], [960, 92], [960, 1188], [1030, 1188]], 'search query', 960, 900);
  F([[1032, 1214], [940, 1214], [940, 112], [1000, 112]], 'results, articles', 940, 960);

  // ----- 8 Analytics
  F([[cp(8, 1410, 470)[0], cp(8, 1410, 470)[1]], [1320, 450]], 'store view', 1250, 410);
  F([[1100, 480], [1100, 330]], 'decisions', 1110, 405, { anchor: 'start' });
  F([[1300, 260], [1170, 260]], 'counts', 1235, 244);
  F([[820, 720], [1046, 305]], 'articles', 905, 545);
  F([[1150, 211], [1150, 148], [2185, 148], [2185, 1200], [2160, 1200]], ['admin', 'dashboard'], 2185, 960);
  F([[2040, 148], [2040, 225]], 'editor dashboard', 1880, 148);
  F([[1030, 300], [1010, 300], [1010, 380], [210, 380], [210, 705]], 'writer dashboard', 700, 380);

  // ----- 2 Manage articles
  F([[240, 728], [410, 728]], 'draft content, cover', 325, 712);
  F([[410, 754], [240, 754]], 'drafts, versions', 325, 772);
  F([[550, 728], [680, 728]], 'save, version', 615, 712);
  F([[680, 754], [550, 754]], 'article', 615, 772);

  // ----- 3 Editorial workflow
  F([[140, 705], [140, 600], [1060, 600], [1060, 678]], 'submit for review', 560, 600);
  F([[900, 728], [1030, 728]], 'article', 965, 712);
  F([[1030, 754], [900, 754]], 'status, version', 965, 772);
  F([[1100, 670], [1100, 520]], 'review row', 1110, 600, { anchor: 'start' });
  F([[2010, 295], [2010, 620], [1140, 620], [1140, 680]], 'decision + feedback, publish', 1700, 620);
  F([[1160, 700], [1160, 640], [1985, 640], [1985, 295]], 'queues, submissions', 1460, 640);
  F([[1170, 740], [1650, 740]], 'workflow event', 1400, 724);
  F([cp(3, 540, 1140), cp(7, 1050, 790)], 'classify on submit', 800, 940);
  F([[1158, 780], [1270, 780], [1270, 1574], [920, 1574]], ['published article', '(reindex)'], 1270, 1470);

  // ----- 4 Comments & likes
  F([[1650, 248], [1520, 248]], 'comment / like', 1585, 232);
  F([[1520, 274], [1650, 274]], 'threads', 1585, 292);
  F([[1960, 248], [1790, 248]], 'moderation', 1875, 232);
  F([[1720, 330], [1720, 670]], 'comment event', 1730, 560, { anchor: 'start' });

  // ----- 5 Notifications
  F([[1680, 799], [1560, 860]], 'store', 1650, 860);
  F([[1520, 860], [1650, 790]], 'unread', 1560, 800);
  F([[1790, 740], [1960, 740]], 'notifications, unread count', 1875, 790);

  // ----- 7 AI suggestion
  F([[110, 775], [110, 1188], [410, 1188]], 'suggest request, accept', 260, 1188);
  F([[410, 1214], [170, 1214], [170, 775]], 'suggestion', 290, 1232);
  F([[740, 760], cp(7, 740, 760)], 'title + body', 655, 880);
  F([[466, 1270], [466, 1400]], 'store', 456, 1340, { anchor: 'end' });
  F([[494, 1400], [494, 1270]], 'latest', 504, 1340, { anchor: 'start' });
  F([[505, 1266], [770, 1525]], 'title + text', 690, 1462, { anchor: 'end' });
  F([[805, 1525], [538, 1254]], ['category, confidence,', 'tags'], 700, 1350, { anchor: 'start' });

  // ----- 6 Search & discovery
  F([[1330, 1010], [1160, 1162]], 'published articles', 1268, 1080, { anchor: 'end' });
  F([[1060, 1262], [880, 1525]], 'related query', 950, 1420, { anchor: 'end' });
  F([[910, 1525], [1090, 1270]], 'related ids', 1015, 1430, { anchor: 'start' });

  // ----- 9 Administration
  F([[1960, 1188], [1790, 1188]], 'role, status, taxonomy', 1875, 1172);
  F([[1790, 1214], [1960, 1214]], 'users, logs, AI metrics', 1875, 1232);
  F([[1720, 1130], [1720, 1000]], 'update user', 1730, 1065, { anchor: 'start' });
  F([[1650, 1188], [1550, 1188]], 'audit', 1600, 1172);
  F([[1550, 1214], [1650, 1214]], 'log rows', 1600, 1232);
  F([cp(9, 1480, 1020), [1500, 1022]], 'categories, tags', 1600, 1080, { anchor: 'start' });
  F([[1720, 1400], [1720, 1270]], 'AI metrics', 1730, 1335, { anchor: 'start' });

  // legend + notes
  let lg = '';
  lg += text(40, 1460 - 60, '', {});
  const nx = 40, ny = 1500;
  lg += rect(nx, ny, 610, 190, { fill: C.greyXL, stroke: C.greyL, rx: 8 });
  lg += L.lines(nx + 16, ny + 28, [
    { t: 'Notes', o: { weight: 700, fill: C.green, size: 14 } },
    'Circles: processes; open boxes: data stores;', 'dark boxes: external entities.',
    'A stripe on a store, or a corner tick on an entity, marks a duplicate.',
    'D7 Activity logs is also written (audit) by 1, 2, 3, 4 and 7; lines omitted.',
    'Likes and comments also update counters in D2 in the same transaction.',
    'D8 is filled by 8.0 from the reader’s view event (de-duplicated 30 min).',
  ], { size: 13, lh: 22 });
  void lg;

  const svg = L.doc(W, H, `<g transform="translate(0,60)">${fl + nodes + lg}</g>`, {
    title: 'Sonder: level 1 data flow diagram',
    subtitle: 'Nine processes and eight data stores inside the platform; external entities as in the context diagram',
  });
  return { name: '05-dfd-level1', svg, W };
};
