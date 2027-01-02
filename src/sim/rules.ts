import { modeWith } from './modes';
import { cleanMap, cleanPlatoon, cleanSeat } from './platoon';
import type { BotLevel, DivKind, MapSize, ModeId, NationRules, Rules, State, Tpl, Unit, World } from './types';

/** 편제: 대대 수로 정한다. 차례로 보병, 기갑, 포병사단 */
export const BASE: [Tpl, Tpl, Tpl] = [{ inf: 5, arm: 1, art: 2 }, { inf: 5, arm: 4, art: 1 }, { inf: 5, arm: 0, art: 3 }];
export const TPL_MAX: Tpl = { inf: 8, arm: 6, art: 4 };
/** 한 나라의 사단 수와 편제 가짓수 한도 */
export const DIV_MAX = 20, UNIT_MAX = 5;
const TANKS = [0, 10, 22, 33, 45, 57, 68], GUNS = [0, 14, 24, 34, 44];
/** 봇끼리 128판씩 붙여 표준과 승률이 비슷하게 맞췄다. */
/** art는 기갑을 뺀 사단이 n개일 때 포병사단으로 만들 수 */
export interface Preset { id: string; name: string; tpl: [Tpl, Tpl, Tpl]; art(n: number): number }
const few = (n: number) => (n >= 3 ? 1 : 0), none = () => 0;
export const PRESETS: Preset[] = [
  { id: 'base', name: '표준', tpl: BASE, art: few },
  { id: 'inf', name: '보병 중심', tpl: [{ inf: 7, arm: 0, art: 1 }, { inf: 6, arm: 3, art: 1 }, BASE[2]], art: none },
  { id: 'arm', name: '기갑 중심', tpl: [{ inf: 5, arm: 2, art: 1 }, { inf: 4, arm: 6, art: 1 }, BASE[2]], art: none },
  { id: 'art', name: '포병 중심', tpl: [BASE[0], BASE[1], { inf: 5, arm: 0, art: 4 }], art: (n) => Math.ceil(n / 2) },
];

/** 가득 채웠을 때의 병력, 전차, 포 */
export const tplCap = (t: Tpl): [number, number, number] => [t.inf * 20, TANKS[t.arm], GUNS[t.art]];
/** 화면에 보여 줄 세기. 평야에서 지휘관 능력이 보통일 때 */
export function tplStats(t: Tpl) {
  const [m, k, g] = tplCap(t);
  return { atk: Math.round(m * 0.6 + g * 1.3 + k * 2.4), def: Math.round(m * 0.85 + g * 1.1 + k * 1.1), cost: Math.round(m * 0.5 + k * 1.4 + g * 1.2), fast: t.arm >= 4 };
}
type Who = { side: number; kind: DivKind; tpl?: number };
const KIND_NO: Record<DivKind, number> = { inf: 0, armor: 1, art: 2 };
/** 편제 번호가 없는 예전 사단은 보병이 0번, 기갑이 1번이다. */
export const tplOf = (S: State, d: Who): Tpl => { const i = d.tpl ?? KIND_NO[d.kind]; return S.rules?.nations[d.side].army[i] ?? BASE[i] ?? BASE[0]; };
const CAPS = BASE.map(tplCap);
export const capOf = (S: State, d: Who): [number, number, number] => (S.rules ? tplCap(tplOf(S, d)) : CAPS[KIND_NO[d.kind]]);
/** 전차 대대가 셋 이상이면 기갑사단이라고 부른다. */
export const isArmor = (t: Tpl) => t.arm >= 3;
/** 기갑이 아니면서 포병 대대가 셋 이상이면 포병사단이다. */
export const kindOfTpl = (t: Tpl): DivKind => (isArmor(t) ? 'armor' : t.art >= 3 ? 'art' : 'inf');
export const KIND_NAME: Record<DivKind, string> = { inf: '보병사단', armor: '기갑사단', art: '포병사단' };
export const prodRate = (S: State, side: number) => (S.rules?.nations[side].prod ?? 100) / 100;
export const airMax = (S: State, side: number) => S.rules?.nations[side].air ?? 2;

