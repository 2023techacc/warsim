import { rand, range, type RngBox } from '../sim/rng';
import type { Side } from '../sim/types';
import type { Box, Field, TacSetup, Zone } from './types';

export const CELL = 24;

/** 지형에 맞는 전장을 만든다. 공격 쪽에서 볼 때 거점 세 개가 차례로 놓인다. */
export function makeField(t: TacSetup): Field {
  const s: RngBox = { rng: t.seed };
  const w = t.raid ? 1500 : 2400, h = t.raid ? 1000 : 1400;
  const f: Field = { w, h, walls: [], blobs: [], trenches: [], floors: [], farms: [], craters: [], zones: [], road: [] };
  const dir = t.attacker === 0 ? 1 : -1;
  const fx = (k: number) => (dir === 1 ? k * w : w - k * w);
  const ks = t.raid ? [0.72] : [0.37, 0.6, 0.83];
  const defSide = (1 - t.attacker) as Side;
  ks.forEach((k, i) => f.zones.push({
    x: fx(k), y: h * (t.raid ? 0.5 : 0.5 + (i === 1 ? -0.1 : 0.08) * (rand(s) < 0.5 ? 1 : -1)), r: t.raid ? 110 : 125,
    name: t.raid ? '탄약고' : ['전방 진지', '중앙 진지', '지휘소'][i], owner: defSide, prog: 0, spots: [],
  }));

  const ry = h * range(s, 0.42, 0.58);
  for (let x = -20; x <= w + 20; x += 60) f.road.push({ x, y: ry + Math.sin(x / 260 + t.seed) * 46 });
  const roadY = (x: number) => f.road[Math.max(0, Math.min(f.road.length - 1, Math.round((x + 20) / 60)))].y;

  const boxes: Box[] = [];
  const hit = (b: Box, m: number) => boxes.some((o) => b.x < o.x + o.w + m && b.x + b.w + m > o.x && b.y < o.y + o.h + m && b.y + b.h + m > o.y);
  /** 부서진 건물. 벽 네 면에 문과 포탄 구멍이 나 있어 드나들 수 있다. */
  const house = (x: number, y: number, bw: number, bh: number) => {
    const b = { x, y, w: bw, h: bh };
    if (x < 90 || y < 30 || x + bw > w - 90 || y + bh > h - 30 || hit(b, 46)) return false;
    if (Math.abs(y + bh / 2 - roadY(x + bw / 2)) < bh / 2 + 44) return false;
    boxes.push(b); f.floors.push(b);
    const T = 11;
    const odd = rand(s) < 0.5; // 문은 마주 보는 두 면에만 낸다
    const side = (horizontal: boolean, fixed: number, a: number, z: number) => {
      const gapAt = horizontal === odd ? range(s, a + 30, z - 72) : -1, hole = rand(s) < 0.4 ? range(s, a + 20, z - 50) : -1;
      let p = a;
      const cuts = [...(gapAt > 0 ? [[gapAt, gapAt + 42]] : []), ...(hole > 0 ? [[hole, hole + 34]] : [])].sort((m, n) => m[0] - n[0]);
      const put = (m: number, n: number) => { if (n - m > 10) f.walls.push(horizontal ? { x: m, y: fixed, w: n - m, h: T, tall: true, kind: 'wall' } : { x: fixed, y: m, w: T, h: n - m, tall: true, kind: 'wall' }); };
      for (const [m, n] of cuts) { if (m > p) put(p, m); p = Math.max(p, n); }
      put(p, z);
    };
    side(true, y, x, x + bw); side(true, y + bh - T, x, x + bw);
    side(false, x, y, y + bh); side(false, x + bw - T, y, y + bh);
    return true;
  };
  const nearZone = (x: number, y: number, m: number) => f.zones.some((z) => Math.hypot(z.x - x, z.y - y) < m);
  const many = (n: number, fn: () => void) => { const k = Math.round(n * (w * h) / (2400 * 1400)); for (let i = 0; i < k; i++) fn(); };

  // 거점 시설: 모래주머니와 참호
  f.zones.forEach((z, i) => {
    if (i === 2 || t.raid) house(z.x - 80 + dir * 20, z.y - 62 + (Math.abs(z.y - roadY(z.x)) < 110 ? (z.y > roadY(z.x) ? 110 : -110) : 0), 160, 124);
    for (let a = 0; a < 7; a++) {
      const ang = (a / 7) * Math.PI * 2 + 0.3;
      if (rand(s) < 0.18) continue;
      const cx = z.x + Math.cos(ang) * 92, cy = z.y + Math.sin(ang) * 92;
      const vert = Math.abs(Math.cos(ang)) > 0.7;
      f.walls.push({ x: cx - (vert ? 7 : 27), y: cy - (vert ? 27 : 7), w: vert ? 14 : 54, h: vert ? 54 : 14, tall: false, kind: 'sandbag' });
    }
    if (t.trench > 0.2) {
      const tx = z.x - dir * 165, n = Math.round(3 + t.trench * 4);
      for (let k = 0; k < n; k++) {
        const y = z.y - (n * 74) / 2 + k * 74, off = k % 2 ? 22 : 0;
        f.trenches.push({ x: tx - 15 + off, y, w: 30, h: 78 });
        if (k < n - 1) f.trenches.push({ x: tx - 15, y: y + 58, w: 52, h: 28 });
      }
    }
  });

  const T = t.terrain;
  many(T === 'city' ? 70 : T === 'plain' ? 9 : 4, () => {
    const x = range(s, 120, w - 300), y = range(s, 40, h - 200);
    house(x, y, range(s, 120, T === 'city' ? 210 : 170), range(s, 100, 160));
  });
  if (T === 'plain') many(9, () => f.farms.push({ x: range(s, 60, w - 300), y: range(s, 40, h - 240), w: range(s, 180, 330), h: range(s, 120, 230), a: rand(s) }));
  const clear = (x: number, y: number, m: number) => !hit({ x: x - m, y: y - m, w: 2 * m, h: 2 * m }, 0) && !f.trenches.some((q) => x > q.x - m && x < q.x + q.w + m && y > q.y - m && y < q.y + q.h + m);
  const low = (kind: 'hedge' | 'log' | 'sandbag', n: number, L: number, W: number) => many(n, () => {
    const v = rand(s) < 0.5, x = range(s, 150, w - 200), y = range(s, 40, h - 120), ln = L * range(s, 0.6, 1.3);
    const b = { x, y, w: v ? W : ln, h: v ? ln : W };
    if (!clear(x + b.w / 2, y + b.h / 2, 24) || nearZone(x, y, 100) || Math.abs(y + b.h / 2 - roadY(x)) < 40 + b.h / 2) return;
    f.walls.push({ ...b, tall: false, kind });
  });
  low('hedge', T === 'plain' ? 34 : 6, 150, 16);
  low('log', T === 'forest' ? 46 : 8, 74, 13);
  low('sandbag', T === 'city' ? 34 : 12, 56, 14);
  const blob = (kind: 'tree' | 'rock', n: number) => many(n, () => {
    const x = range(s, 20, w - 20), y = range(s, 20, h - 20);
    if (!clear(x, y, 20) || nearZone(x, y, 105) || Math.abs(y - roadY(x)) < 42) return;
    const r = kind === 'tree' ? range(s, 6, 9) : range(s, 12, 24);
    if (f.blobs.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r + 26)) return;
    f.blobs.push({ x, y, r, kind, cr: kind === 'tree' ? range(s, 30, 52) : r });
  });
  blob('tree', T === 'forest' ? 330 : T === 'plain' ? 70 : T === 'hill' ? 80 : 26);
  blob('rock', T === 'hill' ? 150 : T === 'city' ? 20 : 16);
  many(T === 'city' ? 34 : 26, () => {
    const x = range(s, 160, w - 160), y = range(s, 40, h - 40);
    if (clear(x, y, 20)) f.craters.push({ x, y, r: range(s, 20, 36) });
  });
  f.walls = f.walls.filter((q) => q.tall || clear(q.x + q.w / 2, q.y + q.h / 2, 4));

  for (const z of f.zones) collectSpots(f, z, dir);
  return f;
}

