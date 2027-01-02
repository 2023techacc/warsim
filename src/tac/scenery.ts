import { rand, range, type RngBox } from '../sim/rng';
import type { Box, Field, Prop, Wall } from './types';

/** 장소를 이루는 것들의 그림. 땅에 깔린 것은 한 번만 그리고, 서 있는 것은 매번 그린다. */
type G = CanvasRenderingContext2D;
const box = (g: G, c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
const disc = (g: G, c: string, x: number, y: number, r: number, ry = r) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, r, ry, 0, 0, 7); g.fill(); };
const line = (g: G, c: string, w: number, ...p: number[]) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let i = 0; i < p.length; i += 4) { g.moveTo(p[i], p[i + 1]); g.lineTo(p[i + 2], p[i + 3]); } g.stroke(); };
const poly = (g: G, c: string, ...p: number[]) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); g.closePath(); g.fill(); };
const SHADE = 'rgba(20,18,10,.3)';

// ───────── 땅 ─────────
/** 길보다 먼저 까는 땅. 언덕, 구덩이, 맨땅, 풀밭, 개울 */
export function paintLand(g: G, f: Field, s: RngBox) {
  const rough = (x: number, y: number, rx: number, ry: number, c: string, wob = 0.07) => {
    g.fillStyle = c; g.beginPath();
    for (let i = 0; i <= 30; i++) { const a = (i / 30) * 6.2832, k = 1 + wob * (Math.sin(a * 3 + x) + 0.6 * Math.sin(a * 5 + y)); g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k); }
    g.fill();
  };
  for (const q of f.props ?? []) {
    const cx = q.x + q.w / 2, cy = q.y + q.h / 2, rx = q.w / 2, ry = q.h / 2;
    if (q.k === 'mound') {
      // 위로 갈수록 밝게, 아래쪽에 그늘을 줘 솟아 보이게 한다.
      rough(cx + 10, cy + 16, rx, ry, 'rgba(40,40,18,.3)');
      [['rgba(110,108,60,.95)', 1], ['#9c9660', 0.83], ['#aea76e', 0.62], ['#bfb780', 0.36]].forEach(([c, k]) => rough(cx - (1 - (k as number)) * 10, cy - (1 - (k as number)) * 16, rx * (k as number), ry * (k as number), c as string));
      g.strokeStyle = 'rgba(70,64,30,.5)'; g.lineWidth = 1.6; g.beginPath();
      for (const k of [1, 0.83, 0.62]) for (let a = 0.15; a < 3.1; a += 0.13) { const x = cx + Math.cos(a) * rx * k * 0.97, y = cy + Math.sin(a) * ry * k * 0.97; g.moveTo(x, y); g.lineTo(x - Math.cos(a) * 9, y - Math.sin(a) * 9); }
      g.stroke();
    } else if (q.k === 'pit') {
      for (const [c, k] of [['#7d7460', 1], ['#a59b84', 0.94], ['#7f7663', 0.76], ['#b3a98f', 0.71], ['#857c69', 0.47], ['#c0b69c', 0.42]] as const) rough(cx, cy, rx * k, ry * k, c, 0.05);
      for (let i = 0; i < 70; i++) { const a = rand(s) * 6.28, r = Math.sqrt(rand(s)) * 0.9; box(g, i & 1 ? '#8b816d' : '#cfc6ae', cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r, range(s, 2, 7), range(s, 2, 5)); }
    } else if (q.k === 'scree') {
      rough(cx, cy, rx, ry, '#766d58'); rough(cx - 3, cy - 5, rx * 0.9, ry * 0.8, '#8d836b');
      for (let i = 0; i < 46; i++) { const a = rand(s) * 6.28, r = Math.sqrt(rand(s)) * 0.92; disc(g, i & 1 ? '#6a614e' : '#a3997f', cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r, range(s, 2, 6)); }
    } else if (q.k === 'dirt') { rough(cx, cy, rx, ry, 'rgba(150,128,84,.55)', 0.1); rough(cx, cy, rx * 0.8, ry * 0.8, 'rgba(158,136,92,.75)', 0.1); }
    else if (q.k === 'grass') { box(g, '#8a9e50', q.x, q.y, q.w, q.h); for (let i = 0; i < 60; i++) disc(g, i & 1 ? '#7b9046' : '#9aac5f', q.x + rand(s) * q.w, q.y + rand(s) * q.h, range(s, 4, 11), range(s, 3, 7)); }
  }
  for (const q of f.shallow ?? []) for (const [k, c] of [[14, '#8a8156'], [5, '#cbbd8c'], [0, '#7fa9ae'], [-13, '#6b98a4'], [-26, '#5f8d9b']] as const) {
    g.fillStyle = c; g.beginPath();
    for (let y = -20; y <= f.h + 20; y += 20) g.lineTo(q.x - k + Math.sin(y / 53) * 5 + Math.sin(y / 21) * 3, y);
    for (let y = f.h + 20; y >= -20; y -= 20) g.lineTo(q.x + q.w + k + Math.sin(y / 47 + 2) * 5 + Math.sin(y / 19) * 3, y);
    g.fill();
  }
  for (const q of f.shallow ?? []) { g.strokeStyle = 'rgba(230,240,235,.4)'; g.lineWidth = 1.6; g.beginPath(); for (let y = 20; y < f.h; y += 34) { const x = q.x + 18 + ((y * 7) % (q.w - 50)); g.moveTo(x, y); g.quadraticCurveTo(x + 6, y + 7, x, y + 15); } g.stroke(); }
}
/** 세로로 난 길 */
export function paintLanes(g: G, f: Field) {
  for (const q of f.lanes ?? []) for (const [k, c] of [[0, '#857852'], [4, '#b5a57a'], [14, '#a8986d'], [18, '#b5a57a']] as const) box(g, c, q.x + k, 0, q.w - k * 2, f.h);
}
/** 사람이 깐 바닥 */
export function paintPaving(g: G, f: Field, s: RngBox) {
  const tiles = (q: Box, a: string, b: string, n: number, round = false) => {
    g.save(); g.beginPath(); if (round) g.ellipse(q.x + q.w / 2, q.y + q.h / 2, q.w / 2, q.h / 2, 0, 0, 7); else g.rect(q.x, q.y, q.w, q.h); g.clip();
    box(g, a, q.x, q.y, q.w, q.h);
    for (let y = 0, r = 0; y < q.h; y += n, r++) for (let x = r & 1 ? -n / 2 : 0; x < q.w; x += n) if (rand(s) < 0.45) box(g, b, q.x + x + 1, q.y + y + 1, n - 2, n - 2);
    g.strokeStyle = 'rgba(40,34,22,.22)'; g.lineWidth = 1; g.beginPath();
    for (let y = 0, r = 0; y < q.h; y += n, r++) { g.moveTo(q.x, q.y + y); g.lineTo(q.x + q.w, q.y + y); for (let x = r & 1 ? n / 2 : 0; x < q.w; x += n) { g.moveTo(q.x + x, q.y + y); g.lineTo(q.x + x, q.y + y + n); } }
    g.stroke(); g.restore();
  };
  for (const q of f.props ?? []) {
    const cx = q.x + q.w / 2, cy = q.y + q.h / 2;
    if (q.k === 'pave') tiles(q, '#a2967f', '#ada18a', 18);
    else if (q.k === 'flag') tiles(q, '#8f8a72', '#a09a80', 26);
    else if (q.k === 'slab') { box(g, '#9b978a', q.x, q.y, q.w, q.h); g.strokeStyle = '#7f7b6f'; g.lineWidth = 2; g.beginPath(); for (let x = q.x; x <= q.x + q.w + 1; x += q.w / 3) { g.moveTo(x, q.y); g.lineTo(x, q.y + q.h); } for (let y = q.y; y <= q.y + q.h + 1; y += q.h / 3) { g.moveTo(q.x, y); g.lineTo(q.x + q.w, y); } g.stroke(); }
    else if (q.k === 'disc') {
      tiles(q, '#a59a85', '#b4a993', 16, true);
      g.strokeStyle = '#7f7462'; for (const [r, w] of [[q.w / 2 - 2, 5], [q.w / 2 - 34, 3], [34, 3]]) { g.lineWidth = w; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); }
      g.lineWidth = 2; g.beginPath(); for (let a = 0; a < 6.28; a += 0.7854) { g.moveTo(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34); g.lineTo(cx + Math.cos(a) * (q.w / 2 - 34), cy + Math.sin(a) * (q.w / 2 - 34)); } g.stroke();
    } else if (q.k === 'ground') {
      box(g, '#c2ad7c', q.x, q.y, q.w, q.h); g.strokeStyle = '#ece3c4'; g.lineWidth = 3; g.strokeRect(q.x + 12, q.y + 12, q.w - 24, q.h - 24);
      g.beginPath(); g.moveTo(cx, q.y + 12); g.lineTo(cx, q.y + q.h - 12); g.moveTo(cx + 24, cy); g.arc(cx, cy, 24, 0, 7); g.stroke();
    } else if (q.k === 'garden' || q.k === 'furrow') {
      box(g, '#7d6440', q.x, q.y, q.w, q.h);
      if (q.k === 'furrow') box(g, '#8e7650', q.x, q.y + 4, q.w, 4);
      else for (let y = q.y + 9; y < q.y + q.h - 4; y += 14) { box(g, '#6b5434', q.x + 4, y + 3, q.w - 8, 4); for (let x = q.x + 10; x < q.x + q.w - 6; x += 12) disc(g, (x + y) % 3 < 1.5 ? '#6f9440' : '#86a84e', x, y, 4.5); }
    }
  }
}
/** 건물 바닥재. 0 널빤지, 1 타일, 2 콘크리트, 3 흙 */
export function paintFloor(g: G, r: Box, tone: number) {
  box(g, ['#8a6b48', '#a8977c', '#8a877c', '#8f7449'][tone], r.x, r.y, r.w, r.h);
  if (tone === 1) for (let y = 0; y < r.h; y += 15) for (let x = (y / 15) & 1 ? 15 : 0; x < r.w; x += 30) box(g, '#8f7c62', r.x + x, r.y + y, Math.min(15, r.w - x), Math.min(15, r.h - y));
  if (tone === 1 || tone === 3) return;
  g.strokeStyle = 'rgba(0,0,0,.17)'; g.lineWidth = 1.5; g.beginPath();
  for (let y = r.y + (tone ? 36 : 12); y < r.y + r.h; y += tone ? 36 : 12) { g.moveTo(r.x, y); g.lineTo(r.x + r.w, y); } g.stroke();
}
const OVER: Partial<Record<Prop['k'], (g: G, x: number, y: number, w: number, h: number) => void>> = {
  rail(g, x, y, w, h) {
    box(g, '#8d8471', x, y, w, h); for (let i = 0; i < w; i += 9) box(g, i % 18 ? '#a39a86' : '#7a715f', x + i, y + ((i * 7) % (h - 4)), 4, 3);
    for (let i = 4; i < w; i += 16) box(g, '#5a4630', x + i, y + 6, 8, h - 12);
    for (const k of [13, h - 17]) { box(g, '#3f3c36', x, y + k, w, 4); box(g, '#b9b6ac', x, y + k, w, 1.6); }
  },
  track(g, x, y, w, h) { for (let i = 4; i < h; i += 14) box(g, '#5a4630', x, y + i, w, 6); for (const k of [4, w - 7]) { box(g, '#3f3c36', x + k, y, 3, h); box(g, '#b9b6ac', x + k, y, 1.3, h); } },
  platform(g, x, y, w, h) { box(g, SHADE, x + 3, y + 5, w, h); box(g, '#8c8475', x, y, w, h); box(g, '#b3aa98', x, y, w, h - 4); for (let i = 24; i < w; i += 24) box(g, '#958c7b', x + i, y, 1.5, h - 4); box(g, '#e2c65a', x, y + h - 9, w, 3); box(g, '#e2c65a', x, y + 3, w, 3); },
  deck(g, x, y, w, h) { box(g, '#857c6a', x, y, w, h); for (let i = 0; i < w; i += 16) for (let j = 0; j < h; j += 13) box(g, (i + j) % 3 ? '#a89e88' : '#b6ac96', x + i + 1, y + j + 1, 14, 11); },
  bench(g, x, y, w, h) { box(g, SHADE, x + 2, y + 3, w, h); box(g, '#5d4026', x, y, w, h); if (w > h) box(g, '#8a6239', x, y + 1, w, h * 0.55); else box(g, '#8a6239', x + 1, y, w * 0.55, h); },
  altar(g, x, y, w, h) { box(g, SHADE, x + 2, y + 3, w, h); box(g, '#d9d0bb', x, y, w, h); box(g, '#a33b2e', x, y + h / 2 - 5, w, 10); },
  desk(g, x, y, w, h) { box(g, SHADE, x + 2, y + 3, w, h); box(g, '#9a7145', x, y, w, h); box(g, '#b98d5b', x + 1, y + 1, w - 3, h - 3); box(g, '#efe8d3', x + w * 0.3, y + h * 0.25, w * 0.35, h * 0.4); },
  maptable(g, x, y, w, h) { box(g, SHADE, x + 3, y + 4, w, h); box(g, '#5d4026', x, y, w, h); box(g, '#e6dcb9', x + 3, y + 3, w - 6, h - 6); poly(g, '#8fb0a6', x + 4, y + 4, x + w * 0.45, y + 4, x + w * 0.3, y + h - 5, x + 4, y + h - 8); line(g, '#c0392b', 2, x + w * 0.5, y + 5, x + w * 0.6, y + h * 0.5, x + w * 0.6, y + h * 0.5, x + w * 0.52, y + h - 5); disc(g, '#2f5f9e', x + w * 0.4, y + h * 0.5, 2.4); disc(g, '#c0392b', x + w * 0.76, y + h * 0.4, 2.4); },
  radio(g, x, y, w, h) { box(g, SHADE, x + 2, y + 3, w, h); box(g, '#3f4a3a', x, y, w, h); box(g, '#57654f', x + 1, y + 1, w - 2, h - 5); disc(g, '#e2c65a', x + 6, y + 5, 2.4); disc(g, '#d8d2bd', x + 14, y + 5, 2.4); box(g, '#c0392b', x + w - 7, y + 3, 3, 3); },
  belt(g, x, y, w, h) { box(g, '#4a473f', x, y, w, h); for (let i = 3; i < w - 4; i += 10) box(g, '#6b675c', x + i, y + 2, 6, h - 4); },
  straw(g, x, y, w, h) { for (let i = 0; i < 46; i++) { const a = x + ((i * 37) % w), b = y + ((i * 53) % h); line(g, i & 1 ? '#d6b95f' : '#b6964a', 2, a, b, a + 7 - (i % 5) * 3, b + 4 - (i % 3) * 3); } },
  saw(g, x, y, w, h) { box(g, SHADE, x + 3, y + 4, w, h); box(g, '#6b4b2c', x, y, w, h); box(g, '#8f693f', x + 2, y + 2, w - 5, h - 6); disc(g, '#c9c9c0', x + w * 0.55, y + h / 2, 9); disc(g, '#6f6f68', x + w * 0.55, y + h / 2, 2.5); for (let i = 0; i < 16; i++) disc(g, '#d9bd84', x + w * 0.5 + ((i * 17) % 34) - 10, y + h + 4 + (i * 7) % 12, 1.8); },
  planks(g, x, y, w, h) { box(g, SHADE, x + 3, y + 4, w, h); for (let i = 0; i < h; i += 6) box(g, i % 12 ? '#c49a62' : '#b0874f', x + (i % 12 ? 3 : 0), y + i, w - 4, 5); },
  stump(g, x, y, w) { const r = w / 2; disc(g, SHADE, x + r + 2, y + r + 3, r); disc(g, '#5b4128', x + r, y + r, r); disc(g, '#c49a62', x + r, y + r, r * 0.75); g.strokeStyle = '#96703f'; g.lineWidth = 1; g.beginPath(); g.arc(x + r, y + r, r * 0.4, 0, 7); g.stroke(); },
  fire(g, x, y, w) { const r = w / 2; disc(g, '#3a3329', x + r, y + r, r * 0.8); for (let i = 0; i < 9; i++) disc(g, i & 1 ? '#8b8677' : '#736e60', x + r + Math.cos(i * 0.698) * r, y + r + Math.sin(i * 0.698) * r, 3.6); line(g, '#5b4128', 4, x + r - 7, y + r - 5, x + r + 7, y + r + 5, x + r + 7, y + r - 5, x + r - 7, y + r + 5); disc(g, '#ff9a3c', x + r, y + r, 5); disc(g, '#ffe08a', x + r, y + r, 2.6); },
  net(g, x, y, w, h) { g.strokeStyle = 'rgba(70,82,74,.8)'; g.lineWidth = 1.2; g.beginPath(); for (let i = 0; i <= w; i += 7) { g.moveTo(x + i, y); g.lineTo(x + i - 4, y + h); } for (let j = 0; j <= h; j += 7) { g.moveTo(x, y + j); g.lineTo(x + w, y + j + 3); } g.stroke(); for (let i = 0; i <= w; i += 14) disc(g, '#c7693a', x + i, y, 2.6); },
  sign(g, x, y, w) { disc(g, SHADE, x + w / 2 + 3, y + w / 2 + 4, 4); disc(g, '#4a3a24', x + w / 2, y + w / 2, 3.5); poly(g, '#d9c79a', x + 5, y - 3, x + 28, y - 3, x + 34, y + 2, x + 28, y + 7, x + 5, y + 7); poly(g, '#c9b585', x + 2, y + 10, x + 10, y + 10, x + 10, y + 30, x + 6, y + 36, x + 2, y + 30); },
  bar(g, x, y, w, h) { box(g, SHADE, x + 3, y + 5, w, h); for (let i = 0; i < w; i += 9) box(g, (i / 9) & 1 ? '#c0392b' : '#efe6d0', x + i, y, Math.min(9, w - i), h); },
};
/** 바닥 위에 놓인, 밟고 지나가는 것 */
export function paintOver(g: G, f: Field) { for (const q of f.props ?? []) OVER[q.k]?.(g, q.x, q.y, q.w, q.h); }

