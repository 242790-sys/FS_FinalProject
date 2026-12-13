// Tiny SVG helper library for the Sonder report diagrams.
// Everything is plain string building; coordinates are in SVG user units.
'use strict';

const C = {
  green: '#17351F', // primary dark green
  green2: '#2F5A3A', // secondary green (lines on green)
  sage: '#B9CBAE', // accent
  sageL: '#E7EFE2', // light sage fill
  sageXL: '#F3F7F0', // extra light sage fill
  ink: '#1F2320', // main text
  grey: '#5F6661', // secondary text
  greyL: '#D5D9D4', // borders
  greyXL: '#F4F5F3', // neutral fill
  white: '#FFFFFF',
  amber: '#8A5A00', // rare emphasis (warnings)
  amberL: '#FBF3E2',
};

const FONT = "'Segoe UI', Arial, sans-serif";
const MONO = "Consolas, 'Courier New', monospace";

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Approximate text width (Segoe UI): per-character factors of the font size.
function textWidth(str, size, { weight = 400, mono = false } = {}) {
  if (mono) return String(str).length * size * 0.55;
  let w = 0;
  for (const ch of String(str)) {
    if ('il.,:;|!\'`'.includes(ch)) w += 0.27;
    else if ('fjrt()[]{}/ '.includes(ch)) w += 0.34;
    else if ('mwMW@%'.includes(ch)) w += 0.85;
    else if (ch >= 'A' && ch <= 'Z') w += 0.64;
    else if (ch >= '0' && ch <= '9') w += 0.55;
    else if ('→←↔·•'.includes(ch)) w += 0.75;
    else w += 0.53;
  }
  return w * size * (weight >= 600 ? 1.06 : 1);
}

