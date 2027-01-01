import { modeWith } from './modes';
import type { ModeId, NationRules, Rules, State, Tpl, Unit, World } from './types';

/** 편제: 대대 수로 정한다. 기본값이 예전부터 쓰던 사단과 똑같다. */
export const BASE: [Tpl, Tpl] = [{ inf: 5, arm: 1, art: 2 }, { inf: 5, arm: 4, art: 1 }];
export const TPL_MAX: Tpl = { inf: 8, arm: 6, art: 4 };
/** 한 나라의 사단 수와 편제 가짓수 한도 */
export const DIV_MAX = 20, UNIT_MAX = 5;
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
type Who = { side: number; kind: 'inf' | 'armor'; tpl?: number };
/** 편제 번호가 없는 예전 사단은 보병이 0번, 기갑이 1번이다. */
export const tplOf = (S: State, d: Who): Tpl => { const i = d.tpl ?? (d.kind === 'armor' ? 1 : 0); return S.rules?.nations[d.side].army[i] ?? BASE[i] ?? BASE[0]; };
const CAPS = BASE.map(tplCap);
export const capOf = (S: State, d: Who): [number, number, number] => (S.rules ? tplCap(tplOf(S, d)) : CAPS[d.kind === 'armor' ? 1 : 0]);
/** 전차 대대가 셋 이상이면 기갑사단이라고 부른다. */
export const isArmor = (t: Tpl) => t.arm >= 3;
export const prodRate = (S: State, side: number) => (S.rules?.nations[side].prod ?? 100) / 100;
export const airMax = (S: State, side: number) => S.rules?.nations[side].air ?? 2;

export const armyCount = (n: NationRules) => n.army.reduce((a, u) => a + u.n, 0);
const baseArmy = (divs: number): Unit[] => { const k = Math.min(2, Math.floor(divs / 2)); return [{ ...BASE[0], n: divs - k }, { ...BASE[1], n: k }]; };
/** 모드가 정한 기본 병력에서 출발한다. */
export function baseRules(mode: ModeId, w?: World | null): Rules {
  const m = modeWith(mode, w);
  return { days: m.days, nations: m.nations.map((n) => ({ army: baseArmy(n.divs), prod: 100, stock: 1, air: 2, staff: 1 })) };
}
const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : or);
/** 저장해 둔 값이나 남이 보낸 값을 쓸 수 있는 범위로 다듬는다. */
export function cleanRules(x: unknown, mode: ModeId, w?: World | null): Rules {
  const base = baseRules(mode, w), o = (x ?? {}) as Partial<Rules>;
  return {
    days: num(o.days, 6, 90, base.days),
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
      return { army, prod: num(n.prod, 25, 400, 100), stock: num(n.stock, 0, 2, 1), air: num(n.air, 0, 6, 2), staff: num(n.staff, 0, 2, 1) };
    }),
  };
}
/** 모드와 세부 설정을 합쳐 이 나라의 사단 수를 센다. */
export const divCount = (mode: ModeId, rules: Rules | null | undefined, side: number, w?: World | null) => (rules?.nations[side] ? armyCount(rules.nations[side]) : modeWith(mode, w).nations[side]?.divs ?? 1);
/** 이 나라가 꾸릴 편제 */
export const armyOf = (mode: ModeId, rules: Rules | null | undefined, side: number, w?: World | null): Unit[] => rules?.nations[side]?.army ?? baseArmy(modeWith(mode, w).nations[side].divs);