// ───────── 서 있는 것 ─────────
const PAINT = [['#8a4a38', '#b06049'], ['#a8492f', '#c9623f'], ['#3f6478', '#56839a'], ['#6c7a3c', '#8a9a50'], ['#b0863a', '#cda352']];
const CLOTH = ['#c0503c', '#4f7f8f', '#c99a3a', '#6b8a4a'];
type Draw = (g: G, x: number, y: number, w: number, h: number, c: number, t: number) => void;
const crate: Draw = (g, x, y, w, h) => { box(g, '#6b4a29', x, y, w, h); box(g, '#a87c49', x + 1.5, y + 1.5, w - 5, h - 5); line(g, '#7d5832', 2, x + 3, y + 3, x + w - 5, y + h - 5, x + w - 5, y + 3, x + 3, y + h - 5); g.strokeStyle = '#8a6239'; g.lineWidth = 2; g.strokeRect(x + 2.5, y + 2.5, w - 7, h - 7); };
const stone: Draw = (g, x, y, w, h) => { box(g, '#6f6a5c', x, y, w, h); box(g, '#aaa390', x, y, w - 2, h - 3); const v = h > w; for (let i = 12; i < (v ? h : w) - 4; i += 15) if (v) box(g, '#847d6c', x, y + i, w - 2, 1.5); else box(g, '#847d6c', x + i, y, 1.5, h - 3); };
const LOOKS: Partial<Record<NonNullable<Wall['look']>, Draw>> = {
  // 높은 것
  engine(g, x, y, w, h) { box(g, '#26261f', x, y + 2, w, h - 4); box(g, '#3d4a42', x + 2, y + 6, w * 0.66, h - 12); box(g, '#56665b', x + 2, y + 9, w * 0.66, 6); for (const k of [0.14, 0.3, 0.46]) box(g, '#c79a3c', x + w * k, y + 6, 2.5, h - 12); disc(g, '#1b1b17', x + w * 0.1, y + h / 2, 6); disc(g, '#4b4b42', x + w * 0.1, y + h / 2, 3.4); disc(g, '#c79a3c', x + w * 0.38, y + h / 2, 4); box(g, '#7c2f24', x + w * 0.68, y, w * 0.32, h); box(g, '#9d4232', x + w * 0.68 + 2, y + 2, w * 0.32 - 6, h - 6); },
  wagon(g, x, y, w, h, c) { const [d, l] = PAINT[c % 5]; box(g, '#26261f', x - 3, y + h / 2 - 2, w + 6, 4); box(g, d, x, y, w, h); box(g, l, x + 2, y + 2, w - 5, h - 6); for (let i = 9; i < w - 4; i += 9) box(g, d, x + i, y + 2, 1.5, h - 6); box(g, d, x + w * 0.38, y + 2, 2.5, h - 6); box(g, d, x + w * 0.62, y + 2, 2.5, h - 6); box(g, 'rgba(255,240,200,.25)', x + 2, y + h / 2 - 3, w - 5, 3); },
  machine(g, x, y, w, h) { box(g, '#3e4a48', x, y, w, h); box(g, '#5f706c', x + 2, y + 2, w - 6, h - 7); disc(g, '#2d3735', x + w * 0.36, y + h * 0.42, 7.5); disc(g, '#93a29c', x + w * 0.36, y + h * 0.42, 5); disc(g, '#2d3735', x + w * 0.36, y + h * 0.42, 2); box(g, '#d8a93c', x + w * 0.68, y + 5, 5, 5); box(g, '#c0392b', x + w * 0.68, y + 13, 5, 4); },
  chimney(g, x, y, w) { const r = w / 2; poly(g, SHADE, x + r - r * 0.7, y + r + r * 0.7, x + r + r * 0.7, y + r - r * 0.7, x + r + 46, y + r + 34, x + r + 30, y + r + 52); disc(g, '#6b3426', x + r, y + r, r); disc(g, '#a85a42', x + r - 1, y + r - 1, r * 0.86); disc(g, '#6b3426', x + r, y + r, r * 0.6); disc(g, '#17130f', x + r, y + r, r * 0.48); },
  container(g, x, y, w, h, c) { const [d, l] = PAINT[c % 5]; box(g, d, x, y, w, h); box(g, l, x + 2, y + 2, w - 6, h - 7); if (w > h) for (let i = 8; i < w - 6; i += 7) box(g, d, x + i, y + 3, 2, h - 9); else for (let i = 8; i < h - 8; i += 7) box(g, d, x + 3, y + i, w - 8, 2); },
  spire(g, x, y, w, h) { const a = x + w / 2, b = y + h / 2; poly(g, SHADE, x + w, y, x + w + 44, y + 48, x + w + 26, y + 64, x, y + h); poly(g, '#7d4a3a', x, y, x + w, y, a, b); poly(g, '#945a46', x, y, x, y + h, a, b); poly(g, '#5f372b', x + w, y, x + w, y + h, a, b); poly(g, '#6e4233', x, y + h, x + w, y + h, a, b); line(g, '#f0d98a', 3.4, a, b - 11, a, b + 9, a - 7, b - 4, a + 7, b - 4); },
  statue(g, x, y, w, h) { box(g, '#77715f', x, y, w, h); box(g, '#aba48f', x + 2, y + 2, w - 5, h - 6); disc(g, SHADE, x + w / 2 + 6, y + h / 2 + 7, 7); disc(g, '#4d6b5c', x + w / 2, y + h / 2, 8, 6); disc(g, '#6d8f7c', x + w / 2 - 1, y + h / 2 - 2, 4.4); line(g, '#4d6b5c', 3, x + w / 2 + 3, y + h / 2, x + w / 2 + 11, y + h / 2 - 9); },
  booth(g, x, y, w, h) { box(g, '#4d4a3d', x, y, w, h); box(g, '#8a5a3c', x + 1, y + 1, w - 4, h / 2 - 1); box(g, '#a06b49', x + 1, y + h / 2, w - 4, h / 2 - 4); box(g, '#5f3c27', x, y + h / 2 - 1, w - 2, 2.5); box(g, '#9db7bb', x + w * 0.3, y + h - 4, w * 0.4, 3); },
  tower(g, x, y, w, h) { box(g, SHADE, x + 16, y + 20, w, h); for (const [a, b] of [[0, 0], [w - 6, 0], [0, h - 6], [w - 6, h - 6]]) { line(g, '#4a3a24', 4, x + a + 3, y + b + 3, x + a + 12, y + b + 15); } box(g, '#5b4128', x, y, w, h); for (let i = 3; i < h - 3; i += 7) box(g, '#94703f', x + 3, y + i, w - 6, 5); g.strokeStyle = '#3f2e1a'; g.lineWidth = 3; g.strokeRect(x + 2, y + 2, w - 4, h - 4); disc(g, '#4a4a40', x + w * 0.35, y + h * 0.36, 6); disc(g, '#ffe9a0', x + w * 0.35, y + h * 0.36, 3.6); },
  tent(g, x, y, w, h, c) { const [a, b, d] = [['#8d8a5c', '#a5a06c', '#6d6a44'], ['#7c845a', '#969e6c', '#5d6442'], ['#a08a62', '#b9a278', '#7d6a48']][c % 3]; box(g, d, x, y, w, h); if (w >= h) { box(g, b, x + 1, y + 1, w - 3, h / 2 - 1); box(g, a, x + 1, y + h / 2, w - 3, h / 2 - 3); box(g, d, x, y + h / 2 - 1, w, 2.4); } else { box(g, b, x + 1, y + 1, w / 2 - 1, h - 3); box(g, a, x + w / 2, y + 1, w / 2 - 3, h - 3); box(g, d, x + w / 2 - 1, y, 2.4, h); } line(g, '#d9cfa8', 1.2, x, y, x - 7, y - 6, x + w, y, x + w + 7, y - 6, x, y + h, x - 7, y + h + 6, x + w, y + h, x + w + 7, y + h + 6); },
  silo(g, x, y, w) { const r = w / 2; disc(g, SHADE, x + r + 12, y + r + 16, r); disc(g, '#6d6f68', x + r, y + r, r); disc(g, '#9fa297', x + r - 1, y + r - 2, r * 0.88); disc(g, '#bcbfb2', x + r - 4, y + r - 6, r * 0.5); g.strokeStyle = '#7d8077'; g.lineWidth = 1.6; g.beginPath(); for (let a = 0; a < 6.28; a += 0.785) { g.moveTo(x + r, y + r); g.lineTo(x + r + Math.cos(a) * r * 0.9, y + r + Math.sin(a) * r * 0.9); } g.stroke(); disc(g, '#6d6f68', x + r, y + r, 4); },
  mill(g, x, y, w, _h, _c, t) {
    const r = w / 2, a = x + r, b = y + r; disc(g, SHADE, a + 14, b + 18, r); disc(g, '#9a8a6c', a, b, r); disc(g, '#dacdae', a - 1, b - 2, r * 0.92); disc(g, '#8a4a38', a, b, r * 0.62); disc(g, '#a85a42', a - 2, b - 3, r * 0.48);
    g.save(); g.translate(a, b); g.rotate(t * 0.5);
    for (let i = 0; i < 4; i++) { g.rotate(1.5708); box(g, '#4a3520', -2, 0, 4, 64); box(g, 'rgba(240,232,206,.92)', 2, 16, 14, 46); g.strokeStyle = '#7a5c39'; g.lineWidth = 1.2; g.strokeRect(2, 16, 14, 46); for (let k = 27; k < 60; k += 11) box(g, '#7a5c39', 2, k, 14, 1.2); }
    g.restore(); disc(g, '#3a2a19', a, b, 5);
  },
  crane(g, x, y, w, h) { box(g, '#3f3c33', x, y, w, h); box(g, '#c9973a', x + 3, y + 3, w - 8, h - 8); const a = x + w / 2, b = y + h / 2; line(g, '#5b4a20', 8, a, b, a - 62, b + 44); line(g, '#dcae4e', 5, a, b, a - 62, b + 44); line(g, '#2b2820', 1.4, a - 62, b + 44, a - 62, b + 58); disc(g, '#2b2820', a - 62, b + 60, 3.4); disc(g, '#5b4a20', a, b, 6); },
  mine(g, x, y, w, h, c) { const up = c < 0, m = y + h / 2; poly(g, '#665d4b', x, y, x + w, y, x + w + 6, m, x + w - 4, y + h, x + 4, y + h, x - 6, m); poly(g, '#8a8068', x + 8, y + 5, x + w - 12, y + 4, x + w - 8, m, x + w - 16, y + h - 8, x + 12, y + h - 9, x + 5, m); const oy = up ? y - 2 : y + h - 20; box(g, '#5b4128', x + w / 2 - 25, oy - 3, 50, 28); box(g, '#14110d', x + w / 2 - 19, oy + (up ? -3 : 3), 38, 22); box(g, '#7c5b39', x + w / 2 - 27, up ? oy + 20 : oy - 5, 54, 6); },
  ruin(g, x, y, w, h) { box(g, '#5e5a4c', x, y, w, h); const v = h > w; for (let i = 0, k = 0; i < (v ? h : w) - 2; i += 13, k++) { const z = Math.min(12, (v ? h : w) - i), c = ['#9c967f', '#89836e', '#aca690'][k % 3], e = (k * 5) % 4; if (v) { box(g, c, x + e, y + i, w / 2 - 2, z); box(g, ['#89836e', '#aca690'][k & 1], x + w / 2, y + i, w / 2 - 2 - e / 2, z - 1); } else { box(g, c, x + i, y + e, z, h / 2 - 2); box(g, ['#89836e', '#aca690'][k & 1], x + i, y + h / 2, z - 1, h / 2 - 2 - e / 2); } } for (let i = 0; i < 5; i++) disc(g, '#6c8a46', x + ((i * 31) % w), y + ((i * 47) % h), 4, 3); },
  column(g, x, y, w) { const r = w / 2; box(g, '#77715f', x - 2, y - 2, w + 4, w + 4); disc(g, '#8f8872', x + r, y + r, r); disc(g, '#c4bca4', x + r - 1, y + r - 1.5, r * 0.78); disc(g, '#9f9881', x + r, y + r, r * 0.3); },
  mast(g, x, y, w, h) { const a = x + w / 2, b = y + h / 2; line(g, 'rgba(40,40,32,.4)', 3, a, b, a + 70, b + 84); line(g, 'rgba(235,228,200,.6)', 1, x, y, x - 22, y - 20, x + w, y, x + w + 22, y - 20, x, y + h, x - 22, y + h + 20, x + w, y + h, x + w + 22, y + h + 20); box(g, '#6f6c60', x, y, w, h); g.strokeStyle = '#b5482f'; g.lineWidth = 3; g.strokeRect(x + 3, y + 3, w - 6, h - 6); line(g, '#e9e2cc', 2.4, x + 3, y + 3, x + w - 3, y + h - 3, x + w - 3, y + 3, x + 3, y + h - 3); disc(g, '#b5482f', a, b, 5); disc(g, '#ffd9c0', a, b, 2); },
  concrete(g, x, y, w, h) { box(g, '#57554c', x, y, w, h); box(g, '#9b988b', x, y, w - 3, h - 4); for (let i = 20; i < Math.max(w, h) - 6; i += 24) if (w > h) box(g, '#7f7c70', x + i, y, 1.6, h - 4); else box(g, '#7f7c70', x, y + i, w - 3, 1.6); },
  light(g, x, y, w) { const r = w / 2, a = x + r, b = y + r; poly(g, SHADE, a - r * 0.7, b + r * 0.7, a + r * 0.7, b - r * 0.7, a + 82, b + 66, a + 62, b + 84); disc(g, '#77715f', a, b, r); for (const [k, c] of [[0.94, '#f0ead8'], [0.76, '#c0453a'], [0.58, '#f0ead8'], [0.42, '#3b3a33'], [0.32, '#ffe08a']] as const) disc(g, c, a - 1, b - 1, r * k); disc(g, '#fffbe2', a - 2, b - 2, r * 0.15); },
  dish(g, x, y, w) { const r = w / 2, a = x + r, b = y + r; disc(g, SHADE, a + 8, b + 11, r); disc(g, '#6d6f68', a, b, r); disc(g, '#dcdccf', a - 1, b - 1, r * 0.9); disc(g, '#b9bab0', a + 3, b + 3, r * 0.62); line(g, '#4a4a40', 2, a + 2, b + 2, a - 9, b - 9); disc(g, '#4a4a40', a - 9, b - 9, 3.2); },
  // 낮은 것
  bench: (g, x, y, w, h) => { box(g, '#6f6a5c', x, y, w, h); box(g, '#c4bca6', x, y, w - 2, h - 4); },
  grave: (g, x, y, w, h) => { disc(g, '#7d6a48', x + w / 2, y + h + 7, w * 0.45, 8); box(g, '#5f5c52', x, y, w, h); box(g, '#b3aea0', x + 1, y, w - 3, h - 3); line(g, '#77736a', 1.6, x + w / 2, y + 1, x + w / 2, y + h - 4, x + w / 2 - 3, y + 3, x + w / 2 + 3, y + 3); },
  fountain: (g, x, y, w, _h, _c, t) => { const r = w / 2, a = x + r, b = y + r; disc(g, SHADE, a + 4, b + 6, r); disc(g, '#7a7362', a, b, r); disc(g, '#bdb49d', a - 1, b - 1, r * 0.93); disc(g, '#5f93a3', a, b, r * 0.76); g.strokeStyle = 'rgba(230,244,244,.6)'; g.lineWidth = 1.4; for (const k of [0, 0.5]) { const q = (t * 0.5 + k) % 1; g.globalAlpha = 1 - q; g.beginPath(); g.arc(a, b, r * (0.2 + q * 0.5), 0, 7); g.stroke(); } g.globalAlpha = 1; disc(g, '#bdb49d', a, b, r * 0.24); disc(g, '#e8f4f4', a, b, r * 0.11); },
  planter: (g, x, y, w, h) => { stone(g, x, y, w, h, 0, 0); box(g, '#5c4a30', x + 3, y + 3, w - 7, h - 8); const v = h > w, n = Math.round((v ? h : w) / 9); for (let i = 0; i < n; i++) { const k = (i + 0.5) / n, a = v ? x + w / 2 - 1 : x + 3 + k * (w - 7), b = v ? y + 3 + k * (h - 8) : y + h / 2 - 1; disc(g, '#5f7f3c', a, b, 4.6); disc(g, ['#e0b04a', '#cf5c4a', '#ead9d0'][i % 3], a - 1, b - 1, 2); } },
  block: (g, x, y, w, h) => { box(g, '#57554c', x, y, w, h); box(g, '#a5a294', x, y, w - 3, h - 3); g.save(); g.beginPath(); g.rect(x, y, w - 3, h - 3); g.clip(); for (let i = -h; i < w + h; i += 16) poly(g, '#d8a93c', x + i, y, x + i + 7, y, x + i + 7 - h * 0.6, y + h, x + i - h * 0.6, y + h); g.restore(); },
  trough: (g, x, y, w, h) => { box(g, '#6f6a5c', x, y, w, h); box(g, '#9b9583', x, y, w - 2, h - 3); box(g, '#5f93a3', x + 3, y + 3, w - 8, h - 9); },
  cut: (g, x, y, w, h) => { box(g, '#7b735f', x, y, w, h); box(g, '#d2c8ae', x, y, w - 4, h - 6); box(g, '#b9ae93', x + 4, y + h * 0.35, w - 14, 1.6); box(g, '#b9ae93', x + 8, y + h * 0.6, w - 20, 1.6); },
  rubble: (g, x, y, w, h) => { const v = h > w, n = Math.round((v ? h : w) / 9); for (let i = 0; i < n; i++) { const k = (i + 0.5) / n, e = ((i * 7) % 5) - 2, a = v ? x + w / 2 + e : x + k * w, b = v ? y + k * h : y + h / 2 + e, r = 5.5 + (i * 3) % 4; disc(g, '#605b4c', a + 1, b + 1.5, r); disc(g, i % 3 ? '#a09a83' : '#b6b099', a - 0.5, b - 1, r * 0.78); } },
  slit: (g, x, y, w, h) => { box(g, '#57554c', x, y, w, h); box(g, '#a5a294', x, y, w - 3, h - 3); box(g, '#23221c', x + w / 2 - 3, y + 8, 4, h - 18); },
  stall: (g, x, y, w, h, c) => { const col = CLOTH[c % 4]; box(g, '#4a3a24', x, y, w, h); if (w > h) for (let i = 0; i < w - 1; i += 7) box(g, (i / 7) & 1 ? '#efe6cc' : col, x + i, y - 2, Math.min(7, w - i), h); else for (let i = 0; i < h - 1; i += 7) box(g, (i / 7) & 1 ? '#efe6cc' : col, x - 2, y + i, w, Math.min(7, h - i)); if (w > h) box(g, 'rgba(0,0,0,.14)', x, y + h / 2 - 2, w, h / 2); else box(g, 'rgba(0,0,0,.14)', x + w / 2 - 2, y, w / 2, h); },
  sack: (g, x, y, w, h) => { for (const [a, b] of [[0.3, 0.3], [0.72, 0.34], [0.34, 0.72], [0.72, 0.74]]) { disc(g, '#8a744a', x + a * w, y + b * h, w * 0.3); disc(g, '#cbb483', x + a * w - 1, y + b * h - 1.5, w * 0.22); } },
  barrel: (g, x, y, w) => { const r = w / 2; disc(g, '#4b3620', x + r, y + r, r); disc(g, '#8a6239', x + r - 0.5, y + r - 1, r * 0.84); g.strokeStyle = '#4b4a42'; g.lineWidth = 2; g.beginPath(); g.arc(x + r, y + r, r * 0.84, 0, 7); g.stroke(); line(g, '#6b4a29', 1.4, x + r - 5, y + 4, x + r - 5, y + w - 5, x + r + 3, y + 3, x + r + 3, y + w - 4); },
  shell: (g, x, y, w, h) => { box(g, '#3f4a30', x, y, w, h); box(g, '#6b7a4c', x + 1.5, y + 1.5, w - 5, h - 5); for (let i = 5; i < w - 6; i += 6) { disc(g, '#c9973a', x + i + 1, y + h * 0.34, 2.3); disc(g, '#c9973a', x + i + 1, y + h * 0.66, 2.3); } },
  fruit: (g, x, y, w, h) => { crate(g, x, y, w, h, 0, 0); box(g, '#5b4128', x + 3, y + 3, w - 8, h - 8); for (let i = 0; i < 9; i++) disc(g, i % 4 ? '#c8452f' : '#e0a03a', x + 6 + (i % 3) * 4, y + 6 + Math.floor(i / 3) * 4, 2.5); },
  fish: (g, x, y, w, h) => { crate(g, x, y, w, h, 0, 0); box(g, '#dfe6e4', x + 3, y + 3, w - 8, h - 8); for (let i = 0; i < 3; i++) disc(g, '#7d97a0', x + w / 2 - 1, y + 6.5 + i * 4, 5.5, 1.5); },
  car: (g, x, y, w, h) => { const v = h > w; box(g, '#1d1a15', x, y + (v ? 6 : 0), w, h - (v ? 12 : 0)); box(g, '#5a5245', x + 2, y + 2, w - 4, h - 4); box(g, '#726858', x + 4, y + 4, w - 9, h - 9); if (v) { box(g, '#23211c', x + 4, y + h * 0.3, w - 8, 8); box(g, '#8a5a3c', x + 5, y + h * 0.3 + 9, w - 11, h * 0.26); box(g, '#23211c', x + 4, y + h * 0.72, w - 8, 5); } else { box(g, '#23211c', x + w * 0.3, y + 4, 8, h - 8); box(g, '#8a5a3c', x + w * 0.3 + 9, y + 5, w * 0.26, h - 11); box(g, '#23211c', x + w * 0.72, y + 4, 5, h - 8); } },
  cart: (g, x, y, w, h) => { const v = h > w; if (v) { box(g, '#33261a', x - 4, y + h * 0.5, w + 8, 12); line(g, '#5b4128', 3, x + 5, y, x + 5, y - 14, x + w - 5, y, x + w - 5, y - 14); } else { box(g, '#33261a', x + w * 0.5, y - 4, 12, h + 8); line(g, '#5b4128', 3, x, y + 5, x - 14, y + 5, x, y + h - 5, x - 14, y + h - 5); } box(g, '#5b4128', x, y, w, h); if (v) for (let i = 2; i < w - 3; i += 6) box(g, '#96703f', x + i, y + 2, 4.4, h - 5); else for (let i = 2; i < h - 3; i += 6) box(g, '#96703f', x + 2, y + i, w - 5, 4.4); },
  ore: (g, x, y, w, h) => { box(g, '#2f2d27', x, y, w, h); box(g, '#6a6558', x + 2, y + 2, w - 5, h - 5); for (let i = 0; i < 12; i++) disc(g, ['#3d3a33', '#8b6a3c', '#57534a'][i % 3], x + 6 + (i % 3) * 6.5, y + 7 + Math.floor(i / 3) * 7.5, 4.4); },
  gun: (g, x, y, w, h, c) => { const d = c || 1, a = x + w / 2, b = y + h / 2; line(g, '#3c4130', 5, a, b, a + d * 32, b - 9, a, b, a + d * 32, b + 9); box(g, '#26231c', a - 8, y - 1, 17, 6); box(g, '#26231c', a - 8, y + h - 5, 17, 6); box(g, '#5c6147', a - d * 6 - 3, y + 3, 6, h - 6); line(g, '#2b2d22', 7, a + d * 10, b, a - d * 40, b); line(g, '#6b7153', 3.6, a + d * 10, b - 1, a - d * 38, b - 1); },
  skiff: (g, x, y, w, h, c) => { const col = ['#8a4a38', '#3f6478', '#b0863a'][c % 3], m = y + h / 2, hull = (k: number, f: string) => { g.fillStyle = f; g.beginPath(); g.moveTo(x + k, y + k); g.lineTo(x + w * 0.62, y + k * 0.7); g.quadraticCurveTo(x + w - k, y + k, x + w - k, m); g.quadraticCurveTo(x + w - k, y + h - k, x + w * 0.62, y + h - k * 0.7); g.lineTo(x + k, y + h - k); g.fill(); }; hull(0, '#33261a'); hull(2, col); hull(6, '#a87c49'); for (const k of [0.22, 0.44, 0.64]) box(g, '#6b4a29', x + w * k, y + 6, 6, h - 12); },
};
/** 장소에 놓인 것을 그린다. 여기서 모르는 것이면 false */
export function paintThing(g: G, q: Wall, t: number): boolean {
  const d = q.look ? LOOKS[q.look] : q.kind === 'crate' ? crate : q.kind === 'stone' ? stone : null, { x, y, w, h } = q;
  g.lineCap = 'butt';
  if (d) {
    if (!/^(chimney|spire|tower|silo|mill|light|dish|fountain|grave|rubble|sack|barrel|gun|skiff|column)$/.test(q.look ?? '')) box(g, SHADE, x + (q.tall ? 6 : 4), y + (q.tall ? 8 : 5), w, h);
    else if (!q.tall) disc(g, SHADE, x + w / 2 + 3, y + h / 2 + 5, w * 0.48, h * 0.48);
    d(g, x, y, w, h, q.c ?? 0, t); return true;
  }
  if (q.kind === 'hay') { const r = w / 2; disc(g, SHADE, x + r + 4, y + r + 6, r); disc(g, '#a98a3e', x + r, y + r, r); disc(g, '#dcbf66', x + r - 1, y + r - 1.5, r * 0.84); g.strokeStyle = '#b6964a'; g.lineWidth = 1.5; for (const k of [0.6, 0.36, 0.14]) { g.beginPath(); g.arc(x + r - 1, y + r - 1, r * k, 0, 7); g.stroke(); } return true; }
  if (q.kind === 'fence') {
    const v = h > w, L = v ? h : w, n = Math.max(1, Math.round(L / 24));
    box(g, SHADE, x + 3, y + 5, w, h);
    for (const k of [0.5, 4]) if (v) box(g, '#8f6f45', x + k, y, 2.4, h); else box(g, '#8f6f45', x, y + k, w, 2.4);
    for (let i = 0; i <= n; i++) box(g, '#5f4528', v ? x - 0.5 : x + (i / n) * (w - 6), v ? y + (i / n) * (h - 6) : y - 0.5, v ? 8 : 6, v ? 6 : 8);
    return true;
  }
  return false;
}