function wrap(str, maxW, size, opts) {
  const words = String(str).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (textWidth(t, size, opts) <= maxW || !cur) cur = t;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function text(x, y, str, o = {}) {
  const {
    size = 14,
    weight = 400,
    anchor = 'start',
    fill = C.ink,
    family = FONT,
    italic = false,
    mono = false,
  } = o;
  const fam = mono ? MONO : family;
  return `<text x="${r(x)}" y="${r(y)}" font-family="${fam}" font-size="${size}" font-weight="${weight}"${
    italic ? ' font-style="italic"' : ''
  } text-anchor="${anchor}" fill="${fill}">${esc(str)}</text>`;
}

// Multi-line text block; returns {svg, h}
function lines(x, y, arr, o = {}) {
  const size = o.size || 14;
  const lh = o.lh || Math.round(size * 1.35);
  let out = '';
  arr.forEach((ln, i) => {
    const item = typeof ln === 'string' ? { t: ln } : ln;
    out += text(x, y + i * lh, item.t, { ...o, ...item.o });
  });
  return out;
}

function r(n) {
  return Math.round(n * 10) / 10;
}

function rect(x, y, w, h, o = {}) {
  const {
    fill = C.white,
    stroke = C.greyL,
    sw = 1.5,
    rx = 8,
    dash = null,
  } = o;
  return `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${
    dash ? ` stroke-dasharray="${dash}"` : ''
  }/>`;
}

// Box with a bold title and optional body lines (auto-wrapped).
// variant: 'primary' (dark green header), 'sage', 'plain', 'grey'
function box(x, y, w, h, o = {}) {
  const {
    title,
    body = [],
    variant = 'plain',
    size = 14,
    titleSize = 15,
    align = 'center',
    dash = null,
    sub = null, // small subtitle under title
    bodyMono = false,
    valign = 'middle',
  } = o;
  const styles = {
    primary: { fill: C.green, stroke: C.green, tc: C.white, bc: '#DDE7D7' },
    sage: { fill: C.sageL, stroke: C.sage, tc: C.green, bc: C.ink },
    plain: { fill: C.white, stroke: C.greyL, tc: C.green, bc: C.ink },
    grey: { fill: C.greyXL, stroke: C.greyL, tc: C.ink, bc: C.ink },
    accent: { fill: C.white, stroke: C.green, tc: C.green, bc: C.ink },
  }[variant];
  let out = rect(x, y, w, h, { fill: styles.fill, stroke: styles.stroke, sw: variant === 'accent' ? 2 : 1.5, dash, rx: o.rx ?? 8 });
  const pad = 12;
  const bodyLines = [];
  for (const b of body) {
    if (b === '') bodyLines.push('');
    else bodyLines.push(...wrap(b, w - pad * 2, size, { mono: bodyMono }));
  }
  const tl = title ? wrap(title, w - pad * 2, titleSize, { weight: 700 }) : [];
  const lhT = Math.round(titleSize * 1.3);
  const lhB = Math.round(size * 1.38);
  const subH = sub ? Math.round(size * 1.3) : 0;
  const total = tl.length * lhT + subH + (bodyLines.length ? 6 + bodyLines.length * lhB : 0);
  let cy = valign === 'top' ? y + pad + titleSize * 0.85 : y + (h - total) / 2 + titleSize * 0.85;
  const ax = align === 'center' ? x + w / 2 : x + pad;
  const anchor = align === 'center' ? 'middle' : 'start';
  for (const t of tl) {
    out += text(ax, cy, t, { size: titleSize, weight: 700, anchor, fill: styles.tc });
    cy += lhT;
  }
  if (sub) {
    out += text(ax, cy - lhT + lhT * 0.25 + subH * 0.75, sub, { size: size - 1, anchor, fill: variant === 'primary' ? '#C9D8C2' : C.grey, italic: true });
    cy += subH;
  }
  if (bodyLines.length) {
    cy += 6 - lhT + lhB - (tl.length ? 0 : -lhT + lhB);
    if (!tl.length) cy = (valign === 'top' ? y + pad : y + (h - total) / 2) + size * 0.85;
    for (const b of bodyLines) {
      out += text(ax, cy, b, { size, anchor, fill: styles.bc, mono: bodyMono });
      cy += lhB;
    }
  }
  return out;
}

// Height a box needs for given content
function boxHeight(w, o = {}) {
  const { title, body = [], size = 14, titleSize = 15, sub = null, bodyMono = false } = o;
  const pad = 12;
  let n = 0;
  for (const b of body) n += b === '' ? 1 : wrap(b, w - pad * 2, size, { mono: bodyMono }).length;
  const tl = title ? wrap(title, w - pad * 2, titleSize, { weight: 700 }).length : 0;
  return pad * 2 + tl * Math.round(titleSize * 1.3) + (sub ? Math.round(size * 1.3) : 0) + (n ? 6 + n * Math.round(size * 1.38) : 0);
}

// Label with white background (for arrows)
function label(x, y, str, o = {}) {
  const { size = 13, anchor = 'middle', fill = C.ink, bg = C.white, weight = 400, italic = false, pad = 4 } = o;
  const arr = Array.isArray(str) ? str : [str];
  const lh = Math.round(size * 1.3);
  const w = Math.max(...arr.map((s) => textWidth(s, size, { weight }))) + pad * 2;
  const h = arr.length * lh + pad;
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  let out = bg ? `<rect x="${r(x0)}" y="${r(y - h / 2)}" width="${r(w)}" height="${r(h)}" rx="3" fill="${bg}" opacity="0.95"/>` : '';
  arr.forEach((s, i) => {
    out += text(anchor === 'middle' ? x : anchor === 'end' ? x - pad : x + pad, y - h / 2 + pad / 2 + lh * (i + 0.78), s, { size, anchor, fill, weight, italic });
  });
  return out;
}

// Poly-line arrow. pts = [[x,y],...]. end: 'arrow'|'open'|'none'; start likewise.
function arrow(pts, o = {}) {
  const { color = C.green, sw = 1.8, dash = null, end = 'arrow', start = 'none', round = 6 } = o;
  const d = roundedPath(pts, round);
  const mk = (k) => (k === 'arrow' ? `url(#ah-${colorKey(color)})` : k === 'open' ? `url(#ao-${colorKey(color)})` : k === 'diamond' ? `url(#ad-${colorKey(color)})` : k === 'tri' ? `url(#at-${colorKey(color)})` : null);
  const me = mk(end);
  const ms = mk(start);
  usedColors.add(color);
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''}${me ? ` marker-end="${me}"` : ''}${
    ms ? ` marker-start="${ms.replace('#a', '#s')}"` : ''
  } stroke-linejoin="round"/>`;
}

function roundedPath(pts, rad) {
  if (pts.length < 3 || !rad) return 'M' + pts.map((p) => `${r(p[0])} ${r(p[1])}`).join(' L');
  let d = `M${r(pts[0][0])} ${r(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const l1 = Math.hypot(x1 - x0, y1 - y0);
    const l2 = Math.hypot(x2 - x1, y2 - y1);
    const rr = Math.min(rad, l1 / 2, l2 / 2);
    const ax = x1 - ((x1 - x0) / l1) * rr;
    const ay = y1 - ((y1 - y0) / l1) * rr;
    const bx = x1 + ((x2 - x1) / l2) * rr;
    const by = y1 + ((y2 - y1) / l2) * rr;
    d += ` L${r(ax)} ${r(ay)} Q${r(x1)} ${r(y1)} ${r(bx)} ${r(by)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L${r(last[0])} ${r(last[1])}`;
  return d;
}

const usedColors = new Set();
function colorKey(c) {
  return c.replace('#', '');
}

function markers() {
  let out = '';
  const all = new Set([...usedColors, C.green, C.grey, C.ink]);
  for (const c of all) {
    const k = colorKey(c);
    // filled arrowhead (end)
    out += `<marker id="ah-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 z" fill="${c}"/></marker>`;
    out += `<marker id="sh-${k}" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 z" fill="${c}"/></marker>`;
    // open arrowhead (async / return)
    out += `<marker id="ao-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="11" markerHeight="11" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10" fill="none" stroke="${c}" stroke-width="1.6"/></marker>`;
    out += `<marker id="so-${k}" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="11" markerHeight="11" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10" fill="none" stroke="${c}" stroke-width="1.6"/></marker>`;
    // hollow triangle (UML generalisation)
    out += `<marker id="at-${k}" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="16" markerHeight="16" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L12 6 L0 12 z" fill="#fff" stroke="${c}" stroke-width="1.4"/></marker>`;
  }
  return out;
}

function doc(W, H, body, { title = '', subtitle = '' } = {}) {
  let head = '';
  if (title) {
    head += text(32, 44, title, { size: 24, weight: 700, fill: C.green });
    if (subtitle) head += text(32, 70, subtitle, { size: 14, fill: C.grey });
    head += `<line x1="32" y1="${subtitle ? 84 : 58}" x2="${W - 32}" y2="${subtitle ? 84 : 58}" stroke="${C.sage}" stroke-width="2"/>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>${markers()}</defs>
<rect width="${W}" height="${H}" fill="#FFFFFF"/>
${head}
${body}
</svg>
`;
}

// Section/group container with a tab label
function group(x, y, w, h, title, o = {}) {
  const { fill = C.sageXL, stroke = C.sage, dash = null, size = 14, tc = C.green } = o;
  const tw = textWidth(title, size, { weight: 700 }) + 20;
  return (
    rect(x, y, w, h, { fill, stroke, sw: 1.5, rx: 10, dash }) +
    `<rect x="${r(x + 14)}" y="${r(y - 12)}" width="${r(tw)}" height="24" rx="5" fill="${C.white}" stroke="${stroke}" stroke-width="1.5"/>` +
    text(x + 14 + tw / 2, y + 5, title, { size, weight: 700, anchor: 'middle', fill: tc })
  );
}

// Database cylinder
function cylinder(x, y, w, h, title, body = [], o = {}) {
  const { fill = C.sageL, stroke = C.green, size = 13 } = o;
  const ry = 10;
  let out = `<path d="M${x} ${y + ry} A${w / 2} ${ry} 0 0 1 ${x + w} ${y + ry} L${x + w} ${y + h - ry} A${w / 2} ${ry} 0 0 1 ${x} ${y + h - ry} Z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>`;
  out += `<path d="M${x} ${y + ry} A${w / 2} ${ry} 0 0 0 ${x + w} ${y + ry}" fill="none" stroke="${stroke}" stroke-width="1.6"/>`;
  const lh = Math.round(size * 1.35);
  const tot = 18 + body.length * lh;
  let cy = y + ry + (h - ry - tot) / 2 + 14;
  out += text(x + w / 2, cy, title, { size: 15, weight: 700, anchor: 'middle', fill: C.green });
  cy += 20;
  for (const b of body) {
    out += text(x + w / 2, cy, b, { size, anchor: 'middle' });
    cy += lh;
  }
  return out;
}

// Stick figure actor (UML)
function actor(cx, y, name, o = {}) {
  const { color = C.green, size = 14, note = null } = o;
  const s = color;
  let out = `<g stroke="${s}" stroke-width="2" fill="none">`;
  out += `<circle cx="${cx}" cy="${y + 10}" r="10" fill="#fff"/>`;
  out += `<line x1="${cx}" y1="${y + 20}" x2="${cx}" y2="${y + 46}"/>`;
  out += `<line x1="${cx - 16}" y1="${y + 29}" x2="${cx + 16}" y2="${y + 29}"/>`;
  out += `<line x1="${cx}" y1="${y + 46}" x2="${cx - 13}" y2="${y + 66}"/>`;
  out += `<line x1="${cx}" y1="${y + 46}" x2="${cx + 13}" y2="${y + 66}"/>`;
  out += `</g>`;
  out += text(cx, y + 86, name, { size: size + 1, weight: 700, anchor: 'middle', fill: C.green });
  if (note) out += text(cx, y + 104, note, { size: size - 2, anchor: 'middle', fill: C.grey, italic: true });
  return out;
}

// Ellipse use case
function usecase(cx, cy, w, h, str, o = {}) {
  const { size = 13.5, fill = C.white, stroke = C.green, weight = 400 } = o;
  const ls = wrap(str, w - 30, size, { weight });
  const lh = Math.round(size * 1.25);
  let out = `<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
  const y0 = cy - ((ls.length - 1) * lh) / 2 + size * 0.35;
  ls.forEach((l, i) => (out += text(cx, y0 + i * lh, l, { size, anchor: 'middle', weight })));
  return out;
}

function legend(x, y, items, o = {}) {
  // items: [{kind:'box'|'line'|'dash', label, fill, stroke}]
  const { size = 13, title = 'Legend' } = o;
  let out = text(x, y, title, { size: size + 1, weight: 700, fill: C.green });
  let cy = y + 22;
  for (const it of items) {
    if (it.kind === 'box') out += rect(x, cy - 11, 26, 16, { fill: it.fill || C.white, stroke: it.stroke || C.greyL, rx: 3, dash: it.dash });
    else if (it.kind === 'line') out += arrow([[x, cy - 3], [x + 26, cy - 3]], { color: it.stroke || C.green, dash: it.dash, end: it.end || 'arrow' });
    out += text(x + 36, cy + 2, it.label, { size });
    cy += 22;
  }
  return out;
}

module.exports = { C, FONT, MONO, esc, textWidth, wrap, text, lines, rect, box, boxHeight, label, arrow, doc, group, cylinder, actor, usecase, legend, markers };
