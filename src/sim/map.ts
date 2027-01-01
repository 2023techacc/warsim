import { Delaunay } from 'd3-delaunay';
import { PROV_NAMES } from './text';
import { rand, range, shuffled } from './rng';
import type { Province, Pt, ShapeId, Side, Terrain, WorldMap } from './types';

const COLS = 10, ROWS = 6, CW = 124, CH = 122, OX = 80, OY = 64;

/** 두 꼭짓점 사이를 들쭉날쭉한 국경선으로. 같은 변이면 항상 같은 모양이 나온다. */
function roughen(a: Pt, b: Pt, seed: number, amp: number): Pt[] {
  const s = { rng: seed };
  const go = (p: Pt, q: Pt, d: number): Pt[] => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d === 0 || len < 9) return [q];
    const k = (rand(s) - 0.5) * amp * len;
    const m: Pt = [(p[0] + q[0]) / 2 - ((q[1] - p[1]) / len) * k, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / len) * k];
    return [...go(p, m, d - 1), ...go(m, q, d - 1)];
  };
  return [a, ...go(a, b, 4)];
}

interface Cell { x: number; y: number; land: boolean; terrain: Terrain; vp: number; home: Side; c: number; r: number }
/** 2인용 지도는 점대칭이라 (c, r)과 (9-c, 5-r)이 같다. */
const MASK: Partial<Record<ShapeId, string[]>> = {
  isles: ['.#.####...', '##.####.##', '###.##.###', '###.##.###', '##.####.##', '...####.#.'],
  lake: ['.#########', '##########', '####..####', '####..####', '##########', '#########.'],
};

/** 격자를 흔들어 만든 지도. 대칭이라 모든 나라의 조건이 같다. */
function gridCells(s: { rng: number }, shape: ShapeId): { cells: Cell[]; w: number; h: number } {
  const sea = new Set<string>();
  const quad = shape === 'quad', mask = MASK[shape];
  const twin = (c: number, r: number) => quad
    ? [[c, r], [COLS - 1 - c, r], [c, ROWS - 1 - r], [COLS - 1 - c, ROWS - 1 - r]]
    : [[c, r], [COLS - 1 - c, ROWS - 1 - r]];
  const cut = (c: number, r: number) => { for (const [a, b] of twin(c, r)) sea.add(`${a},${b}`); };
  if (mask) mask.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '.') sea.add(`${c},${r}`); }));
  else if (quad) { cut(0, 0); if (rand(s) < 0.5) cut(4, 0); }
  else {
    cut(0, 0);
    if (rand(s) < 0.6) cut(0, 5);
    cut(2, rand(s) < 0.5 ? 0 : 5);
  }
  const terr: Record<string, Terrain> = {}, vp: Record<string, number> = {};
  for (let c = 0; c < COLS / 2; c++) for (let r = 0; r < (quad ? ROWS / 2 : ROWS); r++) {
    const x = rand(s);
    const high = shape === 'highland' && c >= 3;
    const t: Terrain = high ? (x < 0.68 ? 'hill' : x < 0.82 ? 'forest' : 'plain') : x < 0.5 ? 'plain' : x < 0.77 ? 'forest' : 'hill';
    for (const [a, b] of twin(c, r)) terr[`${a},${b}`] = t;
  }
  for (const [c, r, v] of quad ? [[1, 1, 10], [3, 1, 5]] : [[1, 2, 10], [3, 1, 5], [3, 4, 5], [1, 4, 5]]) {
    for (const [a, b] of twin(c, r)) { vp[`${a},${b}`] = v; terr[`${a},${b}`] = 'city'; }
  }
  const cells: Cell[] = [];
  for (let r = -1; r <= ROWS; r++) for (let c = -1; c <= COLS; c++) {
    const k = `${c},${r}`;
    const land = c >= 0 && r >= 0 && c < COLS && r < ROWS && !sea.has(k);
    const j = land ? 27 : 20;
    cells.push({
      x: OX + (c + 0.5) * CW + range(s, -j, j), y: OY + (r + 0.5) * CH + range(s, -j, j), land, c, r,
      terrain: terr[k], vp: vp[k] ?? 0, home: (c < COLS / 2 ? 0 : 1) + (quad && r >= ROWS / 2 ? 2 : 0),
    });
  }
  return { cells, w: OX * 2 + COLS * CW, h: OY * 2 + ROWS * CH };
}

