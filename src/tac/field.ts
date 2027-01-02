import { rand, range, type RngBox } from '../sim/rng';
import { PLACES, buildPlace, pickPlaces } from './places';
import type { Box, Field, Pos, TacSetup, TSide, Wall, Zone } from './types';

export const CELL = 24;

/** 지형에 맞는 전장을 만든다. 공격 쪽에서 볼 때 거점 세 개가 차례로 놓인다. */
export function makeField(t: TacSetup): Field {
  const s: RngBox = { rng: t.seed };
  const K = t.kind, raid = K === 'raid', ambush = K === 'ambush', siege = K === 'siege', control = K === 'control', landing = K === 'landing';
  const w = raid ? 1500 : 2400, h = raid ? 1000 : ambush ? 1100 : 1400;
  const f: Field = { w, h, walls: [], blobs: [], trenches: [], floors: [], farms: [], craters: [], zones: [], road: [], water: null, gate: null, cover: [] };
  const addWall = (q: Omit<Wall, 'id' | 'hp'>, hp = 0) => f.walls.push({ ...q, id: f.walls.length, hp });
  const dir = t.attacker === 0 ? 1 : -1;
  const fx = (k: number) => (dir === 1 ? k * w : w - k * w);
  const defSide = (1 - t.attacker) as TSide;
  const zone = (x: number, y: number, r: number, name: string, owner: TSide | -1) => f.zones.push({ x, y, r, name, owner, by: t.attacker, prog: 0, spots: [] });
  const sway = rand(s) < 0.5 ? 1 : -1;
  const spots = ambush ? [] : pickPlaces(s, K, t.terrain), nm = spots.map((p) => (siege && p === 'plaza' ? '성안 광장' : siege && p === 'post' ? '바깥 진지' : PLACES[p].name));
  if (raid) zone(fx(0.72), h * 0.5, 110, nm[0], defSide);
  else if (ambush) zone(fx(0.9), h * 0.5, 0, '보급대', defSide);
  else if (control) {
    [[0.4, 0.2], [0.5, 0.5], [0.6, 0.8]].forEach(([a, b], i) => zone(w * a, h * (sway > 0 ? b : 1 - b), 120, nm[i], -1));
  } else {
    (siege ? [0.3, 0.66, 0.87] : landing ? [0.43, 0.64, 0.85] : [0.37, 0.6, 0.83]).forEach((k, i) => zone(fx(k), h * (0.5 + (i === 1 ? -0.1 : 0.08) * sway), 125, nm[i], defSide));
  }
  if (landing) f.water = { x: dir === 1 ? 0 : w - 330, y: 0, w: 330, h };
  /** 바다와 모래사장에는 아무것도 자라지 않는다. */
  const wet = (x: number, m = 0) => landing && (dir === 1 ? x < 560 + m : x > w - 560 - m);

  const ry = h * (ambush ? 0.5 : range(s, 0.42, 0.58));
  for (let x = -20; x <= w + 20; x += 60) {
    let y = ry + Math.sin(x / 260 + t.seed) * 46;
    // 길은 거점의 건물을 비켜 가고, 교차로나 다리는 한가운데를 지난다.
    if (!ambush) f.zones.forEach((z, i) => {
      const k = Math.abs(x - z.x) < 270 ? 0.5 + 0.5 * Math.cos(((x - z.x) / 270) * Math.PI) : 0, d = z.y > h / 2 ? -1 : 1;
      const to = PLACES[spots[i]].road ? z.y : (y - z.y) * d < 178 ? z.y + d * 178 : y;
      y += (to - y) * Math.min(1, k * 1.6);
    });
    f.road.push({ x, y });
  }
  const roadY = (x: number) => f.road[Math.max(0, Math.min(f.road.length - 1, Math.round((x + 20) / 60)))].y;

  const boxes: Box[] = [];
  const hit = (b: Box, m: number) => boxes.some((o) => b.x < o.x + o.w + m && b.x + b.w + m > o.x && b.y < o.y + o.h + m && b.y + b.h + m > o.y);
  if (siege) {
    const gx = fx(0.49) - 14, gy = Math.round(roadY(gx)) - 46;
    f.gate = { x: gx + 14, y: gy + 46 };
    addWall({ x: gx, y: gy, w: 28, h: 92, tall: true, kind: 'gate' }, 1100);
    for (let y = gy; y > 0; y -= 90) addWall({ x: gx, y: Math.max(0, y - 90), w: 28, h: Math.min(90, y), tall: true, kind: 'fort' }, 900);
    for (let y = gy + 92; y < h; y += 90) addWall({ x: gx, y, w: 28, h: Math.min(90, h - y), tall: true, kind: 'fort' }, 900);
    boxes.push({ x: gx - 20, y: 0, w: 68, h });
  }
  /** 부서진 건물. 벽 네 면에 문과 포탄 구멍이 나 있어 드나들 수 있다. */
  const house = (x: number, y: number, bw: number, bh: number) => {
    const b = { x, y, w: bw, h: bh };
    if (x < 90 || y < 30 || x + bw > w - 90 || y + bh > h - 30 || wet(x) || wet(x + bw) || hit(b, 46)) return false;
    if (Math.abs(y + bh / 2 - roadY(x + bw / 2)) < bh / 2 + 44) return false;
    boxes.push(b); f.floors.push(b);
    const T = 11;
    const odd = rand(s) < 0.5; // 문은 마주 보는 두 면에만 낸다
    const side = (horizontal: boolean, fixed: number, a: number, z: number) => {
      const gapAt = horizontal === odd ? range(s, a + 30, z - 72) : -1, hole = rand(s) < 0.4 ? range(s, a + 20, z - 50) : -1;
      let p = a;
      const cuts = [...(gapAt > 0 ? [[gapAt, gapAt + 42]] : []), ...(hole > 0 ? [[hole, hole + 34]] : [])].sort((m, n) => m[0] - n[0]);
      const put = (m: number, n: number) => { if (n - m > 10) addWall(horizontal ? { x: m, y: fixed, w: n - m, h: T, tall: true, kind: 'wall' } : { x: fixed, y: m, w: T, h: n - m, tall: true, kind: 'wall' }); };
      for (const [m, n] of cuts) { if (m > p) put(p, m); p = Math.max(p, n); }
      put(p, z);
    };
    side(true, y, x, x + bw); side(true, y + bh - T, x, x + bw);
    side(false, x, y, y + bh); side(false, x + bw - T, y, y + bh);
    return true;
  };
  const nearZone = (x: number, y: number, m: number) => f.zones.some((z) => Math.hypot(z.x - x, z.y - y) < m);
  const many = (n: number, fn: () => void) => { const k = Math.round(n * (w * h) / (2400 * 1400)); for (let i = 0; i < k; i++) fn(); };

  // 거점 시설: 이름에 맞는 장소, 모래주머니, 참호
  f.zones.forEach((z, i) => {
    if (ambush) return;
    const from = f.walls.length, keep = buildPlace(f, s, z, spots[i], control ? (rand(s) < 0.5 ? 1 : -1) : dir);
    const touch = (x: number, y: number, ww: number, hh: number) => [...f.walls.slice(from), ...f.floors].some((o) => x < o.x + o.w + 9 && x + ww + 9 > o.x && y < o.y + o.h + 9 && y + hh + 9 > o.y) || f.blobs.some((o) => x < o.x + o.r + 9 && x + ww > o.x - o.r - 9 && y < o.y + o.r + 9 && y + hh > o.y - o.r - 9);
    if (!PLACES[spots[i]].open) for (let a = 0; a < 7; a++) {
      const ang = (a / 7) * Math.PI * 2 + 0.3;
      if (rand(s) < 0.18) continue;
      const cx = z.x + Math.cos(ang) * 92, cy = z.y + Math.sin(ang) * 92, vert = Math.abs(Math.cos(ang)) > 0.7, ww = vert ? 14 : 54, hh = vert ? 54 : 14;
      if (!touch(cx - ww / 2, cy - hh / 2, ww, hh)) addWall({ x: cx - ww / 2, y: cy - hh / 2, w: ww, h: hh, tall: false, kind: 'sandbag' });
    }
    if (t.trench > 0.2 && !control && !(siege && i > 0)) {
      const tx = z.x - dir * 165, n = Math.round(3 + t.trench * 4) + (landing && i === 0 ? 3 : 0);
      for (let k = 0; k < n; k++) {
        const y = z.y - (n * 74) / 2 + k * 74, off = k % 2 ? 22 : 0;
        f.trenches.push({ x: tx - 15 + off, y, w: 30, h: 78 });
        if (k < n - 1) f.trenches.push({ x: tx - 15, y: y + 58, w: 52, h: 28 });
      }
    }
    boxes.push(...keep);
  });
  /** 여기까지는 일부러 놓은 것이라 나중에 치우지 않는다. */
  const built = f.walls.length;

  const T = t.terrain, town = T === 'city' || siege;
  /** 공성전은 성 안쪽만 시가지다. */
  const inside = (x: number) => !siege || (dir === 1 ? x > fx(0.5) : x < fx(0.5));
  many(siege ? 90 : T === 'city' ? 70 : ambush ? 0 : T === 'plain' ? 9 : 4, () => {
    const x = range(s, 120, w - 300), y = range(s, 40, h - 200);
    if (inside(x)) house(x, y, range(s, 120, town ? 210 : 170), range(s, 100, 160));
  });
  if (T === 'plain' && !siege && !landing) many(9, () => f.farms.push({ x: range(s, 60, w - 300), y: range(s, 40, h - 240), w: range(s, 180, 330), h: range(s, 120, 230), a: rand(s) }));
  const clear = (x: number, y: number, m: number) => !hit({ x: x - m, y: y - m, w: 2 * m, h: 2 * m }, 0) && !f.trenches.some((q) => x > q.x - m && x < q.x + q.w + m && y > q.y - m && y < q.y + q.h + m);
  const low = (kind: 'hedge' | 'log' | 'sandbag' | 'steel', n: number, L: number, W: number) => many(n, () => {
    const v = rand(s) < 0.5, x = range(s, 150, w - 200), y = range(s, 40, h - 120), ln = L * range(s, 0.6, 1.3);
    const b = { x, y, w: v ? W : ln, h: v ? ln : W };
    if (!clear(x + b.w / 2, y + b.h / 2, 24) || nearZone(x, y, 100) || (kind === 'steel' ? !wet(x) || x < 340 && dir === 1 || x > w - 380 && dir === -1 : wet(x, 40)) || Math.abs(y + b.h / 2 - roadY(x)) < 40 + b.h / 2) return;
    addWall({ ...b, tall: false, kind });
  });
  low('hedge', T === 'plain' ? 34 : 6, 150, 16);
  low('log', T === 'forest' ? 46 : 8, 74, 13);
  low('sandbag', town ? 34 : 12, 56, 14);
  if (landing) {
    low('steel', 130, 34, 30);
    for (let i = 0; i < 5; i++) addWall({ x: dir === 1 ? 262 : w - 342, y: h * (0.14 + i * 0.17), w: 80, h: 40, tall: false, kind: 'boat' });
  }
  const blob = (kind: 'tree' | 'rock', n: number) => many(n, () => {
    const x = range(s, 20, w - 20), y = range(s, 20, h - 20);
    if (!clear(x, y, 20) || nearZone(x, y, 105) || wet(x, 20) || Math.abs(y - roadY(x)) < 42) return;
    const r = kind === 'tree' ? range(s, 6, 9) : range(s, 12, 24);
    if (f.blobs.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r + 26)) return;
    f.blobs.push({ id: f.blobs.length, x, y, r, kind, cr: kind === 'tree' ? range(s, 30, 52) : r });
  });
  blob('tree', ambush ? (T === 'forest' ? 330 : 190) : T === 'forest' ? 330 : T === 'plain' ? 70 : T === 'hill' ? 80 : 26);
  blob('rock', T === 'hill' ? 150 : T === 'city' ? 20 : 16);
  many(T === 'city' ? 34 : 26, () => {
    const x = range(s, 160, w - 160), y = range(s, 40, h - 40);
    if (clear(x, y, 20) && !(f.water && x > f.water.x - 20 && x < f.water.x + f.water.w + 20)) f.craters.push({ x, y, r: range(s, 20, 36) });
  });
  const dug = (q: Box) => f.trenches.some((o) => q.x < o.x + o.w + 4 && q.x + q.w > o.x - 4 && q.y < o.y + o.h + 4 && q.y + q.h > o.y - 4);
  f.walls = f.walls.filter((q) => q.tall || (q.id < built ? !dug(q) : clear(q.x + q.w / 2, q.y + q.h / 2, 4)));

  for (const z of f.zones) collectSpots(f, z, dir);
  if (ambush) {
    for (const b of f.blobs) for (const d of [-1, 1]) f.cover.push({ x: b.x, y: b.y + d * (b.r + 13) });
    for (const q of f.walls) f.cover.push({ x: q.x + q.w / 2, y: q.y - 14 }, { x: q.x + q.w / 2, y: q.y + q.h + 14 });
  }
  return f;
}

