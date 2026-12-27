// Draws every card (light + dark) into profile/cards/ and writes README.md
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const here = new URL('./', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', here)));
const fontFile = (w) => readFile(new URL(`node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`, here));
const FONT = { 400: await fontFile(400), 700: await fontFile(700) };

const THEMES = {
  light: {
    card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', dim: '#7A5E5A', accent: '#E1141A',
    lv: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    face: ['#4A0508', '#7A090E', '#AE0E14', '#E1141A', '#EE665F', '#F5A299', '#F9CDC5'],
  },
  dark: {
    card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', dim: '#A98F8B', accent: '#FF5A5E',
    lv: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    face: ['#430B0F', '#6A0E13', '#9A1218', '#E1141A', '#FF5A5E', '#FFB0A8', '#FFE3DC'],
  },
};

// ---------- small helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n1 = (v) => +v.toFixed(1);
const n2 = (v) => +v.toFixed(2);
function rng(seed) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// One small rounded square: a square path whose round stroke makes the corners
const sq = (x, y, s, r) => `M${n1(x + r)} ${n1(y + r)}h${n1(s - 2 * r)}v${n1(s - 2 * r)}h${n1(2 * r - s)}z`;
const squares = (d, color, r, extra = '') => d && `<path d="${d}" fill="${color}" stroke="${color}" stroke-width="${2 * r}" stroke-linejoin="round"${extra}/>`;
const wrap = (s, max) => s.split(' ').reduce((l, w) => { const c = l[l.length - 1]; if (c && (c + ' ' + w).length <= max) l[l.length - 1] = c + ' ' + w; else l.push(w); return l; }, []);
const fit = (s, max) => (s.length > max ? s.slice(0, max - 3).trimEnd() + '...' : s);

// ---------- card: collects text, fonts and keyframes ----------
class Card {
  constructor(name, w, h, t, T, label) { Object.assign(this, { name, w, h, t, T, label, body: '', defs: '', chars: { 400: '', 700: '' }, kf: new Map() }); }
  add(s) { this.body += s; return this; }
  text(x, y, s, { size = 22, fill = this.t.text, bold = false, anchor = 'start', cls = '' } = {}) {
    this.chars[bold ? 700 : 400] += s;
    return `<text x="${n1(x)}" y="${n1(y)}" font-size="${size}" fill="${fill}"${bold ? ' font-weight="700"' : ''}${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${cls ? ` class="${cls}"` : ''}>${esc(s)}</text>`;
  }
  // Build at `at` seconds, hold, clear near the end of the loop. The un-animated state is the finished card.
  anim(kind, at, dur = 0.35) {
    at = Math.round(at * 20) / 20;
    const id = `${kind}${Math.round(at * 100)}_${Math.round(dur * 100)}`;
    if (!this.kf.has(id)) {
      const p = (s) => n2((s / this.T) * 100) + '%';
      const from = { pop: 'scale(.2)', fade: '', up: 'translateY(14px)', drop: 'translateY(-70px)', flip: 'scaleX(0)', growY: 'scaleY(0)' }[kind];
      const to = { pop: 'scale(1)', fade: '', up: 'none', drop: 'none', flip: 'scaleX(1)', growY: 'scaleY(1)' }[kind];
      const off = `opacity:0${from && `;transform:${from}`}`, on = `opacity:1${to && `;transform:${to}`}`;
      const grow = kind === 'growY';
      this.kf.set(id, `@keyframes ${id}{0%,${p(at)}{${grow ? `opacity:1;transform:${from}` : off}}${p(at + dur)},${p(this.T - 0.9)}{${on}}${p(this.T - 0.45)},to{opacity:0;transform:${to || 'none'}}}.${id}{animation:${id} ${this.T}s ${grow ? 'linear' : 'ease-out'} infinite${kind === 'pop' || kind === 'flip' ? ';transform-box:fill-box;transform-origin:center' : grow ? ';transform-box:fill-box;transform-origin:top' : ''}}`);
    }
    return id;
  }
  custom(id, frames, extra = '') { this.kf.set(id, `@keyframes ${id}{${frames}}.${id}{animation:${id} ${this.T}s linear infinite${extra}}`); return id; }
  title(s, note, x = 38, y = 48) {
    this.add(squares(sq(x, y - 14, 14, 3), this.t.accent, 3) + this.text(x + 26, y, s, { bold: true, size: 22 }));
    if (note) this.add(this.text(x + 26 + (s.length + 1) * 13.2, y, note, { fill: this.t.dim, size: 20 }));
  }
  sample() { this.add(this.text(this.w - 34, 47, 'Sample data', { fill: this.t.dim, size: 18, anchor: 'end' })); }
  async save(theme) {
    let faces = '';
    for (const w of [400, 700]) if (this.chars[w]) {
      const b = await subsetFont(FONT[w], [...new Set(this.chars[w])].join(''), { targetFormat: 'woff2' });
      faces += `@font-face{font-family:JBM;font-weight:${w};src:url(data:font/woff2;base64,${b.toString('base64')}) format("woff2")}`;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" role="img" aria-label="${esc(this.label)}"><title>${esc(this.label)}</title><style>${faces}text{font-family:JBM,ui-monospace,Menlo,Consolas,monospace;white-space:pre}@media (prefers-reduced-motion:no-preference){${[...this.kf.values()].join('')}}</style>${this.defs ? `<defs>${this.defs}</defs>` : ''}<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="18" fill="${this.t.card}" stroke="${this.t.border}" stroke-width="2"/>${this.body}</svg>`;
    await writeFile(new URL(`cards/${this.name}-${theme}.svg`, here), svg);
  }
}

// ---------- 5x7 pixel font ----------
const PX = { A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01111 10000 10000 10000 10000 10000 01111', D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000', G: '01111 10000 10000 10011 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '11111 00100 00100 00100 00100 00100 11111', J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111', M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10101 10011 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001', S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 11011 10001', X: '10001 10001 01010 00100 01010 10001 10001', Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111', ' ': '00000 00000 00000 00000 00000 00000 00000' };

// ---------- photo -> 80x80 shades (-1 = background) ----------
const GRID = 80, SHADES = 18;
async function portrait() {
  const N = GRID, K = 6, M = N * K;
  const img = sharp(await readFile(new URL('avatar.jpg', here))).rotate().toColourspace('srgb').removeAlpha().resize(M, M, { fit: 'cover' });
  const px = await img.clone().raw().toBuffer(), soft = await img.clone().blur(1.2).raw().toBuffer();
  const L = (p, i) => 0.299 * p[i * 3] + 0.587 * p[i * 3 + 1] + 0.114 * p[i * 3 + 2];
  // Background: flood in from the top and side edges over light, grey-ish pixels
  const isBg = (i) => { const c = [soft[i * 3], soft[i * 3 + 1], soft[i * 3 + 2]], hi = Math.max(...c); return L(soft, i) > 160 && (hi - Math.min(...c)) / hi < 0.17; };
  const bg = new Uint8Array(M * M), q = [];
  for (let k = 0; k < M; k++) q.push(k, k * M, k * M + M - 1);
  while (q.length) {
    const i = q.pop(); if (bg[i] || !isBg(i)) continue; bg[i] = 1;
    const x = i % M;
    if (x) q.push(i - 1); if (x < M - 1) q.push(i + 1); if (i >= M) q.push(i - M); if (i < M * M - M) q.push(i + M);
  }
  let on = new Uint8Array(N * N); const lum = new Float64Array(N * N), warm = new Uint8Array(N * N), pink = new Float64Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let n = 0, l = 0, r = 0, g = 0, b = 0;
    for (let v = 0; v < K; v++) for (let u = 0; u < K; u++) { const i = (y * K + v) * M + x * K + u; if (!bg[i]) { n++; l += L(px, i); r += px[i * 3]; g += px[i * 3 + 1]; b += px[i * 3 + 2]; } }
    const j = y * N + x; on[j] = n > K * K * 0.5; lum[j] = n ? l / n : 0; warm[j] = r && (r - b) / r > 0.3 ? 1 : 0; pink[j] = (r - g) / (r - b || 1);
  }
  const near = (m, j, R, val) => { const x = j % N, y = (j / N) | 0; for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) { const a = x + u, b = y + v; if (u * u + v * v <= R * R + 1 && a >= 0 && b >= 0 && a < N && b < N && !!m[b * N + a] === val) return true; } return false; };
  // Close small dents in the outline, drop thin wisps, then keep only the person (largest piece)
  const grow = (m, R) => m.map((_, j) => (near(m, j, R, true) ? 1 : 0)), shrink = (m, R) => m.map((_, j) => (near(m, j, R, false) ? 0 : 1));
  on = grow(shrink(shrink(grow(on, 3), 3), 1), 1);
  const seen = new Uint8Array(N * N); let best = [];
  for (let s = 0; s < N * N; s++) if (on[s] && !seen[s]) {
    const part = [], st = [s]; seen[s] = 1;
    while (st.length) { const j = st.pop(), x = j % N; part.push(j); for (const k of [x ? j - 1 : -1, x < N - 1 ? j + 1 : -1, j - N, j + N]) if (k >= 0 && k < N * N && on[k] && !seen[k]) { seen[k] = 1; st.push(k); } }
    if (part.length > best.length) best = part;
  }
  on.fill(0); for (const j of best) on[j] = 1;
  // Wall light bleeds into hair and shirt edges: near the outline, use the dark tone from just inside
  const deep = shrink(on, 3), fixed = lum.slice();
  for (const j of best) if (!deep[j] && !warm[j]) {
    const x = j % N, y = (j / N) | 0; let sum = 0, w = 0;
    for (let v = -5; v <= 5; v++) for (let u = -5; u <= 5; u++) { const a = x + u, b = y + v, k = b * N + a; if (a < 0 || b < 0 || a >= N || b >= N || !deep[k] || warm[k]) continue; const g = 1 / (1 + u * u + v * v); sum += lum[k] * g; w += g; }
    fixed[j] = Math.min(lum[j] || 60, w ? sum / w : 60);
  }
  // Even out shadows on the skin (cheek, upper lip), but keep eyes, brows and lips strong
  for (const j of best) if (warm[j] && lum[j] > 50) {
    const x = j % N, y = (j / N) | 0; let sum = 0, w = 0;
    for (let v = -14; v <= 14; v++) for (let u = -14; u <= 14; u++) { const a = x + u, b = y + v, k = b * N + a; if (a < 0 || b < 0 || a >= N || b >= N || !warm[k] || !on[k] || lum[k] < 80) continue; const g = Math.exp(-(u * u + v * v) / 90); sum += lum[k] * g; w += g; }
    if (!w) continue;
    const m = sum / w, d = lum[j] / m - 1, lip = Math.max(0, Math.min(1, (pink[j] - 0.8) / 0.12)), dark = Math.max(0, Math.min(1, (85 - lum[j]) / 30));
    const keep = d < 0 ? 0.4 + 0.6 * Math.max(lip, dark) : 1;
    fixed[j] = (m * 0.35 + 165 * 0.65) * (1 + d * keep - lip * 0.22);
  }
  const all = best.map((j) => fixed[j]).sort((a, b) => a - b), lo = all[(all.length * 0.03) | 0], hi = all[(all.length * 0.98) | 0];
  return Array.from(fixed, (l, j) => (on[j] ? Math.round(Math.pow(Math.max(0, Math.min(1, (l - lo) / (hi - lo))), 0.85) * (SHADES - 1)) : -1));
}
function ramp(stops, v) {
  const p = v * (stops.length - 1), i = Math.min(Math.floor(p), stops.length - 2), h = (c, k) => parseInt(c.slice(1 + k * 2, 3 + k * 2), 16);
  return '#' + [0, 1, 2].map((k) => Math.round(h(stops[i], k) + (h(stops[i + 1], k) - h(stops[i], k)) * (p - i)).toString(16).padStart(2, '0')).join('');
}

// ---------- data ----------
const dataFile = new URL('data/github.json', here);
const isSample = !existsSync(dataFile);
function sampleData() {
  const r = rng(7), days = [], end = new Date(), start = new Date(end);
  start.setUTCDate(end.getUTCDate() - 364); start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const k = days.length, on = (k > 200 && k < 224) || r() > 0.5;
    days.push({ date: d.toISOString().slice(0, 10), weekday: d.getUTCDay(), count: on ? 1 + Math.floor(r() * r() * 10) : 0 });
  }
  return { commits: 240, prs: 12, issues: 8, stars: 5, repos: 14, total: days.reduce((a, d) => a + d.count, 0), days,
    languages: [{ name: 'JavaScript', color: '#f1e05a', size: 52 }, { name: 'HTML', color: '#e34c26', size: 21 }, { name: 'CSS', color: '#663399', size: 17 }, { name: 'Python', color: '#3572A5', size: 10 }] };
}
const gh = isSample ? sampleData() : JSON.parse(await readFile(dataFile));

