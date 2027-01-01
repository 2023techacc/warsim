import { modeOf } from './modes';
import type { ModeId, NationRules, Rules, State, Tpl } from './types';

/** 편제: 대대 수로 정한다. 기본값이 예전부터 쓰던 사단과 똑같다. */
export const BASE: [Tpl, Tpl] = [{ inf: 5, arm: 1, art: 2 }, { inf: 5, arm: 4, art: 1 }];
export const TPL_MAX: Tpl = { inf: 8, arm: 6, art: 4 };
export const DIV_MAX = 14;
const TANKS = [0, 10, 22, 33, 45, 57, 68], GUNS = [0, 14, 24, 34, 44];
/** 봇끼리 128판씩 붙여 표준과 승률이 비슷하게 맞췄다. */
export const PRESETS: { id: string; name: string; tpl: [Tpl, Tpl] }[] = [
  { id: 'base', name: '표준', tpl: BASE },
  { id: 'inf', name: '보병 중심', tpl: [{ inf: 7, arm: 0, art: 1 }, { inf: 6, arm: 3, art: 1 }] },
  { id: 'arm', name: '기갑 중심', tpl: [{ inf: 5, arm: 2, art: 1 }, { inf: 4, arm: 6, art: 1 }] },
  { id: 'art', name: '포병 중심', tpl: [{ inf: 5, arm: 0, art: 3 }, { inf: 5, arm: 4, art: 1 }] },
];

/** 가득 채웠을 때의 병력, 전차, 포 */
export const tplCap = (t: Tpl): [number, number, number] => [t.inf * 20, TANKS[t.arm], GUNS[t.art]];
/** 화면에 보여 줄 세기. 평야에서 지휘관 능력이 보통일 때 */
export function tplStats(t: Tpl) {
  const [m, k, g] = tplCap(t);
  return { atk: Math.round(m * 0.6 + g * 1.3 + k * 2.4), def: Math.round(m * 0.85 + g * 1.1 + k * 1.1), cost: Math.round(m * 0.5 + k * 1.4 + g * 1.2), fast: t.arm >= 4 };
}
type Who = { side: number; kind: 'inf' | 'armor' };
export const tplOf = (S: State, d: Who): Tpl => (S.rules?.nations[d.side].tpl ?? BASE)[d.kind === 'armor' ? 1 : 0];
const CAPS = BASE.map(tplCap);
export const capOf = (S: State, d: Who): [number, number, number] => (S.rules ? tplCap(tplOf(S, d)) : CAPS[d.kind === 'armor' ? 1 : 0]);
export const prodRate = (S: State, side: number) => (S.rules?.nations[side].prod ?? 100) / 100;
export const airMax = (S: State, side: number) => S.rules?.nations[side].air ?? 2;

export const armyCount = (n: NationRules) => n.inf + n.armor;
/** 모드가 정한 기본 병력에서 출발한다. */
export function baseRules(mode: ModeId): Rules {
  const m = modeOf(mode);
  return { days: m.days, nations: m.nations.map((n) => ({ inf: n.divs - 2, armor: 2, tpl: structuredClone(BASE), prod: 100, stock: 1, air: 2, staff: 1 })) };
}
const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : or);
/** 저장해 둔 값이나 남이 보낸 값을 쓸 수 있는 범위로 다듬는다. */
export function cleanRules(x: unknown, mode: ModeId): Rules {
  const base = baseRules(mode), o = (x ?? {}) as Partial<Rules>;
  return {
    days: num(o.days, 6, 90, base.days),
    nations: base.nations.map((b, i) => {
      const n = ((Array.isArray(o.nations) ? o.nations[i] : null) ?? {}) as Partial<NationRules>;
      let inf = num(n.inf, 0, DIV_MAX, b.inf); const armor = num(n.armor, 0, 8, b.armor);
      inf = Math.max(2 - armor, Math.min(DIV_MAX - armor, inf));
      const tpl = b.tpl.map((t, k) => { const q = ((Array.isArray(n.tpl) ? n.tpl[k] : null) ?? {}) as Partial<Tpl>; return { inf: num(q.inf, 2, TPL_MAX.inf, t.inf), arm: num(q.arm, 0, TPL_MAX.arm, t.arm), art: num(q.art, 0, TPL_MAX.art, t.art) }; }) as [Tpl, Tpl];
      return { inf, armor, tpl, prod: num(n.prod, 25, 400, 100), stock: num(n.stock, 0, 2, 1), air: num(n.air, 0, 6, 2), staff: num(n.staff, 0, 2, 1) };
    }),
  };
}
/** 모드와 세부 설정을 합쳐 이 나라의 사단 수를 센다. */
export const divCount = (mode: ModeId, rules: Rules | null | undefined, side: number) => (rules?.nations[side] ? armyCount(rules.nations[side]) : modeOf(mode).nations[side].divs);
