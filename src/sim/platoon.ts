import type { BotLevel, Div, LevelPick, PlatoonRules, Seat, SeatRules, Side, SquadRules, State } from './types';
import { CLASSES, type Cls, type TacSquad } from '../tac/types';

/**
 * 사단마다 전투에 나가는 소대가 하나 있고, 소대는 분대로 나뉜다.
 * 난이도는 기본 설정 → 나라 → 지휘관 → 소대 → 분대 차례로 물려받고, 따로 정한 곳에서 바뀐다.
 */
export const SQUAD_MAX = 4, MEN_MAX = 8;
export const JOBS = ['알아서', '정면', '우회', '후방'];
const sq = (...men: number[]): SquadRules => ({ lv: -1, men: men as SquadRules['men'], job: 0 });
/** 표준 소대. 차례로 소총, 기관총, 대전차, 박격포 */
export const stdPlatoon = (): PlatoonRules => ({ lv: -1, squads: [sq(4, 1, 1, 0), sq(2, 1, 2, 1), sq(4, 1, 1, 0)] });
export const PLATOONS: { id: string; name: string; squads: SquadRules[] }[] = [
  { id: 'std', name: '표준', squads: stdPlatoon().squads },
  { id: 'rifle', name: '소총', squads: [sq(5, 1, 0, 0), sq(5, 0, 1, 0), sq(5, 1, 0, 0)] },
  { id: 'fire', name: '화력', squads: [sq(2, 3, 1, 0), sq(1, 2, 1, 2), sq(2, 3, 1, 0)] },
  { id: 'at', name: '대전차', squads: [sq(3, 1, 2, 0), sq(1, 1, 4, 0), sq(3, 1, 2, 0)] },
];
const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : or);
const level = (v: unknown) => num(v, -1, 3, -1) as LevelPick;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function cleanSquad(x: unknown, d: SquadRules): SquadRules {
  const o = (x ?? {}) as Partial<SquadRules>, raw = list(o.men);
  let left = MEN_MAX;
  const men = d.men.map((b, i) => { const n = Math.min(left, num(raw[i], 0, MEN_MAX, b)); left -= n; return n; }) as SquadRules['men'];
  if (left === MEN_MAX) men[0] = 1;
  return { lv: level(o.lv), men, job: num(o.job, 0, 3, 0) };
}
/** 표준과 똑같으면 저장할 것이 없어서 undefined */
export function cleanPlatoon(x: unknown): PlatoonRules | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const o = x as Partial<PlatoonRules>, std = stdPlatoon(), raw = list(o.squads).slice(0, SQUAD_MAX);
  const p = { lv: level(o.lv), squads: raw.length ? raw.map((q, i) => cleanSquad(q, std.squads[i % 3])) : std.squads };
  return JSON.stringify(p) === JSON.stringify(std) ? undefined : p;
}
export function cleanSeat(x: unknown): SeatRules | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const o = x as Partial<SeatRules>, s = { lv: level(o.lv), aggr: num(o.aggr, -1, 100, -1), loyal: num(o.loyal, -1, 100, -1), skill: num(o.skill, -1, 100, -1) };
  return s.lv < 0 && s.aggr < 0 && s.loyal < 0 && s.skill < 0 ? undefined : s;
}
/** 번호가 범위 안인 것만 다듬어 남긴다. */
export function cleanMap<T>(x: unknown, n: number, f: (v: unknown) => T | undefined): Record<number, T> {
  const out: Record<number, T> = {};
  if (x && typeof x === 'object') for (let i = 0; i < n; i++) { const v = Object.hasOwn(x, i) ? f((x as Record<number, unknown>)[i]) : undefined; if (v) out[i] = v; }
  return out;
}

// ───────── 난이도 물려받기 ─────────
/** 나라 전체의 난이도. 사람이 있는 편은 우리 편 난이도, 나머지는 상대 난이도를 따른다. */
export function botLevel(S: State, side: Side): BotLevel {
  const own = S.rules?.nations[side]?.bot ?? -1;
  if (own >= 0) return own as BotLevel;
  return S.players.some((p) => S.team[p.side] === S.team[side]) ? S.ally ?? 1 : S.level;
}
/** 세부 설정에서 지휘관을 가리키는 번호: 총사령관 0, 군단장 1과 2, 그다음부터 사단장 */
export const seatNo = (x: Pick<Seat, 'level' | 'idx'>) => (x.level === 'S' ? 0 : x.level === 'C' ? 1 + x.idx : 3 + x.idx);
export function seatLevel(S: State, seat: Seat): BotLevel {
  const own = S.rules?.nations[seat.side]?.seats[seatNo(seat)]?.lv ?? -1;
  return own >= 0 ? own as BotLevel : botLevel(S, seat.side);
}
const platoonOf = (S: State, d: Div) => S.rules?.nations[d.side]?.plats[d.num - 1];
export function platoonLevel(S: State, d: Div): BotLevel {
  const own = platoonOf(S, d)?.lv ?? -1;
  return own >= 0 ? own as BotLevel : seatLevel(S, S.seats[d.seat]);
}
/** 소총부터 한 명씩 번갈아 세워서, 작은 전투에서 앞에서부터 잘라도 병과가 고루 남는다. */
export function roster(men: SquadRules['men']): Cls[] {
  const left = men.slice(), out: Cls[] = [];
  while (left.some((n) => n > 0)) CLASSES.forEach((c, i) => { if (left[i]-- > 0) out.push(c); });
  return out;
}
export const toSquads = (p: PlatoonRules | undefined, lv: BotLevel): TacSquad[] => {
  const base = p && p.lv >= 0 ? p.lv as BotLevel : lv, std = JSON.stringify(p?.squads.map((q) => q.men)) === JSON.stringify(stdPlatoon().squads.map((q) => q.men));
  // 병과를 안 바꿨으면 전투 종류에 맞춘 기본 구성을 쓴다.
  return p ? p.squads.map((q) => ({ lv: q.lv >= 0 ? q.lv as BotLevel : base, ...(std ? {} : { men: roster(q.men) }), ...(q.job ? { job: q.job } : {}) })) : Array.from({ length: 3 }, () => ({ lv: base }));
};
/** 전투에 나갈 분대. 사단이 여럿이면 번갈아 내보낸다. 모두 기본이면 undefined */
export function squadsFor(S: State, ds: Div[], bot: BotLevel): TacSquad[] | undefined {
  const all = ds.map((d) => toSquads(platoonOf(S, d), platoonLevel(S, d))), n = Math.max(0, ...all.map((x) => x.length)), out: TacSquad[] = [], mix = new Set(ds.map((d) => d.side)).size > 1;
  for (let i = 0; i < n; i++) all.forEach((x, k) => { if (x[i] && out.length < n) out.push(mix ? { ...x[i], nation: ds[k].side } : x[i]); });
  return !mix && n === 3 && out.every((q) => q.lv === bot && !q.men && !q.job) ? undefined : out;
}
