'use strict';
const L = require('./lib');
const { C, text, arrow, box, label, group } = L;

module.exports = function () {
  const W = 2300;
  let b = '';
  const F = (pts, lab, lx, ly, o = {}) => {
    b += arrow(pts, { color: o.color || C.green, dash: o.dash, sw: 1.6, start: o.start });
    if (lab) {
      const ls = Array.isArray(lab) ? lab : [lab];
      ls.forEach((t, i) => (b += label(lx, ly + i * 16, t, { size: 12.5, anchor: o.anchor || 'middle', fill: o.fill || C.ink })));
    }
  };
  const num = (x, y, n) => {
    b += `<circle cx="${x}" cy="${y}" r="13" fill="${C.green}"/>`;
    b += text(x, y + 5, String(n), { size: 13, weight: 700, anchor: 'middle', fill: '#fff' });
  };

  // ---------------- runtime (top)
  b += group(30, 110, W - 60, 1010, 'Runtime: suggestions and related articles (the AI never changes status)');

  // columns
  const xR = 70, wR = 380;     // React
  const xN = 560, wN = 520;    // NestJS
  const xA = 1250, wA = 480;   // FastAPI
  const xD = 1880, wD = 360;   // DB
  const BX = xN + wN + 22;

  b += group(xR - 15, 160, wR + 30, 930, 'React (frontend)', { fill: '#fff', stroke: C.greyL });
  b += group(xN - 15, 160, wN + 30, 930, 'NestJS API: modules/ai', { fill: '#fff', stroke: C.greyL });
  b += group(xA - 15, 160, wA + 30, 930, 'ai-service (FastAPI, 127.0.0.1:8000)', { fill: '#fff', stroke: C.greyL });

  // React boxes
  b += box(xR, 215, wR, 110, { title: 'ArticleEditorPage', body: ['"Suggest" button in the editor', 'AiSuggestionPanel in the right rail'], variant: 'sage', size: 12.5, titleSize: 14 });
  b += box(xR, 420, wR, 130, { title: 'AiSuggestionPanel', body: ['category + confidence bar, alternatives, tags', 'low-confidence note if confidence < 0.65', 'writer clicks Apply: nothing is automatic'], variant: 'sage', size: 12.5, titleSize: 14 });
  b += box(xR, 660, wR, 90, { title: 'ArticlePage → RelatedStories', body: ['shown under a published article'], variant: 'sage', size: 12.5, titleSize: 14 });
  b += box(xR, 880, wR, 90, { title: 'AiMetricsPage (/admin/ai)', body: ['acceptance rate, confidence, per category'], variant: 'sage', size: 12.5, titleSize: 14 });

  // NestJS
  b += box(xN, 215, wN, 130, { title: 'POST /articles/:id/ai/suggest  (WRITER, ADMIN)', body: ['AiService.suggest: load title + body_text,', 'call AiClient, map ai_label → category,', 'store row, return lowConfidence flag'], variant: 'plain', size: 12.5, titleSize: 13.5 });
  b += box(xN, 420, wN, 110, { title: 'PATCH /ai/suggestions/:id', body: ['record accepted_category / accepted_tags;', 'log AI_SUGGESTION_ACCEPTED'], variant: 'plain', size: 12.5, titleSize: 13.5 });
  b += box(xN, 555, wN, 88, { title: 'On SUBMIT (WorkflowService)', body: ['classifyOnSubmit before the transaction (failure never blocks);', 'suggestion stored, final_category_label set'], variant: 'grey', size: 12.5, titleSize: 13.5 });
  b += box(xN, 660, wN, 110, { title: 'GET /articles/:id/related', body: ['source "ai": ids from /related, PUBLISHED only', 'source "fallback": same tags / category'], variant: 'plain', size: 12.5, titleSize: 13.5 });
  b += box(xN, 800, wN, 70, { title: 'AiIndexerService', body: ['startup full reindex (batches); reindexOne after PUBLISH'], variant: 'plain', size: 12.5, titleSize: 13.5 });
  b += box(xN, 900, wN, 70, { title: 'GET /admin/ai/metrics  (ADMIN)', body: ['aggregates ai_suggestions'], variant: 'plain', size: 12.5, titleSize: 13.5 });
  b += box(xN, 1000, wN, 66, { title: 'AiClient', body: ['X-Internal-Token header, AI_TIMEOUT_MS, no retry'], variant: 'primary', size: 12.5, titleSize: 13.5 });

  // FastAPI
  b += box(xA, 215, wA, 130, { title: 'POST /classify', body: ['TF-IDF → calibrated Logistic Regression', 'category + confidence, ≤ 3 alternatives,', 'tags from TF-IDF terms (tag_df.joblib)'], variant: 'sage', size: 12.5, titleSize: 14 });
  b += box(xA, 660, wA, 110, { title: 'POST /related', body: ['cosine similarity on an in-memory', 'TF-IDF index; k results, score ≥ 0.10'], variant: 'sage', size: 12.5, titleSize: 14 });
  b += box(xA, 800, wA, 70, { title: 'POST /reindex', body: ['replace (full=true) or upsert index entries'], variant: 'sage', size: 12.5, titleSize: 14 });
  b += box(xA, 420, wA, 150, { title: 'Service rules', body: ['X-Internal-Token checked with hmac.compare_digest', 'no database access; stateless except the index', 'GET /health: model_version, threshold (no token)', 'AI_ENV=production disables /docs', 'run with --workers 1 (index per process)'], variant: 'plain', size: 12.5, titleSize: 14, align: 'left' });
  b += box(xA, 900, wA, 70, { title: 'models/', body: ['classifier.joblib · tag_df.joblib · metadata.json'], variant: 'grey', size: 12.5, titleSize: 13.5 });

  // DB
  b += L.cylinder(xD, 215, wD, 170, 'PostgreSQL', ['ai_suggestions', 'articles (final_category_label)', 'categories.ai_label', 'activity_logs (accept)']);

  // flows
  num(xR + wR + 25, 248, 1);
  F([[xR + wR, 270], [xN, 270]], 'suggest', (xR + wR + xN) / 2, 262);
  F([[xN + wN, 250], [xA, 250]], 'title + text', (BX + xA) / 2, 242);
  F([[xA, 310], [xN + wN, 310]], ['category, confidence,', 'alternatives, tags'], BX + 8, 360, { anchor: 'start' });
  // single DB bus: NestJS is the only component that touches PostgreSQL

  b += `<line x1="${BX}" y1="140" x2="${BX}" y2="935" stroke="${C.green2}" stroke-width="1.6"/>`;
  F([[BX, 140], [xD + wD / 2, 140], [xD + wD / 2, 215]], 'reads / writes (TypeORM)', 1560, 140, { start: 'arrow' });
  for (const yy of [330, 475, 599, 760, 935]) {
    b += `<line x1="${xN + wN}" y1="${yy}" x2="${BX}" y2="${yy}" stroke="${C.green2}" stroke-width="1.6"/>`;
    b += `<circle cx="${BX}" cy="${yy}" r="4" fill="${C.green2}"/>`;
  }
  num(xR + wR / 2 + 25, 370, 2);
  F([[xR + wR / 2, 325], [xR + wR / 2, 420]], 'suggestion', xR + wR / 2 + 50, 385, { anchor: 'start' });
  num(xR + wR + 25, 440, 3);
  F([[xR + wR, 475], [xN, 475]], 'Apply (accept)', (xR + wR + xN) / 2, 467);

  num(xR + wR + 25, 680, 4);
  F([[xR + wR, 710], [xN, 710]], 'related', (xR + wR + xN) / 2, 702);
  F([[xN + wN, 690], [xA, 690]], 'article text, k', (BX + xA) / 2, 682);
  F([[xA, 745], [xN + wN, 745]], 'ids + scores', (BX + xA) / 2, 737);
  F([[xN, 745], [xR + wR, 745]], '≤ k cards', (xR + wR + xN) / 2, 737);

  F([[xN + wN, 615], [xA - 12, 615], [xA - 12, 335], [xA, 335]], null, 0, 0, { dash: '6 4' });
  b += label((BX + xA - 12) / 2, 607, 'classify on submit', { size: 12.5 });
  num(BX + 30, 805, 5);
  F([[xN + wN, 845], [xA, 845]], 'published articles', (BX + xA) / 2, 837);

  num(xR + wR + 25, 905, 6);
  F([[xR + wR, 935], [xN, 935]], 'metrics', (xR + wR + xN) / 2, 927);
  // AiClient bridge
  b += label(xN + wN + 30, 1033, 'all calls to ai-service go through AiClient', { size: 12, anchor: 'start', fill: C.grey });

  // legend of steps
  b += box(xD, 440, wD, 290, {
    title: 'Steps',
    body: [
      '1  Writer asks for a suggestion; the result is stored with model_version.',
      '2  Panel shows it; confidence below AI_LOW_CONFIDENCE (0.65) is flagged.',
      '3  Writer applies category/tags; acceptance is recorded for metrics. On submit the final label is stored.',
      '4  Reader sees related stories; if the AI is down or returns nothing, tag/category fallback is used.',
      '5  Index is rebuilt at API startup and updated after each publish, in the background.',
      '6  Admin sees acceptance and confidence metrics.',
      'If ai-service is down: suggest returns 503 and the editor keeps working; review and publish never call it.',
    ],
    variant: 'plain', size: 12.5, titleSize: 14, align: 'left', valign: 'top',
  });

  // ---------------- training (bottom)
  const ty = 1160;
  b += group(30, ty, W - 60, 300, 'Offline training pipeline (ai-service/training, run by hand; CI trains on the bundled sample)');
  const sy = ty + 70;
  const steps = [
    ['download_data.py', ['--accept-licence', 'BBC News, 2,225 docs, 5 labels', '→ data/bbc (else data/sample)']],
    ['train.py', ['80/20 stratified split (1780/445)', '5-fold CV: C ∈ {1,10,100} × n-gram {(1,1),(1,2)}', 'sigmoid calibration; threshold from OOF']],
    ['models/', ['classifier.joblib (TF-IDF + LR, C=10)', 'tag_df.joblib · metadata.json', 'version tfidf-lr-cal-2026.12']],
    ['evaluate.py', ['test accuracy 0.9888, macro-F1 0.9884', 'baselines: majority, MultinomialNB, LR, SVM']],
    ['reports/', ['evaluation.md', 'confusion_matrix.png', 'metrics.csv']],
  ];
  const sw = 392, gap = 50;
  steps.forEach(([t, body], i) => {
    const x = 60 + i * (sw + gap);
    b += box(x, sy, sw, 160, { title: t, body, variant: i === 2 || i === 4 ? 'grey' : 'sage', size: 12.5, titleSize: 14.5 });
    if (i < steps.length - 1) F([[x + sw, sy + 80], [x + sw + gap, sy + 80]], null);
  });
  b += label(60 + 2 * (sw + gap) + sw / 2, sy + 205, 'loaded by ai-service at startup', { size: 12.5, fill: C.grey });
  F([[60 + 2 * (sw + gap) + sw / 2, sy + 160], [60 + 2 * (sw + gap) + sw / 2, sy + 190]], null);

  const H = ty + 330;
  const svg = L.doc(W, H, b, {
    title: 'Sonder: AI suggestion and related-articles flow',
    subtitle: 'NestJS is the only caller of the AI service; suggestions are advisory and stored for metrics; the model is trained offline',
  });
  return { name: '09-ai-flow', svg, W };
};
