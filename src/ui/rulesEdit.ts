import { baseQuick, cleanQuick, type QuickRules } from '../sim/bridge';
import { modeOf } from '../sim/modes';
import { PRESETS, baseRules, cleanRules } from '../sim/rules';
import type { Rules, Tpl } from '../sim/types';
import type { Cfg } from './session';

/** 세부 설정에서 보고 있는 나라 */
export const view = { tab: 0 };
/** 단추 하나를 누른 결과. 화면만 바뀌면 null */
export function editRules(c: Cfg, v: string, saved: unknown): { rules: Rules | null } | null {
  if (v === 'off') return { rules: null };
  if (v === 'on') return { rules: c.rules ?? cleanRules(saved ?? baseRules(c.mode), c.mode) };
  if (v.startsWith('tab=')) { view.tab = Number(v.slice(4)); return null; }
  if (!c.rules) return null;
  const R = structuredClone(c.rules), [path, arg] = v.split(/[:=]/), by = Number(arg);
  if (path === 'days') R.days += by;
  else {
    const [i, k, f] = path.split('.'), n = R.nations[Number(i)];
    if (!n) return null;
    if (k === 'same') R.nations = R.nations.map(() => structuredClone(n));
    else if (k === 'preset') n.tpl = structuredClone(PRESETS.find((p) => p.id === arg)?.tpl ?? n.tpl);
    else if (k === 't0' || k === 't1') n.tpl[k === 't0' ? 0 : 1][f as keyof Tpl] += by;
    else if (k === 'stock' || k === 'staff') n[k] = by;
    else if (k === 'inf' || k === 'armor' || k === 'prod' || k === 'air') n[k] += by;
  }
  return { rules: cleanRules(R, c.mode) };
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
  if (!m.shapes.includes(c.shape)) c.shape = m.shapes[0];
  if (change.mode && c.rules) c.rules = baseRules(c.mode);
  if (c.qrules) c.qrules = change.tac ? baseQuick(c.tac, c.attacker) : cleanQuick(c.qrules, c.tac, c.attacker);
}