/** 봇이 몸을 숨길 자리. 엄폐물의 뒤쪽을 모아 둔다. */
function collectSpots(f: Field, z: Zone, dir: number) {
  const R = 250;
  for (const t of f.trenches) if (Math.hypot(t.x - z.x, t.y - z.y) < R + 80) for (let y = t.y + 12; y < t.y + t.h; y += 30) z.spots.push({ x: t.x + t.w / 2, y });
  for (const q of f.walls) {
    const cx = q.x + q.w / 2, cy = q.y + q.h / 2;
    if (Math.hypot(cx - z.x, cy - z.y) > R) continue;
    if (q.w < 20) z.spots.push({ x: cx + dir * 20, y: cy }, { x: cx - dir * 20, y: cy });
    else z.spots.push({ x: cx, y: cy + 20 }, { x: cx, y: cy - 20 });
  }
  for (const b of f.blobs) if (Math.hypot(b.x - z.x, b.y - z.y) < R) z.spots.push({ x: b.x + dir * (b.r + 13), y: b.y }, { x: b.x - dir * (b.r + 13), y: b.y });
  for (const c of f.craters) if (Math.hypot(c.x - z.x, c.y - z.y) < R) z.spots.push({ x: c.x, y: c.y });
  for (let k = 0; k < 5; k++) z.spots.push({ x: z.x + Math.cos(k * 1.26) * 50, y: z.y + Math.sin(k * 1.26) * 50 });
  z.spots = z.spots.filter((p) => p.x > 15 && p.y > 15 && p.x < f.w - 15 && p.y < f.h - 15
    && !f.walls.some((q) => q.tall && p.x > q.x - 10 && p.x < q.x + q.w + 10 && p.y > q.y - 10 && p.y < q.y + q.h + 10));
}

