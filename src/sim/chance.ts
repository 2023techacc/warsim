import { cleanQuick, tankOk, type QuickRules, type QuickSide } from './bridge';
import { rand, type RngBox } from './rng';
import { DIV_MAX, PCT_RANGE, TPL_MAX, armyCount, tplCap } from './rules';
import type { NationRules, PlatoonRules, Rules, SeatRules, SquadRules, Unit } from './types';
import type { TacKind, TSide } from '../tac/types';
import { MEN_MAX, SQUAD_MAX, cleanMap, cleanPlatoon, stdPlatoon } from './platoon';

/** 세부 설정을 무작위로 채운다. wild는 아무 숫자나, twin은 하나를 뽑아 모두 똑같이, even은 서로 다르지만 힘이 비슷하게, mild는 기본값에서 조금만. */
export type Luck = 'wild' | 'twin' | 'even' | 'mild';
export type Part = 'all' | 'army' | 'nation' | 'seat' | 'plat';
export const LUCKS: { id: Luck; name: string; desc: string }[] = [
  { id: 'even', name: '밸런스 랜덤', desc: '저마다 다르지만 힘은 비슷합니다.' },
  { id: 'twin', name: '똑같이 랜덤', desc: '아무 숫자나 뽑아 모두에게 똑같이 줍니다.' },
  { id: 'mild', name: '살짝 랜덤', desc: '기본값에서 조금씩만 달라집니다.' },
  { id: 'wild', name: '완전 랜덤', desc: '난이도까지 아무 숫자나 나옵니다. 한쪽이 크게 불리할 수 있습니다.' },
];

// ───────── 힘 어림 ─────────
/**
 * 무작위 설정끼리 봇을 붙인 결과(전쟁 1만 2천 판, 전투 9백 판)에 맞춘 값이다. 두 나라의 차이가 1이면 이길 확률이 73%, 2면 88%쯤 된다.
 * 봇 난이도는 넣지 않았고, 시작 참호는 승패에 거의 영향이 없어 뺐다.
 */
const W = { mass: 7.92, prod: 0.74, stock: 0.14, air: 0.15, atk: 2.95, def: 2.38, speed: 4.54, heal: 2.77, org: 3.47, fill: 4.22, skill: 1.74, fast: 1.65 };
export function warPower(n: NationRules): number {
  const N = armyCount(n), sum = (i: number) => n.army.reduce((a, u) => a + u.n * tplCap(u)[i], 0), mean = 0.57 + (n.staff - 1) * 0.25;
  let skill = 0;
  for (let i = 3; i < 3 + N; i++) { const own = n.seats[i]?.skill ?? -1; skill += own >= 0 ? own / 100 : mean; }
  const ln = (v: number) => Math.log(v / 100);
  return W.mass * Math.log(sum(0) + 1.41 * sum(1) + 2.1 * sum(2) + 44 * N) + W.prod * Math.log(n.prod / 100 + 0.018) + W.stock * n.stock + W.air * n.air + W.atk * ln(n.atk) + W.def * ln(n.def) + W.speed * ln(n.speed)
    + W.heal * Math.log(n.heal / 100 + 0.018) + W.org * n.org / 100 + W.fill * ln(n.fill) + W.skill * skill / N + W.fast * n.army.reduce((a, u) => a + (u.arm >= 4 ? u.n : 0), 0) / N;
}
const T = { tickets: 4.97, tanks: 0.64, strikes: 0.07, shells: 0.03, skill: 0.76, hp: 5.43, wait: -0.82, men: 6.39, mg: -0.3, at: 0.33, mortar: 1.49 };
const menOf = (p: PlatoonRules | undefined) => (p ?? stdPlatoon()).squads.reduce((a, q) => a.map((v, i) => v + q.men[i]), [0, 0, 0, 0]);
/** 소대의 머릿수와 병과가 전투에 주는 힘 */
export function platPower(p: PlatoonRules | undefined, tickets = 46): number {
  const m = menOf(p), n = m.reduce((a, b) => a + b, 0);
  return T.men * Math.log(n) + T.tickets * Math.log(tickets + 24 + n) + (T.mg * m[1] + T.at * m[2] + T.mortar * m[3]) / n;
}
export const tacPower = (q: QuickSide): number => platPower(q.plat, q.tickets) + T.tanks * q.tanks + T.strikes * q.strikes + T.shells * q.shells + T.skill * q.skill + T.hp * Math.log(q.hp / 100) + T.wait * Math.log(Math.max(5, q.wait) / 100);
/** 기본값과 견준 세기. 봇 난이도는 빼고 본다. */
export const grade = (d: number) => (d < -2 ? '매우 약함' : d < -0.7 ? '약함' : d <= 0.7 ? '보통' : d <= 2 ? '강함' : '매우 강함');

