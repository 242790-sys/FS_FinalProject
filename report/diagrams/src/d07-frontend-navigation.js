'use strict';
const L = require('./lib');
const { C, text, rect, arrow, box, label } = L;

module.exports = function () {
  const W = 2120;
  let b = '';

  // ======================= LEFT: route map
  b += text(32, 118, 'Route map (frontend/src/routes/AppRoutes.tsx)', { size: 17, weight: 700, fill: C.green });
  b += box(32, 135, 1110, 50, {
    title: "createBrowserRouter([{ path: '*', element: <Root/> }])  →  providers  →  <AppRoutes/>",
    variant: 'primary',
    titleSize: 14,
  });

  // group renderer
  function routes(x, y, w, title, guard, items, o = {}) {
    const h = 40 + items.length * 21 + 14;
    b += rect(x, y, w, h, { fill: '#fff', stroke: o.stroke || C.green, sw: 1.5, rx: 6 });
    b += `<path d="M${x} ${y + 34} L${x} ${y + 6} Q${x} ${y} ${x + 6} ${y} L${x + w - 6} ${y} Q${x + w} ${y} ${x + w} ${y + 6} L${x + w} ${y + 34} Z" fill="${o.head || C.sageL}"/>`;
    b += text(x + 12, y + 22, title, { size: 14.5, weight: 700, fill: C.green });
    b += text(x + w - 12, y + 22, guard, { size: 12, anchor: 'end', fill: C.grey, italic: true });
    items.forEach(([p, page, lazy], i) => {
      const yy = y + 56 + i * 21;
      b += text(x + 12, yy, p, { size: 12.5, mono: true, fill: C.ink });
      b += text(x + 178, yy, page + (lazy ? '  (lazy)' : ''), { size: 12.5, fill: lazy ? C.grey : C.ink });
    });
    return h;
  }

  // guest-only
  const gh = routes(32, 215, 330, 'Guest only', 'GuestOnlyRoute', [
    ['/login', 'LoginPage'],
    ['/register', 'RegisterPage'],
  ]);
  b += text(44, 215 + gh + 22, 'Signed-in users are redirected to', { size: 12.5, fill: C.grey });
  b += text(44, 215 + gh + 40, 'their landing page (landingFor(role)).', { size: 12.5, fill: C.grey });
  b += arrow([[197, 185], [197, 215]], { color: C.green });

  // AppShell layout
  b += box(392, 215, 750, 54, {
    title: '<AppShell/> layout route: TopBar · LeftRail · <Outlet/> · RightRail',
    variant: 'accent',
    titleSize: 14.5,
  });
  b += arrow([[767, 185], [767, 215]], { color: C.green });

  const CX1 = 392, CX2 = 787, GW = 355;
  const spine = 767;
  let y1 = 300, y2 = 300, lastY = 0;
  const add = (col, ...args) => {
    const x = col === 1 ? CX1 : CX2;
    const y = col === 1 ? y1 : y2;
    const h = routes(x, y, GW, ...args);
    lastY = Math.max(lastY, y + 17);
    // connector from spine
    b += arrow(col === 1 ? [[spine, y + 17], [x + GW + 2, y + 17]] : [[spine, y + 17], [x - 2, y + 17]], { color: C.green, sw: 1.4 });
    if (col === 1) y1 += h + 22; else y2 += h + 22;
  };
  add(1, 'Public', 'anyone', [
    ['/', 'HomePage'],
    ['/search', 'SearchPage'],
    ['/article/:slug', 'ArticlePage'],
    ['/category/:slug', 'CategoryPage'],
    ['/tag/:slug', 'TagPage'],
    ['/author/:id', 'AuthorPage'],
    ['*', 'NotFoundPage'],
  ]);
  add(2, 'Account', 'ProtectedRoute (signed in)', [
    ['/notifications', 'NotificationsPage', 1],
    ['/settings/profile', 'ProfileSettingsPage', 1],
    ['/library', 'Placeholder ("soon")'],
  ]);
  add(2, 'Writer', 'roles WRITER, ADMIN', [
    ['/me/stories', 'MyStoriesPage'],
    ['/me/stats', 'WriterStatsPage', 1],
    ['/write/:id?', 'ArticleEditorPage', 1],
  ]);
  add(2, 'Version history', 'WRITER, EDITOR, ADMIN', [
    ['/write/:id/versions', 'VersionHistoryPage', 1],
  ]);
  add(1, 'Editor', 'roles EDITOR, ADMIN', [
    ['/editor/queue', 'ReviewQueuePage'],
    ['/editor/review/:id', 'ReviewWorkspacePage', 1],
    ['/editor/publish', 'PublishQueuePage', 1],
    ['/editor/moderation', 'ModerationPage', 1],
    ['/editor/stats', 'EditorStatsPage', 1],
  ]);
  add(2, 'Admin', 'role ADMIN', [
    ['/admin', 'AdminDashboardPage', 1],
    ['/admin/users', 'UsersPage', 1],
    ['/admin/activity', 'ActivityLogsPage', 1],
    ['/admin/taxonomy', 'TaxonomyPage', 1],
    ['/admin/ai', 'AiMetricsPage', 1],
    ['/admin/settings', 'Placeholder ("soon")'],
  ]);
  const spineEnd = Math.max(y1, y2) - 22 - 60;
  b += `<line x1="${spine}" y1="269" x2="${spine}" y2="${lastY}" stroke="${C.green}" stroke-width="1.6"/>`;
  void spineEnd;
  b += text(392, Math.max(y1, y2) + 4, 'ProtectedRoute: no user → /login?next=…; wrong role → ForbiddenPage. The API re-checks every role.', { size: 12.5, fill: C.grey });

  // LeftRail table
  const ty = Math.max(y1, y2) + 40;
  b += text(32, ty, 'LeftRail navigation by role (routes/navigation.ts → navGroupsFor(role))', { size: 17, weight: 700, fill: C.green });
  const rows = [
    ['Guest', 'Home', '', '', ''],
    ['READER', 'Home, Search, Library, Profile', '', '', ''],
    ['WRITER', 'Home, Search, Library, Profile', 'My stories, Stats', '', ''],
    ['EDITOR', 'Home, Search, Library, Profile', '', 'Review queue, Publish queue, Moderation, Editorial stats', ''],
    ['ADMIN', 'Home, Search, Library, Profile', 'My stories, Stats', 'Review queue, Publish queue, Moderation, Editorial stats', 'Dashboard, Users, Categories & tags, Activity log, AI metrics, Settings'],
  ];
  const cw = [90, 220, 140, 300, 360];
  const heads = ['Role', 'Reader group', 'Writing', 'Editorial', 'Admin'];
  let tx = 32;
  const tY = ty + 16;
  b += rect(32, tY, cw.reduce((a, c) => a + c, 0), 30, { fill: C.green, stroke: C.green, rx: 0 });
  heads.forEach((h, i) => {
    b += text(tx + 10, tY + 20, h, { size: 13.5, weight: 700, fill: '#fff' });
    tx += cw[i];
  });
  let ry = tY + 30;
  rows.forEach((r, ri) => {
    const cells = r.map((c, i) => L.wrap(c, cw[i] - 18, 12.5));
    const nh = Math.max(...cells.map((c) => c.length)) * 17 + 12;
    b += rect(32, ry, cw.reduce((a, c) => a + c, 0), nh, { fill: ri % 2 ? C.greyXL : '#fff', stroke: C.greyL, rx: 0, sw: 1 });
    let cx = 32;
    cells.forEach((ls, i) => {
      ls.forEach((ln, k) => (b += text(cx + 10, ry + 20 + k * 17, ln, { size: 12.5, weight: i === 0 ? 700 : 400, fill: i === 0 ? C.green : C.ink })));
      cx += cw[i];
    });
    ry += nh;
  });
  const leftEnd = ry;

  // ======================= RIGHT: component hierarchy
  const RX = 1190;
  const RW = 900;
  b += text(RX, 118, 'Component hierarchy (frontend/src)', { size: 17, weight: 700, fill: C.green });
  const levels = [
    ['main.tsx', 'StrictMode, styles/global.css'],
    ['App: RouterProvider', 'data router (enables useBlocker)'],
    ['ThemeProvider', 'light / dark tokens (context/theme)'],
    ['ToastProvider', 'toasts (components/ui/Toast)'],
    ['AuthProvider', 'user, login / logout, restores session via refresh'],
    ['NotificationProvider', 'unread count, polls every 30 s while visible'],
    ['AppRoutes', 'route table (left)'],
  ];
  const IND = 14;
  const HDR = 30;
  const innerTop = 135 + levels.length * HDR;
  const innerX = RX + levels.length * IND;
  const innerW = RW - 2 * levels.length * IND;
  // inner content (inside AppRoutes)
  let iy = innerTop + 6;
  let inner = '';
  inner += box(innerX + 12, iy, innerW - 24, 46, { title: 'GuestOnlyRoute → AuthLayout → LoginPage / RegisterPage', variant: 'grey', titleSize: 13.5 });
  iy += 60;
  const shellY = iy;
  inner += text(innerX + 24, iy + 22, 'AppShell', { size: 14.5, weight: 700, fill: C.green });
  inner += text(innerX + 100, iy + 22, 'responsive: collapsed rail / MobileDrawer below the breakpoint', { size: 12.5, fill: C.grey });
  iy += 34;
  const sx = innerX + 24;
  const sw = innerW - 48;
  inner += box(sx, iy, sw, 50, { title: 'TopBar', body: ['Logo · SearchField ("/" shortcut) · Write link · NotificationBell · AvatarMenu'], variant: 'plain', size: 12.5, titleSize: 13.5, align: 'left' });
  iy += 60;
  const colW = (sw - 20) / 3;
  inner += box(sx, iy, colW, 116, { title: 'LeftRail', body: ['NavLink groups from navGroupsFor(role)', 'MobileDrawer on small screens'], variant: 'sage', size: 12.5, titleSize: 13.5, align: 'left', valign: 'top' });
  inner += box(sx + colW + 10, iy, colW, 116, { title: '<main>', body: ['Suspense (PageLoader)', '→ <Outlet/>', '→ ProtectedRoute(roles)', '→ Page'], variant: 'accent', size: 12.5, titleSize: 13.5, align: 'left', valign: 'top' });
  inner += box(sx + 2 * (colW + 10), iy, colW, 116, { title: 'RightRail', body: ['portal slot shared through RightRailTargetContext (e.g. AI panel, related, filters)'], variant: 'sage', size: 12.5, titleSize: 13.5, align: 'left', valign: 'top' });
  iy += 128;
  inner = rect(innerX + 12, shellY, innerW - 24, iy - shellY, { fill: C.sageXL, stroke: C.green, sw: 1.6, rx: 6 }) + inner;
  iy += 2;
  const innerBottom = iy;

  // nested provider rectangles
  for (let i = levels.length - 1; i >= 0; i--) {
    const x = RX + i * IND;
    const y = 135 + i * HDR;
    const w = RW - 2 * i * IND;
    const h = innerBottom - y + (levels.length - 1 - i) * 5 + 4;
    b += rect(x, y, w, h, { fill: i % 2 ? '#fff' : C.greyXL, stroke: i >= 2 && i <= 5 ? C.sage : C.greyL, sw: 1.4, rx: 6 });
  }
  levels.forEach(([n, d], i) => {
    const x = RX + i * IND;
    const y = 135 + i * HDR;
    b += text(x + 12, y + 21, n, { size: 14, weight: 700, fill: C.green });
    b += text(x + 12 + L.textWidth(n, 14, { weight: 700 }) + 12, y + 21, d, { size: 12.5, fill: C.grey });
  });
  b += inner;
  const stackBottom = innerBottom + (levels.length - 1) * 5 + 4;

  // pages -> components -> api
  let py = stackBottom + 30;
  b += box(RX, py, 430, 180, {
    title: 'pages/  (public, account, writer, editor, admin)',
    body: ['Screen components; fetch through src/api only', '', 'shared components/:', 'articles · editor (TipTap RichTextEditor, LeaveGuard) · ai (AiSuggestionPanel, RelatedStories) · reviews · comments · versions (VersionDiff) · charts (Recharts) · notifications · search · ui'],
    variant: 'plain', size: 12.5, titleSize: 14, align: 'left', valign: 'top',
  });
  b += box(RX + 470, py, 430, 180, {
    title: 'src/api layer',
    body: ['client.ts: axios, baseURL /api/v1, withCredentials; request interceptor adds Bearer token; 401 → single-flight POST /auth/refresh → retry once', 'tokenStore.ts: access token in memory', 'auth · articles · reviews · versions · comments · notifications · ai · analytics · search · tags · categories · users · admin'],
    variant: 'sage', size: 12.5, titleSize: 14, align: 'left', valign: 'top',
  });
  b += arrow([[RX + 430, py + 90], [RX + 470, py + 90]], { color: C.green });
  b += arrow([[RX + 685, py - 30 + 4], [RX + 685, py]], { color: C.green, start: 'none' });
  b += label(RX + 700, py - 14, 'Pages, providers call api/*', { size: 12, anchor: 'start', fill: C.grey });
  py += 200;
  b += box(RX + 470, py, 430, 50, { title: 'NestJS REST API  /api/v1', variant: 'primary', titleSize: 14 });
  b += arrow([[RX + 685, py - 20], [RX + 685, py]], { color: C.green, start: 'arrow' });
  b += label(RX + 700, py - 10, 'JSON over HTTPS', { size: 12, anchor: 'start', fill: C.grey });

  const H = Math.max(leftEnd, py + 50) + 40;
  const svg = L.doc(W, H, b, {
    title: 'Sonder: frontend navigation and component structure',
    subtitle: 'React 19 + TypeScript (Vite), React Router data router, Context API; routes grouped by the role guard that protects them',
  });
  return { name: '07-frontend-navigation', svg, W };
};
