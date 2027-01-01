import { baseQuick, cleanQuick, type QuickRules } from '../sim/bridge';
import { modeOf } from '../sim/modes';
import { BASE, PRESETS, UNIT_MAX, baseRules, cleanRules, isArmor } from '../sim/rules';
import type { Rules, Tpl, Unit } from '../sim/types';
import type { Cfg } from './session';
import { refit } from './worldEdit';

/** 세부 설정에서 보고 있는 나라 */
export const view = { tab: 0 };
/** 보병과 기갑 편제를 한꺼번에 바꾼다. 사단 수는 그대로 둔다. */
const preset = (army: Unit[], t: [Tpl, Tpl]): Unit[] => {
  const arm = army.filter(isArmor).reduce((a, u) => a + u.n, 0), all = army.reduce((a, u) => a + u.n, 0);
  return [{ ...t[0], n: all - arm }, { ...t[1], n: arm }];
};
export const isPreset = (army: Unit[], t: [Tpl, Tpl]) => JSON.stringify(preset(army, t)) === JSON.stringify(army);
/** 단추 하나를 누른 결과. 화면만 바뀌면 null */
export function editRules(c: Cfg, v: string, saved: unknown): { rules: Rules | null } | null {
  if (v === 'off') return { rules: null };
  if (v === 'on') return { rules: c.rules ?? cleanRules(saved ?? baseRules(c.mode, c.world), c.mode, c.world) };
  if (v.startsWith('tab=')) { view.tab = Number(v.slice(4)); return null; }
  if (!c.rules) return null;
  const R = structuredClone(c.rules), [path, arg] = v.split(/[:=]/), by = Number(arg);
  if (path === 'days') R.days += by;
  else {
    const [i, k, u, f] = path.split('.'), n = R.nations[Number(i)], t = n?.army[Number(u)];
    if (!n) return null;
    if (k === 'same') R.nations = R.nations.map(() => structuredClone(n));
    else if (k === 'preset') n.army = preset(n.army, PRESETS.find((p) => p.id === arg)?.tpl ?? BASE);
    else if (k === 'add') { if (n.army.length < UNIT_MAX) n.army.push({ inf: 4, arm: 2, art: 2, n: 1 }); }
    else if (k === 'del') { if (n.army.length > 1) n.army.splice(Number(u), 1); }
    else if (k === 'u' && t) t[f as keyof Unit] += by;
    else if (k === 'stock' || k === 'staff') n[k] = by;
    else if (k === 'prod' || k === 'air') n[k] += by;
  }
  return { rules: cleanRules(R, c.mode, c.world) };
}
export function editQuick(c: Cfg, v: string): { qrules: QuickRules | null } {
  if (v === 'off') return { qrules: null };
  const R = structuredClone(c.qrules ?? baseQuick(c.tac, c.attacker)), [path, arg] = v.split(/[:=]/), by = Number(arg);
  const [i, k] = path.split('.'), s = R.sides[Number(i)];
  if (path === 'time') R.time += by;
  else if (s && k === 'skill') s.skill = by;
  else if (s && (k === 'tickets' || k === 'tanks' || k === 'strikes')) s[k] += by;
  return { qrules: cleanQuick(R, c.tac, c.attacker) };
}
/** 설정을 바꾼 뒤 서로 맞지 않는 값을 바로잡는다. */
export function settle(c: Cfg, change: Partial<Cfg>) {
  const m = modeOf(c.mode);
  if (!m.shapes.includes(c.shape)) { c.shape = m.shapes[0]; change = { ...change, shape: c.shape }; }
  if (c.mode !== 'custom') c.world = null;
  else if (!c.world || change.shape || change.seed !== undefined) refit(c, !change.world);
  if (c.rules) c.rules = change.mode ? baseRules(c.mode, c.world) : cleanRules(c.rules, c.mode, c.world);
  if (c.qrules) c.qrules = change.tac ? baseQuick(c.tac, c.attacker) : cleanQuick(c.qrules, c.tac, c.attacker);
}