function streaks(days) {
  let best = { len: 0, a: 0, b: -1 }, run = 0;
  days.forEach((d, i) => { run = d.count ? run + 1 : 0; if (run > best.len) best = { len: run, a: i - run + 1, b: i }; });
  let e = days.length - 1; if (e >= 0 && !days[e].count) e--; // today may not have a commit yet
  let s = e; while (s >= 0 && days[s].count) s--;
  return { best, cur: { len: e - s, a: s + 1, b: e } };
}
const nice = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// ---------- logos ----------
const ALIAS = { html: 'siHtml5', html5: 'siHtml5', css: 'siCss', css3: 'siCss', js: 'siJavascript', 'node.js': 'siNodedotjs', node: 'siNodedotjs', 'next.js': 'siNextdotjs', 'express.js': 'siExpress', 'three.js': 'siThreedotjs', 'vue.js': 'siVuedotjs', tailwind: 'siTailwindcss', postgres: 'siPostgresql', 'c++': 'siCplusplus' };
const LINE = {
  linkedin: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16', email: 'M3 6h18v12H3zM3 7l9 7 9-7',
  java: 'M5 10h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 11h2a2 2 0 0 1 0 4h-2M9 3v4M12 3v4', default: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 5l-4 14',
};
function lumHex(h) { const v = [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }
function logo(name, x, y, size, t, tint) {
  const k = name.toLowerCase(), ic = icons[ALIAS[k] ?? 'si' + k.replace(/[^a-z0-9]/g, '').replace(/^./, (c) => c.toUpperCase())];
  const g = `transform="translate(${n1(x)} ${n1(y)}) scale(${n2(size / 24)})"`;
  if (!ic) return `<path ${g} d="${LINE[k] ?? LINE.default}" fill="none" stroke="${tint ?? t.accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  const [a, b] = [lumHex('#' + ic.hex), lumHex(t.card)].sort((p, q) => q - p);
  return `<path ${g} d="${ic.path}" fill="${tint ?? ((a + 0.05) / (b + 0.05) < 2 ? t.text : '#' + ic.hex)}"/>`;
}

// ---------- the cards ----------
const face = await portrait();
const links = Object.entries(cfg.links).filter(([, v]) => v);
const LINK_NAME = { instagram: 'Instagram', github: 'GitHub', linkedin: 'LinkedIn', email: 'Email' };

function header(t) {
  const c = new Card('header', 1280, 420, t, 13, `${cfg.name}, ${cfg.role}, ${cfg.location}`);
  // portrait, drawn in grid units and scaled up
  const N = GRID, p = 352 / N, R = rng(3), groups = new Map();
  const cell = (x, y) => `M${x} ${y}h.6v.6h-.6z`;
  face.forEach((lv, i) => {
    if (lv < 0) return;
    const x = i % N, y = (i / N) | 0, at = Math.round((0.2 + (x + y) * 0.011 + R() * 0.5) * 10) / 10;
    if (!groups.has(at)) groups.set(at, {});
    groups.get(at)[lv] = (groups.get(at)[lv] ?? '') + cell(x, y);
  });
  const paint = (d, col) => `<path d="${d}" fill="${col}" stroke="${col}"/>`;
  const empties = `<pattern id="e" width="1" height="1" patternUnits="userSpaceOnUse"><rect width=".86" height=".86" rx=".15" fill="${t.lv[0]}"/></pattern>`;
  c.add(`<g transform="translate(34 34) scale(${p})" stroke-width=".26" stroke-linejoin="round"><rect width="${N}" height="${N}" fill="url(#e)"/><g transform="translate(.13 .13)">`);
  for (const [at, by] of groups) c.add(`<g class="${c.anim('fade', at, 0.3)}">${Object.entries(by).map(([lv, d]) => paint(d, ramp(t.face, lv / (SHADES - 1)))).join('')}</g>`);
  c.add('</g></g>');
  // name
  const name = cfg.name.toUpperCase().slice(0, 8), cols = Math.max(name.length * 6 - 1 + 4, 35), rows = 11;
  const gx = 430, gw = 812, q = gw / cols, qs = q * 0.82, qr = q * 0.16, gy = 142 - (rows * q) / 2 + 20;
  const x0 = Math.floor((cols - (name.length * 6 - 1)) / 2), lit = new Set();
  [...name].forEach((ch, k) => (PX[ch] ?? PX[' ']).split(' ').forEach((row, y) => [...row].forEach((b, x) => { if (b === '1') lit.add(`${x0 + k * 6 + x},${y + 2}`); })));
  let base = '', noise = ['', '', '', ''], cells = '', letters = '';
  for (let x = 0; x < cols; x++) {
    let col = '';
    for (let y = 0; y < rows; y++) {
      const d = sq(gx + x * q, gy + y * q, qs, qr); base += d;
      if (R() > 0.45) noise[(R() * 4) | 0] += d;
      if (lit.has(`${x},${y}`)) { cells += d; col += squares(d, t.lv[3], qr, ` class="${c.anim('pop', 1.4 + x * 0.045 + (y % 3) * 0.05)}"`); }
    }
    letters += col;
  }
  c.add(squares(base, t.lv[0], qr));
  const pc = (v) => n2((v / c.T) * 100) + '%';
  c.custom('noise', `0%{opacity:0}${pc(0.6)},${pc(1.4)}{opacity:.75}${pc(3.4)},to{opacity:0}`);
  c.add(`<g class="noise" opacity="0">${noise.map((d, i) => squares(d, t.lv[Math.min(i + 1, 3)], qr)).join('')}</g>`).add(letters);
  c.defs = empties + `<linearGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="n"><path d="${cells}"/></clipPath>`;
  c.custom('sweep', `0%,${pc(4)}{transform:translateX(0)}${pc(5.8)},to{transform:translateX(${gw + 220}px)}`);
  c.add(`<g clip-path="url(#n)"><rect class="sweep" x="${gx - 200}" y="${n1(gy)}" width="180" height="${n1(rows * q)}" fill="url(#g)"/></g>`);
  const ty = gy + rows * q + 50, size = Math.min(28, Math.floor(gw / (cfg.role.length * 0.6)));
  c.add(c.text(gx, ty, cfg.role, { size, bold: true, cls: c.anim('up', 3.4) }));
  c.add(`<g class="${c.anim('up', 3.7)}">${squares(sq(gx, ty + 25, 13, 3), t.accent, 3)}${c.text(gx + 24, ty + 38, cfg.location, { size: 22, fill: t.dim })}</g>`);
  return c;
}

function about(t) {
  const L = cfg.about, rh = 50, c = new Card('about', 1280, 92 + L.length * rh, t, 12, `About: ${L.map((l) => l.text).join('; ')}`);
  c.title('about', 'git log --graph');
  const y0 = 104, step = 0.55;
  if (L.length > 1) c.add(`<rect class="${c.anim('growY', 0.4, step * (L.length - 1))}" x="47" y="${y0 - 7}" width="4" height="${(L.length - 1) * rh}" fill="${t.lv[2]}"/>`);
  L.forEach((l, i) => {
    const y = y0 + i * rh, at = 0.35 + i * step, hash = createHash('sha1').update(l.text).digest('hex').slice(0, 7);
    const head = i === 0 ? '(HEAD -> main) ' : '', mx = 76 + 8 * 13.2 + head.length * 13.2, room = Math.floor((1242 - mx) / 13.2) - l.when.length - 2;
    if (l.text.length > room) console.warn(`About line ${i + 1} is too long and was cut: "${l.text}"`);
    c.add(`<g class="${c.anim('pop', at)}">${squares(sq(40, y - 16, 18, 4), i ? t.lv[3] : t.accent, 4)}</g>`);
    c.add(`<g class="${c.anim('up', at + 0.1)}">${c.text(76, y, hash, { fill: t.dim })}${head && c.text(76 + 8 * 13.2, y, head.trim(), { fill: t.accent, bold: true })}${c.text(mx, y, fit(l.text, room))}${c.text(1242, y, l.when, { fill: t.dim, anchor: 'end', size: 20 })}</g>`);
  });
  return c;
}

function stack(t) {
  const S = cfg.stack.slice(0, 16), rows = Math.ceil(S.length / 8), W = 140, H = 132, g = 12;
  const c = new Card('stack', 1280, 72 + rows * (H + g) + 20, t, 11, `Stack: ${S.join(', ')}`);
  c.title('stack', 'tools I build with');
  S.forEach((name, i) => {
    const x = 38 + (i % 8) * (W + g), y = 74 + Math.floor(i / 8) * (H + g);
    c.add(`<g class="${c.anim('flip', 0.4 + i * 0.16, 0.45)}"><rect x="${x}" y="${y}" width="${W}" height="${H}" rx="14" fill="${t.lv[0]}"/>${logo(name, x + W / 2 - 24, y + 24, 48, t)}${c.text(x + W / 2, y + 108, name, { size: Math.min(19, Math.floor(126 / (name.length * 0.6))), anchor: 'middle' })}</g>`);
  });
  return c;
}

function stats(t) {
  const c = new Card('stats', 630, 390, t, 11, `Stats: ${gh.commits} commits, ${gh.prs} pull requests, ${gh.issues} issues, ${gh.stars} stars, ${gh.repos} repos`);
  c.title('stats'); if (isSample) c.sample();
  const V = [['commits', gh.commits], ['PRs', gh.prs], ['issues', gh.issues], ['stars', gh.stars], ['repos', gh.repos]];
  const top = Math.log10(Math.max(10, ...V.map((v) => v[1])) + 1), bh = 24, bw = 84, base = 330;
  V.forEach(([label, v], i) => {
    const cx = 82 + i * 116.5, k = v ? Math.max(1, Math.round((Math.log10(v + 1) / top) * 8)) : 0;
    for (let j = 0; j < Math.max(k, 1); j++) c.add(`<rect class="${c.anim('drop', 0.3 + i * 0.25 + j * 0.14, 0.3)}" x="${n1(cx - bw / 2)}" y="${base - (j + 1) * bh}" width="${bw}" height="${bh - 4}" rx="5" fill="${k ? t.lv[Math.min(4, 1 + Math.floor((j / 8) * 4))] : t.lv[0]}"/>`);
    c.add(c.text(cx, base - Math.max(k, 1) * bh - 12, v.toLocaleString('en-US'), { size: 26, bold: true, anchor: 'middle', cls: c.anim('fade', 0.6 + i * 0.25 + k * 0.14) }));
    c.add(c.text(cx, 362, label, { size: 20, fill: t.dim, anchor: 'middle' }));
  });
  return c;
}

function languages(t) {
  const all = gh.languages.reduce((a, l) => a + l.size, 0);
  let L = gh.languages.slice(0, 6).map((l) => ({ ...l, pct: (l.size / (all || 1)) * 100 }));
  const rest = 100 - L.reduce((a, l) => a + l.pct, 0);
  if (all && rest > 0.5) { if (L.length === 6) L.pop(); L.push({ name: 'Other', color: '#8b8b8b', pct: 100 - L.reduce((a, l) => a + l.pct, 0) }); }
  // whole squares that always add up to 100
  L.forEach((l) => (l.n = Math.floor(l.pct)));
  let left = all ? 100 - L.reduce((a, l) => a + l.n, 0) : 0;
  [...L].sort((a, b) => b.pct % 1 - a.pct % 1).forEach((l) => { if (left > 0) { l.n++; left--; } });
  const c = new Card('languages', 630, 390, t, 12, `Languages: ${L.map((l) => `${l.name} ${l.n}%`).join(', ') || 'no public code yet'}`);
  c.title('languages'); if (isSample) c.sample();
  const p = 28, X = 38, Y = 78, order = L.flatMap((l) => Array(l.n).fill(l));
  for (let i = 0; i < 100; i++) {
    const d = sq(X + (i % 10) * p, Y + Math.floor(i / 10) * p, 23, 5);
    c.add(squares(d, t.lv[0], 5));
    if (order[i]) c.add(squares(d, order[i].color ?? '#8b8b8b', 5, ` class="${c.anim('pop', 0.3 + i * 0.035, 0.3)}"`));
  }
  let seen = 0;
  L.forEach((l, i) => {
    const y = 104 + i * 44, at = 0.3 + seen * 0.035; seen += l.n;
    c.add(`<g class="${c.anim('up', at)}">${squares(sq(350, y - 15, 16, 4), l.color ?? '#8b8b8b', 4)}${c.text(378, y, fit(l.name, 13), { size: 20 })}${c.text(596, y, `${l.n || '<1'}%`, { size: 20, fill: t.dim, anchor: 'end' })}</g>`);
  });
  if (!L.length) c.add(c.text(350, 104, 'no public code yet', { size: 19, fill: t.dim }));
  return c;
}

function streak(t) {
  const { best, cur } = streaks(gh.days), D = gh.days;
  const c = new Card('streak', 1280, 300, t, 14, `${gh.total} contributions in the last year, current streak ${cur.len} days, longest streak ${best.len} days`);
  c.title('streak', 'last 12 months'); if (isSample) c.sample();
  const p = 16.6, s = 13.4, X = 38, Y = 112, max = Math.max(1, ...D.map((d) => d.count)), cols = new Map(), marks = [];
  let col = 0, lastM = '', months = '', gridD = '', lastLabel = -9;
  D.forEach((d, i) => {
    if (i && d.weekday === 0) col++;
    const pos = sq(X + col * p, Y + d.weekday * p, s, 3); gridD += pos;
    const lv = d.count ? Math.min(4, 1 + Math.floor((d.count / max) * 3.99)) : 0;
    if (lv) { if (!cols.has(col)) cols.set(col, {}); cols.get(col)[lv] = (cols.get(col)[lv] ?? '') + pos; }
    const m = d.date.slice(0, 7);
    if (m !== lastM && d.weekday === 0) { if (col - lastLabel > 2 && col < 51) { months += c.text(X + col * p, 98, nice(d.date).split(' ')[1], { size: 17, fill: t.dim }); lastLabel = col; } lastM = m; }
    if (best.len > 1 && i >= best.a && i <= best.b) marks.push([X + col * p, Y + d.weekday * p]);
  });
  c.add(months + squares(gridD, t.lv[0], 3));
  for (const [k, by] of cols) c.add(`<g class="${c.anim('fade', 0.2 + k * 0.035, 0.3)}">${Object.entries(by).map(([lv, d]) => squares(d, t.lv[lv], 3)).join('')}</g>`);
  const step = Math.min(0.12, 4 / (marks.length || 1));
  marks.forEach(([x, y], i) => c.add(`<rect class="${c.anim('pop', 2.6 + i * step, 0.25)}" x="${n1(x)}" y="${n1(y)}" width="${s}" height="${s}" rx="3.5" fill="${t.lv[4]}" stroke="${t.text}" stroke-width="2"/>`));
  const span = (r) => (r.len === 1 ? nice(D[r.b].date) : r.len ? `${nice(D[r.a].date)} - ${nice(D[r.b].date)}` : 'none yet');
  [['contributions', gh.total, '', 0.4], ['current streak', cur.len, span(cur), 1], ['longest streak', best.len, span(best), 2.6]].forEach(([label, v, sub, at], i) => {
    const y = 104 + i * 66;
    c.add(`<g class="${c.anim('up', at)}">${c.text(1060, y + 12, v.toLocaleString('en-US'), { size: 34, bold: true, fill: i === 2 ? t.accent : t.text, anchor: 'end' })}${c.text(1078, y, label, { size: 18 })}${sub && c.text(1078, y + 23, sub, { size: 16, fill: t.dim })}</g>`);
  });
  return c;
}

function projectsHead(t) {
  const c = new Card('projects', 1280, 78, t, 12, 'Projects');
  c.title('projects', 'click a card to open it');
  for (let i = 0; i < 12; i++) c.add(squares(sq(1030 + i * 18, 32, 14, 3), t.lv[1 + (i % 4)], 3, ` class="${c.anim('pop', 0.3 + i * 0.08)}"`));
  return c;
}

const LANG_COLOR = { JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', HTML: '#e34c26', CSS: '#663399', Java: '#b07219', PHP: '#4F5D95', 'C++': '#f34b7d', C: '#555555', Dart: '#00B4AB', Kotlin: '#A97BFF' };
const project = (p, i) => (t) => {
  const c = new Card(`project-${i + 1}`, 630, 236, t, 12, `${p.name}: ${p.description}`);
  const d = 0.3 + (i % 2) * 0.25;
  c.add(`<g class="${c.anim('pop', d)}">${squares(sq(36, 32, 11, 2) + sq(50, 46, 11, 2), t.accent, 2)}${squares(sq(50, 32, 11, 2) + sq(36, 46, 11, 2), t.lv[2], 2)}</g>`);
  c.add(c.text(78, 54, fit(p.name, 32), { size: 26, bold: true, cls: c.anim('up', d + 0.15) }));
  const lines = wrap(p.description, 46); if (lines.length > 3) console.warn(`Project "${p.name}": the description is too long and was cut to 3 lines`);
  lines.slice(0, 3).forEach((l, k) => c.add(c.text(36, 98 + k * 29, l, { size: 20, fill: t.dim, cls: c.anim('up', d + 0.35 + k * 0.15) })));
  const langColor = LANG_COLOR[p.language] ?? gh.languages.find((l) => l.name === p.language)?.color ?? t.accent;
  c.add(`<g class="${c.anim('up', d + 0.8)}">${squares(sq(36, 188, 15, 4), langColor, 4)}${c.text(60, 202, p.language, { size: 18 })}</g>`);
  let x = 594;
  [...p.tags].slice(0, 3).reverse().forEach((tag, k) => {
    const w = tag.length * 10.2 + 24; x -= w;
    c.add(`<g class="${c.anim('pop', d + 1.3 - k * 0.12)}"><rect x="${n1(x)}" y="180" width="${n1(w)}" height="32" rx="8" fill="${t.lv[0]}"/>${c.text(x + w / 2, 202, tag, { size: 17, fill: t.dim, anchor: 'middle' })}</g>`); x -= 10;
  });
  return c;
};

const linkCard = (k, i) => (t) => {
  const c = new Card(`link-${k}`, 300, 84, t, 12, LINK_NAME[k] ?? k), label = LINK_NAME[k] ?? k, w = 34 + 14 + label.length * 13.2, x = (300 - w) / 2;
  c.add(`<g class="${c.anim('pop', 0.3 + i * 0.2)}">${logo(k, x, 25, 34, t, t.accent)}</g>${c.text(x + 48, 50, label, { size: 22, bold: true, cls: c.anim('up', 0.5 + i * 0.2) })}`);
  return c;
};

function footer(t) {
  const c = new Card('footer', 1280, 156, t, 10, 'git push origin main. Everything up-to-date');
  c.add(c.text(38, 50, '$', { fill: t.accent, bold: true }) + c.text(64, 50, 'git push origin main', { cls: c.anim('fade', 0.2) }));
  const n = 60, p = 1204 / n;
  for (let i = 0; i < n; i++) { const d = sq(38 + i * p, 70, 16.5, 3.5); c.add(squares(d, t.lv[0], 3.5) + squares(d, t.lv[1 + Math.min(3, Math.floor((i / n) * 4))], 3.5, ` class="${c.anim('pop', 0.7 + i * 0.045, 0.25)}"`)); }
  c.add(c.text(38, 126, 'Everything up-to-date', { fill: t.dim, cls: c.anim('up', 3.7) }));
  return c;
}

// ---------- draw everything ----------
const projects = cfg.projects.slice(0, 4);
const cards = [header, about, stack, stats, languages, streak, ...(projects.length ? [projectsHead] : []), ...projects.map(project), ...links.map(([k], i) => linkCard(k, i)), footer];
await rm(new URL('cards/', here), { recursive: true, force: true });
await mkdir(new URL('cards/', here), { recursive: true });
const alt = {};
for (const [theme, t] of Object.entries(THEMES)) for (const make of cards) { const c = make(t); alt[c.name] = c.label; await c.save(theme); }

const pic = (name, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="./profile/cards/${name}-dark.svg"><img src="./profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt[name])}"></picture>`;
const row = (...x) => `<p align="center">\n${x.map((l) => '  ' + l).join('\n')}\n</p>\n`;
const linked = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const href = (k, v) => (k === 'email' && !v.startsWith('mailto:') ? `mailto:${v}` : v);
let md = '<!-- Made by profile/render.mjs. Edit profile/config.json, not this file. -->\n';
for (const n of ['header', 'about', 'stack']) md += row(pic(n, '100%'));
md += row(pic('stats', '49%'), pic('languages', '49%')) + row(pic('streak', '100%'));
if (projects.length) md += row(pic('projects', '100%'));
for (let i = 0; i < projects.length; i += 2) md += row(...projects.slice(i, i + 2).map((p, k) => linked(p.url, pic(`project-${i + k + 1}`, '49%'))));
if (links.length) md += row(...links.map(([k, v]) => linked(href(k, v), pic(`link-${k}`, '23%'))));
md += row(pic('footer', '100%'));
await writeFile(new URL('../README.md', here), md);

// ---------- local preview (not pushed) ----------
const uri = async (n, th) => 'data:image/svg+xml;base64,' + (await readFile(new URL(`cards/${n}-${th}.svg`, here))).toString('base64');
const view = async (th) => { let h = md; for (const n of Object.keys(alt)) h = h.replace(new RegExp(`<source[^>]*${n}-dark[^>]*><img src="[^"]*"`), `<img src="${await uri(n, th)}"`); return `<section id="${th}">${h}</section>`; };
await writeFile(new URL('preview.html', here), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Profile preview</title><style>body{margin:0;font:16px system-ui;background:#0d1117}body.l{background:#fff}section{max-width:846px;margin:0 auto;padding:16px}p{margin:0 0 16px}img{vertical-align:middle;max-width:100%}#light,.l #dark{display:none}.l #light{display:block}button{display:block;margin:16px auto 0;padding:12px 20px;border-radius:8px;border:1px solid #888;background:none;color:#fff;font:inherit}.l button{color:#111}</style><body><button onclick="document.body.classList.toggle('l')">Switch light / dark</button>${await view('dark')}${await view('light')}</body></html>`);
console.log(`Drew ${cards.length} cards in light and dark${isSample ? ' (sample data)' : ''}.`);
