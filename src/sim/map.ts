import { Delaunay } from 'd3-delaunay';
import { PROV_NAMES } from './text';
import { rand, range, shuffled } from './rng';
import type { Province, Pt, Side, Terrain, WorldMap } from './types';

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

/** 점대칭 지도를 만든다. 지형과 도시가 대칭이라 양쪽 조건이 같다. */
export function makeMap(seed: number): WorldMap {
  const s = { rng: seed };
  const names = shuffled(s, PROV_NAMES);
  const sea = new Set<string>();
  const cut = (c: number, r: number) => { sea.add(`${c},${r}`); sea.add(`${COLS - 1 - c},${ROWS - 1 - r}`); };
  cut(0, 0);
  if (rand(s) < 0.6) cut(0, 5);
  cut(2, rand(s) < 0.5 ? 0 : 5);

  const terr: Record<string, Terrain> = {};
  for (let c = 0; c < COLS / 2; c++) for (let r = 0; r < ROWS; r++) {
    const x = rand(s);
    const t: Terrain = x < 0.5 ? 'plain' : x < 0.77 ? 'forest' : 'hill';
    terr[`${c},${r}`] = t;
    terr[`${COLS - 1 - c},${ROWS - 1 - r}`] = t;
  }
  const vp: Record<string, number> = {};
  for (const [c, r, v] of [[1, 2, 10], [3, 1, 5], [3, 4, 5], [1, 4, 5]]) {
    for (const k of [`${c},${r}`, `${COLS - 1 - c},${ROWS - 1 - r}`]) { vp[k] = v; terr[k] = 'city'; }
  }

  const pts: Pt[] = [];
  const cellProv: number[] = [];
  const provs: Province[] = [];
  const W = OX * 2 + COLS * CW, H = OY * 2 + ROWS * CH;
  for (let r = -1; r <= ROWS; r++) for (let c = -1; c <= COLS; c++) {
    const k = `${c},${r}`;
    const land = c >= 0 && r >= 0 && c < COLS && r < ROWS && !sea.has(k);
    const j = land ? 27 : 20;
    pts.push([OX + (c + 0.5) * CW + range(s, -j, j), OY + (r + 0.5) * CH + range(s, -j, j)]);
    if (!land) { cellProv.push(-1); continue; }
    const id = provs.length;
    cellProv.push(id);
    const [x, y] = pts[pts.length - 1];
    provs.push({
      id, x, y, c, r, name: names[id], terrain: terr[k], vp: vp[k] ?? 0, adj: [],
      home: (c < COLS / 2 ? 0 : 1) as Side, capital: vp[k] === 10,
    });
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
  return { seed, w: W, h: H, provs, shapes, borders };
}