/** 세 나라용. 한 조각을 만들어 120도씩 돌린다. */
function triCells(s: { rng: number }): { cells: Cell[]; w: number; h: number } {
  const R = 1060 / 2, cells: Cell[] = [];
  [[72, 1], [180, 3], [290, 5], [400, 7], [508, 9], [620, 11]].forEach(([rad, n], ring) => {
    for (let i = 0; i < n; i++) {
      const land = ring < 4, j = land ? 24 : 16;
      const jx = range(s, -j, j), jy = range(s, -j, j), x = rand(s);
      const vp = ring === 2 && i === 2 ? 10 : (ring === 1 && i === 0) || (ring === 3 && i === 5) ? 5 : 0;
      const terrain: Terrain = vp ? 'city' : x < 0.5 ? 'plain' : x < 0.77 ? 'forest' : 'hill';
      for (let k = 0; k < 3; k++) {
        const mid = Math.PI + (k * Math.PI * 2) / 3, a = mid + ((i + 0.5) / n - 0.5) * ((Math.PI * 2) / 3);
        const px = rad * Math.cos(a - mid) + jx, py = rad * Math.sin(a - mid) + jy;
        cells.push({ x: R + px * Math.cos(mid) - py * Math.sin(mid), y: R + px * Math.sin(mid) + py * Math.cos(mid), land, terrain, vp, home: k, c: ring, r: i });
      }
    }
  });
  return { cells, w: R * 2, h: R * 2 };
}

export function makeMap(seed: number, shape: ShapeId = 'continent'): WorldMap {
  const s = { rng: seed };
  const names = shuffled(s, PROV_NAMES);
  const { cells, w: W, h: H } = shape === 'tri' ? triCells(s) : gridCells(s, shape);
  const pts: Pt[] = [], cellProv: number[] = [], provs: Province[] = [];
  for (const q of cells) {
    pts.push([q.x, q.y]);
    if (!q.land) { cellProv.push(-1); continue; }
    const id = provs.length;
    cellProv.push(id);
    provs.push({ id, x: q.x, y: q.y, c: q.c, r: q.r, name: names[id], terrain: q.terrain, vp: q.vp, adj: [], sea: [], home: q.home, capital: q.vp === 10 });
  }

  const vor = Delaunay.from(pts).voronoi([-200, -200, W + 200, H + 200]);
  const key = (p: Pt) => `${Math.round(p[0] * 4)},${Math.round(p[1] * 4)}`;
  const edges = new Map<string, { a: number; b: number; line: Pt[]; from: string; len: number }>();
  const shapes: Pt[][] = [];
  for (let i = 0; i < pts.length; i++) {
    const poly = vor.cellPolygon(i) as unknown as Pt[];
    const out: Pt[] = [];
    for (let k = 0; k < poly.length - 1; k++) {
      const a = poly[k], b = poly[k + 1];
      const ka = key(a), kb = key(b);
      const ek = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      let e = edges.get(ek);
      if (!e) {
        let h = seed;
        for (const ch of ek) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
        const len = Math.hypot(a[0] - b[0], a[1] - b[1]);
        e = { a: i, b: -1, line: roughen(a, b, h, 0.42), from: ka, len };
        edges.set(ek, e);
      } else e.b = i;
      const line = e.from === ka ? e.line : e.line.slice().reverse();
      for (let q = 0; q < line.length - 1; q++) out.push(line[q]);
    }
    if (cellProv[i] >= 0) shapes[cellProv[i]] = out;
  }
  const borders: WorldMap['borders'] = [];
  for (const e of edges.values()) {
    const a = cellProv[e.a], b = e.b >= 0 ? cellProv[e.b] : -1;
    if (a < 0 && b < 0) continue;
    borders.push(a >= 0 ? { a, b, line: e.line } : { a: b, b: -1, line: e.line });
    if (a >= 0 && b >= 0 && e.len > 16) { provs[a].adj.push(b); provs[b].adj.push(a); }
  }
  if (shape === 'isles') {
    // 바다를 사이에 둔 가까운 땅끼리는 해협으로 잇는다.
    for (const p of provs) for (const q of provs) {
      if (q.id <= p.id || p.r !== q.r || p.adj.includes(q.id) || Math.abs(p.c - q.c) !== 2 || provs.some((m) => m.r === p.r && m.c === (p.c + q.c) / 2)) continue;
      p.adj.push(q.id); q.adj.push(p.id); p.sea.push(q.id); q.sea.push(p.id);
    }
  }
  return { seed, shape, w: W, h: H, provs, shapes, borders };
}
