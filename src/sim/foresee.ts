import { apply, atkPower, battleOf, capitalOf, divsOf, dawn, enemiesAt, hostile, isFighting, ours, seatId, seatOfDiv, skillOf, step, visibleSet } from './engine';
import { thinkers } from './bots';
import { seatLevel } from './platoon';
import type { Div, Side, State, WorldMap } from './types';

/**
 * 최강 사단장들은 움직이기 전에 앞일을 그려 본다. 지금 형편을 베껴 서른 시간 뒤까지 돌려 보고, 그냥 둘 때보다 나아지는 움직임만 고른다.
 * 안 보이는 적은 자기 수도에 있다고 치고 주사위도 새로 굴리므로, 안개나 운을 엿보지는 않는다.
 */
const AHEAD = 30, TRIES = 3;
let dreaming = false;
type Idea = { who: number[]; to: number };
/** 나라마다 미리 생각해 둔 움직임. null은 그대로 두는 것 */
export type Plans = Map<Side, Idea | null>;

/** 이 사단이 미리 정한 움직임을 따르는 중인지 */
export const locked = (S: State, d: Div) => (d.lock ?? 0) > S.hour && d.loc !== d.lockTo;

export function foresee(S: State, M: WorldMap, side: Side, ready?: Idea | null) {
  if (dreaming) return;
  let x = ready;
  if (x === undefined) { const g = ponder(S, M, side); let r = g.next(); while (!r.done) r = g.next(); x = r.value; }
  if (x) act(S, M, x);
}
/** 최강 봇이 다음 시간에 앞일을 그려 볼 차례인지 */
export const willThink = (S: State) => S.hour > 0 && S.seats.some((s) => s.level === 'D' && !s.human && (S.hour + 1 + s.side) % 2 === 0 && !S.out[s.side] && seatLevel(S, s) === 3);
/**
 * 다음 한 시간의 생각을 조금씩 미리 해 둔다. 형편을 베껴서 하므로 S는 그대로이고, 끝나면 step에 넘길 것을 돌려준다.
 * 한꺼번에 step을 부른 것과 결과가 똑같다. 그사이 S가 바뀌었으면 버려야 한다.
 */
export function* planAhead(S: State, M: WorldMap): Generator<void, Plans> {
  const T = copy(S), out: Plans = new Map();
  dawn(T, M);
  for (const side of thinkers(T)) { const x = yield* ponder(T, M, side); out.set(side, x); if (x) act(T, M, x); }
  return out;
}
const copy = (S: State) => JSON.parse(JSON.stringify({ ...S, log: [], shells: [] })) as State;

function* ponder(S: State, M: WorldMap, side: Side): Generator<void, Idea | null> {
  if (S.hour < 2 || (S.hour + side) % 2) return null;
  const boss = (lv: 'S' | 'C', i: number) => S.seats[seatId(S, side, lv, i)].human;
  // 사람이 지휘하는 사단은 그 명령을 따른다.
  const free = boss('S', 0) ? [] : divsOf(S, side).filter((d) => d.alive && !seatOfDiv(S, d).human && !boss('C', d.corps) && seatLevel(S, seatOfDiv(S, d)) === 3 && !locked(S, d) && !(S.goal?.t === 'link' && S.goal.divs!.includes(d.id)) && !(battleOf(S, d.id)?.def ?? []).includes(d.id));
  if (!free.length) return null;
  const all = ideas(S, M, side, free);
  if (!all.length) return null;
  const at = ((S.hour >> 1) * TRIES) % all.length, some = Array.from({ length: Math.min(TRIES, all.length) }, (_, i) => all[(at + i) % all.length]);
  const base = yield* dream(S, M, side, null);
  let best: Idea | null = null, bs = base + 5;
  for (const x of some) { const v = yield* dream(S, M, side, x); if (v > bs) { bs = v; best = x; } }
  return best;
}

function ideas(S: State, M: WorldMap, side: Side, free: Div[]): Idea[] {
  const out: (Idea & { s: number })[] = [], near = [...new Set(free.flatMap((d) => M.provs[d.loc].adj))];
  for (const q of near) {
    const p = M.provs[q], foes = enemiesAt(S, q, side), t = free.filter((d) => p.adj.includes(d.loc) && !(d.moveTo >= 0 && isFighting(S, d))).sort((a, b) => atkPower(b, p, skillOf(S, seatOfDiv(S, b))) - atkPower(a, p, skillOf(S, seatOfDiv(S, a))));
    if (!t.length) continue;
    if (ours(S, q, side) && !foes.length) { if (p.adj.some((k) => !ours(S, k, side))) out.push({ who: [t[0].id], to: q, s: 0 }); continue; }
    for (let n = foes.length ? Math.min(2, t.length) : 1; n <= Math.min(3, t.length); n++) out.push({ who: t.slice(0, n).map((d) => d.id), to: q, s: p.vp + 2 });
  }
  for (const d of free) if (d.moveTo >= 0) out.push({ who: [d.id], to: d.loc, s: 1 });
  return out.sort((a, b) => b.s - a.s || a.to - b.to);
}
function act(S: State, M: WorldMap, x: Idea) {
  for (const i of x.who) {
    const d = S.divs[i], stay = d.loc === x.to;
    d.excuse = '';
    apply(S, M, d.seat, stay ? { t: 'halt', div: i } : { t: 'move', div: i, target: x.to });
    d.lock = S.hour + (stay ? 12 : 36); d.lockTo = stay ? -1 : x.to;
  }
}
function* dream(S: State, M: WorldMap, side: Side, x: Idea | null): Generator<void, number> {
  const T = copy(S), seen = visibleSet(S, M, side);
  T.rng = (S.seed ^ Math.imul(S.hour, 2654435761)) >>> 0;
  for (const q of T.seats) q.human = false;
  T.sides.forEach((s, i) => { if (hostile(S, i, side)) s.op = null; });
  for (const d of T.divs) if (d.alive && hostile(S, d.side, side) && !isFighting(S, d)) { d.moveTo = -1; d.path = []; d.prog = 0; d.order = null; if (!seen.has(d.loc)) d.loc = capitalOf(M, d.side).id; }
  if (x) act(T, M, x);
  const v0 = worth(T, M, side);
  for (let h = 0; h < AHEAD && T.winner === null; h++) {
    dreaming = true;
    try { step(T, M); } finally { dreaming = false; }
    yield;
  }
  return worth(T, M, side) - v0;
}
/** 도시와 땅, 그리고 양쪽에 남은 힘 */
function worth(S: State, M: WorldMap, side: Side): number {
  if (S.winner !== null) return S.winner === S.team[side] ? 1000 : S.winner < 0 ? 0 : -1000;
  let v = 0;
  for (const p of M.provs) v += (ours(S, p.id, side) ? 1 : -1) * (p.vp * 5 + 2);
  for (const d of S.divs) v += (hostile(S, d.side, side) ? -1 : 1) * (d.alive ? (d.men * 0.5 + d.tanks + d.guns) * 0.1 * (0.5 + d.org / 200) * (d.supplied ? 1 : 0.5) + 2 : 0);
  return v;
}
