import { rand } from './rng';
import type { Province, Side, World } from './types';

/** 직접 짠 나라 구성. 도시만 나누면 나머지 땅은 가장 가까운 도시를 따라간다. */
export const MAX_NATIONS = 6;
export const citiesOf = (provs: Province[]) => provs.filter((p) => p.vp > 0);
const far = (a: Province, b: Province) => Math.hypot(a.x - b.x, a.y - b.y);
export const blankWorld = (n: number): World => ({ own: [], cap: Array(n).fill(0), ally: 0, team: Array(n).fill(-1) });

/** 도시마다 정한 주인에게서 땅을 넓혀 모든 지역의 주인을 정한다. 이어진 땅만 따라가므로 도시와 끊긴 조각이 생기지 않는다. */
export function paintLand(provs: Province[], city: Map<number, Side>) {
  const dist = provs.map((p) => (city.has(p.id) ? 0 : Infinity)), open = new Set(city.keys());
  for (const [p, s] of city) provs[p].home = s;
  while (open.size) {
    let u = -1;
    for (const q of open) if (u < 0 || dist[q] < dist[u]) u = q;
    open.delete(u);
    for (const v of provs[u].adj) {
      const d = dist[u] + far(provs[u], provs[v]) * (provs[u].sea.includes(v) ? 2.5 : 1);
      if (d < dist[v]) { dist[v] = d; provs[v].home = provs[u].home; open.add(v); }
    }
  }
}
/** 수도와 떨어진 땅이 있는지. 있으면 도시에서도 보급이 나온다. */
export function isSplit(provs: Province[], team: number[]): boolean {
  const seen = new Set<number>(), q = provs.filter((p) => p.capital).map((p) => p.id);
  q.forEach((p) => seen.add(p));
  while (q.length) { const u = q.pop()!; for (const v of provs[u].adj) if (!seen.has(v) && team[provs[v].home] === team[provs[u].home]) { seen.add(v); q.push(v); } }
  return seen.size < provs.length;
}

/** 수도를 서로 멀리 놓고 가까운 도시부터 번갈아 가져간다. s를 주면 무작위로, 나라 크기도 들쭉날쭉하게 나눈다. */
export function splitCities(cs: Province[], n: number, s?: { rng: number }): { own: Side[]; cap: number[] } {
  let cap: number[] = [];
  const gap = (xs: number[]) => Math.min(...xs.flatMap((a, i) => xs.slice(i + 1).map((b) => far(cs[a], cs[b]))));
  if (s) {
    for (let t = 0; t < 6; t++) {
      const left = cs.map((_, i) => i), c = Array.from({ length: n }, () => left.splice(Math.floor(rand(s) * left.length), 1)[0]);
      if (!cap.length || gap(c) > gap(cap)) cap = c;
    }
  } else {
    const mx = cs.reduce((a, c) => a + c.x, 0) / cs.length, my = cs.reduce((a, c) => a + c.y, 0) / cs.length;
    const best = (f: (i: number) => number) => cs.map((_, i) => i).filter((i) => !cap.includes(i)).sort((a, b) => f(b) - f(a))[0];
    cap.push(best((i) => Math.hypot(cs[i].x - mx, cs[i].y - my)));
    while (cap.length < n) cap.push(best((i) => Math.min(...cap.map((c) => far(cs[i], cs[c])))));
    cap.sort((a, b) => cs[a].x - cs[b].x);
  }
  const own: Side[] = cs.map(() => -1), want = cap.map(() => (s ? 0.35 + rand(s) : 1)), has = cap.map(() => 1);
  cap.forEach((c, i) => { own[c] = i; });
  for (let k = n; k < cs.length; k++) {
    const i = has.map((h, j) => [h / want[j], j]).sort((a, b) => a[0] - b[0])[0][1];
    const c = own.map((o, q) => [o < 0 ? Math.min(...own.flatMap((x, y) => (x === i ? [far(cs[q], cs[y])] : []))) : Infinity, q]).sort((a, b) => a[0] - b[0])[0][1];
    own[c] = i; has[i]++;
  }
  return { own, cap };
}

const int = (v: unknown, lo: number, hi: number, or: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? v as number : or);
/** 저장했거나 남이 보낸 구성을 다듬는다. 도시 수가 지도와 안 맞으면 새로 나눈다. */
export function fitWorld(x: unknown, provs: Province[]): World {
  const o = (x ?? {}) as Partial<World>, cs = citiesOf(provs), arr = (v: unknown) => (Array.isArray(v) ? v as unknown[] : []);
  const n = Math.max(2, Math.min(MAX_NATIONS, cs.length, arr(o.cap).length || 2));
  let own = arr(o.own).map((v) => int(v, 0, n - 1, -1)), cap = arr(o.cap).slice(0, n).map((v) => int(v, 0, cs.length - 1, -1));
  if (own.length !== cs.length || own.includes(-1) || cap.length !== n || cap.some((c, i) => own[c] !== i)) {
    const was = new Set(provs.map((p) => p.home));
    // 지도에 원래 있던 나라 수와 같으면 그 나라들을 그대로 쓴다.
    if (was.size === n && [...was].every((h) => h < n && cs.some((c) => c.capital && c.home === h))) { own = cs.map((c) => c.home); cap = Array.from({ length: n }, (_, i) => cs.findIndex((c) => c.capital && c.home === i)); }
    else ({ own, cap } = splitCities(cs, n));
  }
  let ally = int(o.ally, 2, n, 0);
  const team = Array.from({ length: n }, (_, i) => (ally ? int(arr(o.team)[i], 0, ally - 1, -1) : -1));
  if (ally && new Set(teamsOf({ own, cap, ally, team })).size < 2) { ally = 0; team.fill(-1); }
  return { own, cap, ally, team };
}
/** 나라마다 편 번호. 동맹에 안 든 나라는 혼자다. */
export const teamsOf = (w: World): number[] => w.cap.map((_, i) => (w.ally && w.team[i] >= 0 ? w.team.indexOf(w.team[i]) : i));