export const armyCount = (n: Pick<NationRules, 'army'>) => n.army.reduce((a, u) => a + u.n, 0);
/** 사단 차례마다 어느 편제가 들어가는지. 1군단이 앞쪽 절반이다. */
export function slotTypes(army: Unit[]): number[] {
  const divN = armyCount({ army }), half = Math.ceil(divN / 2);
  // 기갑은 두 군단의 두 번째 자리부터 번갈아 들어간다.
  const slots = Array.from({ length: half }, (_, i) => [(i + 1) % half, half + ((i + 1) % Math.max(1, divN - half))]).flat().filter((i, k, a) => i < divN && a.indexOf(i) === k), types = Array<number>(divN).fill(-1);
  const all = army.flatMap((u, k) => Array<number>(u.n).fill(k)), rest = all.filter((k) => !isArmor(army[k]));
  all.filter((k) => isArmor(army[k])).forEach((k, i) => { types[slots[i]] = k; });
  // 보병 편제가 여럿이면 두 군단에 번갈아 나눈다.
  const spots2 = [...Array(divN).keys()].filter((i) => types[i] < 0), order = [...spots2.filter((i) => i < half), ...spots2.filter((i) => i >= half)];
  const lead = spots2.filter((i) => i < half).length, zip = Array.from({ length: Math.max(lead, order.length - lead) }, (_, i) => [i < lead ? order[i] : -1, order[lead + i] ?? -1]).flat().filter((i) => i >= 0);
  rest.forEach((k, i) => { types[zip[i]] = k; });
  return types;
}
export const divKinds = (n: Pick<NationRules, 'army'>): DivKind[] => slotTypes(n.army).map((k) => kindOfTpl(n.army[k]));
/** 편제 묶음으로 사단 all개를 꾸린다. 그중 arm개가 기갑이다. */
export const fill = (p: Preset, all: number, arm: number): Unit[] => {
  const g = p.art(all - arm);
  return [{ ...p.tpl[0], n: all - arm - g }, { ...p.tpl[1], n: arm }, ...(g ? [{ ...p.tpl[2], n: g }] : [])];
};
const baseArmy = (divs: number): Unit[] => fill(PRESETS[0], divs, Math.min(2, Math.floor(divs / 2)));
const PCT = { atk: 100, def: 100, speed: 100, heal: 100, org: 90, fill: 100, dig: 30, hp: 100, wait: 100 };
/** 백분율로 정하는 값의 범위 */
export const PCT_RANGE: Record<keyof typeof PCT, [number, number]> = { atk: [25, 300], def: [25, 300], speed: [25, 300], heal: [0, 300], org: [20, 100], fill: [20, 150], dig: [0, 100], hp: [25, 400], wait: [0, 300] };
export const ALL_RANGE: Record<'shell' | 'men' | 'time', [number, number]> = { shell: [0, 300], men: [25, 300], time: [50, 200] };
/** 모드가 정한 기본 병력에서 출발한다. */
export function baseRules(mode: ModeId, w?: World | null, size?: MapSize): Rules {
  const m = modeWith(mode, w, size);
  return {
    days: m.days, raids: 2, shell: 100, men: 100, time: 100,
    nations: m.nations.map((n, i) => ({ army: baseArmy(n.divs), prod: 100, stock: 1, air: 2, staff: 1, bot: -1, ...PCT, dig: m.holdout === i ? 80 : 30, seats: {}, plats: {} })),
  };
}
const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : or);
export const cleanLevel = (v: unknown) => num(v, 0, 3, 1) as BotLevel;
/** 저장해 둔 값이나 남이 보낸 값을 쓸 수 있는 범위로 다듬는다. */
export function cleanRules(x: unknown, mode: ModeId, w?: World | null, size?: MapSize): Rules {
  const base = baseRules(mode, w, size), o = (x ?? {}) as Partial<Rules>;
  return {
    days: num(o.days, 2, 120, base.days), raids: num(o.raids, 0, 3, 2),
    shell: num(o.shell, ...ALL_RANGE.shell, 100), men: num(o.men, ...ALL_RANGE.men, 100), time: num(o.time, ...ALL_RANGE.time, 100),
    nations: base.nations.map((b, i) => {
      const n = ((Array.isArray(o.nations) ? o.nations[i] : null) ?? {}) as Partial<NationRules> & { inf?: unknown; armor?: unknown; tpl?: unknown };
      // 편제가 둘뿐이던 때의 설정도 읽는다.
      const raw: unknown[] = Array.isArray(n.army) && n.army.length ? n.army.slice(0, UNIT_MAX) : Array.isArray(n.tpl) ? [{ ...n.tpl[0], n: n.inf }, { ...n.tpl[1], n: n.armor }] : b.army;
      let left = DIV_MAX;
      const army = raw.map((u, k) => {
        const q = (u ?? {}) as Partial<Unit>, d = b.army[k] ?? { ...BASE[0], n: 1 }, c = Math.min(left, num(q.n, 0, DIV_MAX, d.n));
        left -= c;
        return { inf: num(q.inf, 1, TPL_MAX.inf, d.inf), arm: num(q.arm, 0, TPL_MAX.arm, d.arm), art: num(q.art, 0, TPL_MAX.art, d.art), n: c };
      });
      if (DIV_MAX - left < 1) army[0].n = 1;
      const pct = Object.fromEntries(Object.entries(PCT_RANGE).map(([k, [lo, hi]]) => [k, num(n[k as 'dig'], lo, hi, b[k as 'dig'])])) as Record<keyof typeof PCT_RANGE, number>;
      return {
        army, prod: num(n.prod, 0, 1000, 100), stock: num(n.stock, 0, 2, 1), air: num(n.air, 0, 6, 2), staff: num(n.staff, 0, 2, 1), bot: num(n.bot, -1, 3, -1) as NationRules['bot'], ...pct,
        seats: cleanMap(n.seats, 3 + armyCount({ army }), cleanSeat), plats: cleanMap(n.plats, armyCount({ army }), cleanPlatoon),
      };
    }),
  };
}
/** 모드와 세부 설정을 합쳐 이 나라의 사단 수를 센다. */
export const divCount = (mode: ModeId, rules: Rules | null | undefined, side: number, w?: World | null, size?: MapSize) => (rules?.nations[side] ? armyCount(rules.nations[side]) : modeWith(mode, w, size).nations[side]?.divs ?? 1);
/** 이 나라가 꾸릴 편제 */
export const armyOf = (mode: ModeId, rules: Rules | null | undefined, side: number, w?: World | null, size?: MapSize): Unit[] => rules?.nations[side]?.army ?? baseArmy(modeWith(mode, w, size).nations[side].divs);