// ───────── 뽑기 ─────────
const int = (s: RngBox, lo: number, hi: number, by = 1) => lo + by * Math.floor(rand(s) * (Math.floor((hi - lo) / by) + 1));
/** 반으로 주는 것과 두 배가 되는 것이 비슷하게 나온다. */
const ratio = (s: RngBox, lo: number, hi: number, by = 5) => Math.round(lo * (hi / lo) ** rand(s) / by) * by;
const level = (s: RngBox) => int(s, 0, 3) as SeatRules['lv'];
const clip = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function army(s: RngBox, k: Luck, base: Unit[]): Unit[] {
  if (k === 'mild') {
    const out = base.map((u) => ({ inf: clip(u.inf + int(s, -1, 1), 2, TPL_MAX.inf), arm: clip(u.arm + int(s, -1, 1), 0, TPL_MAX.arm), art: clip(u.art + int(s, -1, 1), 0, TPL_MAX.art), n: Math.max(0, u.n + int(s, -1, 1)) }));
    if (!armyCount({ army: out })) out[0].n = 1;
    return out;
  }
  const wild = k !== 'even', was = armyCount({ army: base }), all = wild ? int(s, 1, DIV_MAX) : clip(Math.round(was * (0.65 + rand(s) * 0.85)), Math.min(2, was), DIV_MAX), kinds = int(s, 1, Math.min(wild ? 5 : 4, all));
  const out = Array.from({ length: kinds }, () => ({ inf: int(s, wild ? 1 : 3, TPL_MAX.inf), arm: int(s, 0, TPL_MAX.arm), art: int(s, 0, TPL_MAX.art), n: 1 }));
  for (let i = kinds; i < all; i++) out[int(s, 0, kinds - 1)].n++;
  return out;
}
type Nums = Omit<NationRules, 'army' | 'seats' | 'plats'>;
function nums(s: RngBox, k: Luck, b: NationRules): Nums {
  const R = PCT_RANGE;
  if (k === 'mild') {
    const near = (v: number, [lo, hi]: [number, number], d = 15) => clip(v + int(s, -d, d, 5), lo, hi);
    return { prod: near(b.prod, [0, 1000], 25), stock: b.stock, air: clip(b.air + int(s, -1, 1), 0, 6), staff: b.staff, bot: b.bot, atk: near(b.atk, R.atk), def: near(b.def, R.def), speed: near(b.speed, R.speed, 10), heal: near(b.heal, R.heal), org: near(b.org, R.org, 10), fill: near(b.fill, R.fill, 10), dig: near(b.dig, R.dig), hp: near(b.hp, R.hp), wait: near(b.wait, R.wait) };
  }
  if (k === 'even') return { prod: ratio(s, 50, 250, 10), stock: int(s, 0, 2), air: int(s, 0, 5), staff: int(s, 0, 2), bot: -1, atk: ratio(s, 70, 150), def: ratio(s, 70, 150), speed: ratio(s, 80, 125), heal: ratio(s, 60, 180), org: int(s, 70, 100, 5), fill: ratio(s, 70, 130), dig: int(s, 0, 80, 10), hp: 100, wait: ratio(s, 60, 170) };
  return { prod: ratio(s, 10, 1000, 10), stock: int(s, 0, 2), air: int(s, 0, 6), staff: int(s, 0, 2), bot: level(s), atk: ratio(s, ...R.atk), def: ratio(s, ...R.def), speed: ratio(s, ...R.speed), heal: int(s, ...R.heal, 5), org: int(s, ...R.org, 5), fill: ratio(s, ...R.fill), dig: int(s, ...R.dig, 5), hp: ratio(s, ...R.hp), wait: int(s, ...R.wait, 5) };
}
function seats(s: RngBox, k: Luck, n: number): NationRules['seats'] {
  const one = (): SeatRules => (k === 'mild' ? { lv: -1, aggr: int(s, 40, 65, 5), loyal: int(s, 55, 75, 5), skill: int(s, 50, 65, 5) }
    : k === 'even' ? { lv: -1, aggr: int(s, 10, 95, 5), loyal: int(s, 25, 100, 5), skill: int(s, 15, 100, 5) } : { lv: level(s), aggr: int(s, 0, 100, 5), loyal: int(s, 0, 100, 5), skill: int(s, 0, 100, 5) });
  return Object.fromEntries(Array.from({ length: n }, (_, i) => [i, one()]));
}
function squad(s: RngBox, n: number, lv: boolean): SquadRules {
  const men: SquadRules['men'] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) { const r = rand(s); men[lv ? int(s, 0, 3) : r < 0.52 ? 0 : r < 0.72 ? 1 : r < 0.92 ? 2 : 3]++; }
  return { lv: lv ? level(s) : -1, men, job: int(s, 0, 3) };
}
function plat(s: RngBox, k: Luck): PlatoonRules {
  const std = stdPlatoon();
  if (k === 'mild') { for (const q of std.squads) { const a = int(s, 0, 3), b = int(s, 0, 3); if (q.men[a] > 0) { q.men[a]--; q.men[b]++; } } return std; }
  if (k !== 'even') return { lv: level(s), squads: Array.from({ length: int(s, 1, SQUAD_MAX) }, () => squad(s, int(s, 1, MEN_MAX), true)) };
  const want = platPower(undefined);
  let best = std, gap = Infinity;
  for (let i = 0; i < 40 && gap > 0.12; i++) {
    const p: PlatoonRules = { lv: -1, squads: Array.from({ length: int(s, 2, SQUAD_MAX) }, () => squad(s, int(s, 3, MEN_MAX), false)) }, g = Math.abs(platPower(p) - want);
    if (g < gap) { gap = g; best = p; }
  }
  return best;
}
/** 한 나라를 뽑는다. now는 지금 값, base는 그 모드의 기본값 */
export function rollNation(s: RngBox, k: Luck, part: Part, now: NationRules, base: NationRules): NationRules {
  const has = (p: Part) => part === 'all' || part === p;
  const draw = (on: NationRules): NationRules => {
    const n = { ...on, ...(has('nation') ? nums(s, k, base) : {}), army: has('army') ? army(s, k, base.army) : on.army }, N = armyCount(n);
    return { ...n, seats: has('seat') ? seats(s, k, 3 + N) : on.seats, plats: on.plats };
  };
  const plats = (n: NationRules) => (has('plat') ? cleanMap(Array.from({ length: armyCount(n) }, () => plat(s, k)), armyCount(n), cleanPlatoon) : now.plats);
  if (k === 'wild' || k === 'twin') { const n = draw(now); return { ...n, plats: plats(n) }; }
  // 바꾼 부분이 기본값과 비슷한 힘을 내는 것을 찾는다. 밸런스 랜덤은 공격력과 방어력으로 남은 차이를 메운다.
  const from = { ...base, army: has('army') ? base.army : now.army, seats: {} }, want = warPower(from);
  let best = draw(from), gap = Infinity;
  for (let i = 0; i < 400 && gap > (k === 'even' ? 0.12 : 0.4); i++) {
    const n = draw(from);
    if (k === 'even' && has('nation')) {
      const k = Math.exp((want - warPower(n)) / (W.atk + W.def)), to = (v: number) => clip(Math.round(v * k / 5) * 5, 60, 170);
      n.atk = to(n.atk); n.def = to(n.def);
      n.hp = clip(Math.round(100 * (n.wait / 100) ** (-T.wait / T.hp) / 5) * 5, 60, 170);
    }
    const g = Math.abs(warPower(n) - want);
    if (g < gap) { gap = g; best = n; }
  }
  const { army: a, seats: q, plats: _, ...num } = best, out = { ...now, ...(has('nation') ? num : {}), army: a, seats: has('seat') ? q : now.seats };
  return { ...out, plats: plats(out) };
}
/** 나라 여럿을 한꺼번에 뽑는다. only가 있으면 그 나라만 */
export function rollRules(s: RngBox, k: Luck, part: Part, now: Rules, base: Rules, only = -1): Rules {
  const one = k === 'twin' ? rollNation(s, 'wild', part, now.nations[0], base.nations[0]) : null;
  const keep = { army: ['army'], nation: ['prod', 'stock', 'air', 'staff', 'bot', 'atk', 'def', 'speed', 'heal', 'org', 'fill', 'dig', 'hp', 'wait'], seat: ['seats'], plat: ['plats'] } as Record<Part, string[]>;
  return { ...now, nations: now.nations.map((n, i) => {
    if (only >= 0 && i !== only) return n;
    if (!one) return rollNation(s, k, part, n, base.nations[i]);
    return structuredClone(part === 'all' ? one : { ...n, ...Object.fromEntries(keep[part].map((f) => [f, one[f as keyof NationRules]])) });
  }) };
}