// ───────── 길찾기 ─────────
export interface Grid { cols: number; rows: number; block: Uint8Array }
export function makeGrid(f: Field, pad: number): Grid {
  const cols = Math.ceil(f.w / CELL), rows = Math.ceil(f.h / CELL), block = new Uint8Array(cols * rows);
  for (const q of f.walls) {
    if (!q.tall) continue;
    const a = Math.max(0, Math.floor((q.x - pad) / CELL + 0.5)), b = Math.min(cols - 1, Math.floor((q.x + q.w + pad) / CELL - 0.5));
    const c = Math.max(0, Math.floor((q.y - pad) / CELL + 0.5)), d = Math.min(rows - 1, Math.floor((q.y + q.h + pad) / CELL - 0.5));
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) block[y * cols + x] = 1;
  }
  return { cols, rows, block };
}
const cellOf = (g: Grid, x: number, y: number) =>
  Math.max(0, Math.min(g.rows - 1, Math.floor(y / CELL))) * g.cols + Math.max(0, Math.min(g.cols - 1, Math.floor(x / CELL)));
function nearestFree(g: Grid, c: number): number {
  if (!g.block[c]) return c;
  const cx = c % g.cols, cy = (c / g.cols) | 0;
  for (let r = 1; r < 9; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const x = cx + dx, y = cy + dy;
    if (x >= 0 && y >= 0 && x < g.cols && y < g.rows && !g.block[y * g.cols + x]) return y * g.cols + x;
  }
  return c;
}
export function gridClear(g: Grid, ax: number, ay: number, bx: number, by: number): boolean {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 10);
  for (let i = 1; i < n; i++) if (g.block[cellOf(g, ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n)]) return false;
  return true;
}
/** 격자 A*. 이진 힙을 쓰고, 마지막에 곧게 갈 수 있는 구간은 줄인다. */
export function route(g: Grid, ax: number, ay: number, bx: number, by: number): { x: number; y: number }[] {
  if (gridClear(g, ax, ay, bx, by) && !g.block[cellOf(g, bx, by)]) return [{ x: bx, y: by }];
  const s = nearestFree(g, cellOf(g, ax, ay)), e = nearestFree(g, cellOf(g, bx, by));
  const N = g.block.length, cost = new Float32Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const ex = e % g.cols, ey = (e / g.cols) | 0;
  const H = (c: number) => { const dx = Math.abs((c % g.cols) - ex), dy = Math.abs(((c / g.cols) | 0) - ey); return Math.max(dx, dy) + 0.41 * Math.min(dx, dy); };
  const heap: [number, number][] = [];
  const push = (k: number, c: number) => {
    let i = heap.length; heap.push([k, c]);
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; }
    }
    return top;
  };
  cost[s] = 0; push(H(s), s);
  while (heap.length) {
    const [, c] = pop();
    if (c === e) break;
    const cx = c % g.cols, cy = (c / g.cols) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= g.cols || y >= g.rows) continue;
      const n = y * g.cols + x;
      if (g.block[n] || (dx && dy && (g.block[cy * g.cols + x] || g.block[y * g.cols + cx]))) continue;
      const k = cost[c] + (dx && dy ? 1.41 : 1);
      if (k < cost[n]) { cost[n] = k; prev[n] = c; push(k + H(n), n); }
    }
  }
  if (prev[e] < 0 && e !== s) return [];
  const pts: { x: number; y: number }[] = [];
  for (let c = e; c !== s && c >= 0; c = prev[c]) pts.unshift({ x: (c % g.cols + 0.5) * CELL, y: (((c / g.cols) | 0) + 0.5) * CELL });
  if (!g.block[cellOf(g, bx, by)]) pts.push({ x: bx, y: by });
  const out: { x: number; y: number }[] = [];
  let p = { x: ax, y: ay };
  for (let i = 0; i < pts.length;) {
    let j = Math.min(pts.length - 1, i + 14);
    while (j > i && !gridClear(g, p.x, p.y, pts[j].x, pts[j].y)) j--;
    out.push(pts[j]); p = pts[j]; i = j + 1;
  }
  return out;
}