/** 봇이 몸을 숨길 자리. 엄폐물의 뒤쪽을 모아 둔다. */
function collectSpots(f: Field, z: Zone, dir: number) {
  const R = 250;
  for (const t of f.trenches) if (Math.hypot(t.x - z.x, t.y - z.y) < R + 80) for (let y = t.y + 12; y < t.y + t.h; y += 30) z.spots.push({ x: t.x + t.w / 2, y });
  for (const q of f.walls) {
    const cx = q.x + q.w / 2, cy = q.y + q.h / 2;
    if (Math.hypot(cx - z.x, cy - z.y) > R) continue;
    if (q.kind === 'block') z.spots.push({ x: q.x - 14, y: cy }, { x: q.x + q.w + 14, y: cy }, { x: cx, y: q.y - 14 }, { x: cx, y: q.y + q.h + 14 });
    else if (q.w < 20) z.spots.push({ x: cx + dir * 20, y: cy }, { x: cx - dir * 20, y: cy });
    else z.spots.push({ x: cx, y: cy + q.h / 2 + 13 }, { x: cx, y: cy - q.h / 2 - 13 });
  }
  for (const b of f.blobs) if (Math.hypot(b.x - z.x, b.y - z.y) < R) z.spots.push({ x: b.x + dir * (b.r + 13), y: b.y }, { x: b.x - dir * (b.r + 13), y: b.y });
  for (const c of f.craters) if (Math.hypot(c.x - z.x, c.y - z.y) < R) z.spots.push({ x: c.x, y: c.y });
  for (let k = 0; k < 8; k++) z.spots.push({ x: z.x + Math.cos(k * 0.785) * 55, y: z.y + Math.sin(k * 0.785) * 55 });
  // 방 안에는 일부만 선다. 모두 들어앉으면 밖에서 밀어낼 길이 없다.
  let n = 0; const indoors = (p: Pos) => f.floors.some((r) => r.tone !== undefined && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h);
  z.spots = z.spots.filter((p) => p.x > 15 && p.y > 15 && p.x < f.w - 15 && p.y < f.h - 15
    && !f.walls.some((q) => q.tall && p.x > q.x - 10 && p.x < q.x + q.w + 10 && p.y > q.y - 10 && p.y < q.y + q.h + 10)
    && !(indoors(p) && n++ % 4));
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
export function route(g: Grid, ax: number, ay: number, bx: number, by: number): Pos[] {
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
  const pts: Pos[] = [];
  for (let c = e; c !== s && c >= 0; c = prev[c]) pts.unshift({ x: (c % g.cols + 0.5) * CELL, y: (((c / g.cols) | 0) + 0.5) * CELL });
  if (!g.block[cellOf(g, bx, by)]) pts.push({ x: bx, y: by });
  const out: Pos[] = [];
  let p = { x: ax, y: ay };
  for (let i = 0; i < pts.length;) {
    let j = Math.min(pts.length - 1, i + 14);
    while (j > i && !gridClear(g, p.x, p.y, pts[j].x, pts[j].y)) j--;
    out.push(pts[j]); p = pts[j]; i = j + 1;
  }
  return out;
}