// ───────── 바로 전투 ─────────
export function rollQuick(s: RngBox, k: Luck, now: QuickRules, base: QuickRules, kind: TacKind, attacker: TSide, only = -1): QuickRules {
  const wild = (b: QuickSide): QuickSide => ({ ...b, tickets: ratio(s, 5, 300), tanks: int(s, 0, 6), strikes: int(s, 0, 9), shells: int(s, 0, 9), skill: int(s, 0, 2), bot: level(s), hp: ratio(s, ...PCT_RANGE.hp), wait: int(s, ...PCT_RANGE.wait, 5), plat: plat(s, 'wild') });
  const side = (i: TSide): QuickSide => {
    const b = base.sides[i], tank = tankOk(kind, attacker, i);
    if (k === 'wild' || k === 'twin') return wild(b);
    if (k === 'mild') { const near = (v: number, d: number, by = 1) => Math.max(0, v + int(s, -d, d, by)); return { ...b, tickets: near(b.tickets, 5), tanks: near(b.tanks, 1), strikes: near(b.strikes, 1), shells: near(b.shells, 1), hp: near(100, 15, 5), wait: near(100, 15, 5), plat: plat(s, k) }; }
    const want = tacPower(b);
    let best = b, gap = Infinity;
    for (let n = 0; n < 300 && gap > 0.12; n++) {
      const q: QuickSide = { ...b, tickets: Math.round(b.tickets * 0.45 * (2.2 / 0.45) ** rand(s)), tanks: tank ? int(s, 0, 4) : 0, strikes: int(s, 0, 4), shells: int(s, 0, 8), skill: int(s, 0, 2), hp: 100, wait: ratio(s, 50, 180), plat: plat(s, k) };
      q.hp = clip(Math.round(100 * Math.exp((want - tacPower(q)) / T.hp) / 5) * 5, 60, 170);
      const g = Math.abs(tacPower(q) - want);
      if (g < gap) { gap = g; best = q; }
    }
    return best;
  };
  const one = k === 'twin' ? side(0) : null;
  return cleanQuick({ ...now, sides: now.sides.map((q, i) => (only >= 0 && i !== only ? q : one ? structuredClone(one) : side(i as TSide))) }, kind, attacker);
}
