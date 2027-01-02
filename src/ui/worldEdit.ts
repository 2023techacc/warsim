import { makeMap } from '../sim/map';
import { MAX_NATIONS, blankWorld, citiesOf, fitWorld, splitCities, teamsOf } from '../sim/world';
import type { World, WorldMap } from '../sim/types';
import type { Cfg } from './session';

/** 나라 구성 단추 하나를 누른 결과. 글이면 안 되는 까닭이다. */
export function editWorld(c: Cfg, M: WorldMap, v: string): World | string {
  const w = structuredClone(c.world ?? M.world ?? blankWorld(2)), cs = citiesOf(M.provs), n = w.cap.length, [k, a] = v.split(/[:=]/), x = Number(a);
  const far = (i: number, j: number) => Math.hypot(cs[i].x - cs[j].x, cs[i].y - cs[j].y), held = (s: number) => w.own.flatMap((o, i) => (o === s ? [i] : []));
  const close = (i: number, js: number[]) => js.slice().sort((p, q) => far(i, p) - far(i, q))[0];
  /** 도시를 넘긴다. 수도였으면 남은 도시로 옮긴다. */
  const give = (i: number, to: number) => {
    const from = w.own[i], rest = held(from).filter((q) => q !== i);
    w.own[i] = to;
    if (w.cap[from] === i && rest.length) w.cap[from] = close(i, rest);
  };
  if (k === 'n' && x > 0) {
    if (n >= MAX_NATIONS) return `나라는 ${MAX_NATIONS}개까지 만들 수 있습니다.`;
    const big = w.cap.map((_, i) => i).sort((p, q) => held(q).length - held(p).length)[0], mine = held(big).filter((i) => i !== w.cap[big]);
    if (!mine.length) return '나눠 줄 도시가 없습니다.';
    const i = mine.sort((p, q) => far(q, w.cap[big]) - far(p, w.cap[big]))[0];
    give(i, n); w.cap.push(i); w.team.push(-1);
  } else if (k === 'n') {
    if (n <= 2) return '나라는 둘 이상이어야 합니다.';
    const keep = w.own.flatMap((o, i) => (o === n - 1 ? [] : [i]));
    for (const i of held(n - 1)) w.own[i] = w.own[close(i, keep)];
    w.cap.pop(); w.team.pop();
    if (w.ally > n - 1) { w.ally = n - 1; w.team = w.team.map((t) => (t >= w.ally ? -1 : t)); }
  } else if (k === 'put') {
    const [city, to] = a.split('.').map(Number);
    if (!(city >= 0 && city < cs.length && to >= 0 && to < n)) return '';
    if (w.own[city] === to) w.cap[to] = city;
    else if (held(w.own[city]).length < 2) return '그 나라의 마지막 도시입니다. 없애려면 나라 수를 줄이십시오.';
    else give(city, to);
  } else if (k === 'even') Object.assign(w, splitCities(cs, n));
  else if (k === 'random') Object.assign(w, splitCities(cs, n, { rng: (Math.random() * 1e9) | 0 }));
  else if (k === 'ally') {
    if (x && n < 3) return '동맹전은 나라가 셋 이상이어야 합니다.';
    w.ally = x ? 2 : 0; w.team = w.cap.map((_, i) => (x ? i % 2 : -1));
  } else if (k === 'add') { if (w.ally < n) w.ally++; }
  else if (k === 'del') { if (w.ally > 2) { w.ally--; w.team = w.team.map((t) => (t === x ? -1 : t > x ? t - 1 : t)); } }
  else if (k === 'join') {
    const [to, who] = a.split('.').map(Number);
    if (!(who >= 0 && who < n && to >= 0 && to < w.ally)) return '';
    w.team[who] = w.team[who] === to ? -1 : to;
  }
  if (w.ally && new Set(teamsOf(w)).size < 2) return k === 'n' ? { ...w, ally: 0, team: w.cap.map(() => -1) } : '모두 한편이면 싸울 상대가 없습니다.';
  return fitWorld(w, M.provs);
}
/** 지도가 바뀌었으면 그 지도에 맞게 구성을 고친다. 도시 수가 같아도 지도가 다르면 새로 나눈다. */
export function refit(c: Cfg, moved: boolean) {
  const natural = blankWorld(makeMap(c.seed, c.shape, null, c.size).provs.reduce((a, p) => Math.max(a, p.home + 1), 2));
  // 나라 수를 아직 안 건드렸으면 그 지도에 원래 있던 나라 수로 시작한다.
  const w = !c.world || (moved && c.world.cap.length === 2) ? natural : c.world;
  c.world = makeMap(c.seed, c.shape, moved ? { ...w, own: [] } : w, c.size).world!;
}
