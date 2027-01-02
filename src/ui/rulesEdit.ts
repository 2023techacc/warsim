import { baseQuick, cleanQuick, type QuickRules } from '../sim/bridge';
import { LUCKS, rollQuick, rollRules, type Luck, type Part } from '../sim/chance';
import { cleanSize, modeOf } from '../sim/modes';
import { PLATOONS, SQUAD_MAX, cleanSeat, stdPlatoon } from '../sim/platoon';
import { PCT_RANGE, PRESETS, UNIT_MAX, armyCount, baseRules, cleanRules, fill, isArmor, type Preset } from '../sim/rules';
import type { PlatoonRules, Rules, SeatRules, Unit } from '../sim/types';
import type { Cfg, Person } from './session';
import { refit } from './worldEdit';

/** 세부 설정에서 보고 있는 나라, 묶음, 지휘관, 사단. span과 who는 무작위로 바꿀 범위 */
export const view = { tab: 0, sec: 'army', seat: 0, plat: 0, span: 'all', who: 'all' };
const PARTS = ['all', 'army', 'nation', 'seat', 'plat'];
/** 무작위 단추의 내용: 종류.묶음.씨앗. 씨앗이 없으면 새로 뽑는다. */
function luck(arg: string) {
  const [k, part = 'all', seed] = arg.split('.');
  return LUCKS.some((l) => l.id === k) && PARTS.includes(part) ? { k: k as Luck, part: part as Part, s: { rng: seed ? Number(seed) | 0 : (Math.random() * 2 ** 31) | 0 } } : null;
}
/** 편제를 한꺼번에 바꾼다. 전체 사단 수와 기갑사단 수는 그대로 둔다. */
const preset = (army: Unit[], p: Preset): Unit[] => fill(p, army.reduce((a, u) => a + u.n, 0), army.filter(isArmor).reduce((a, u) => a + u.n, 0));
export const isPreset = (army: Unit[], p: Preset) => JSON.stringify(preset(army, p)) === JSON.stringify(army);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const rulesOf = (c: Cfg): Rules => c.rules ?? baseRules(c.mode, c.world, c.size);
export const quickOf = (c: Cfg): QuickRules => c.qrules ?? baseQuick(c.tac, c.attacker);
/** 기본값과 똑같으면 null로 둔다. */
export const tidyRules = (x: unknown, c: Cfg): Rules | null => { const r = cleanRules(x, c.mode, c.world, c.size); return same(r, baseRules(c.mode, c.world, c.size)) ? null : r; };
export const tidyQuick = (x: unknown, c: Cfg): QuickRules | null => { const r = cleanQuick(x, c.tac, c.attacker); return same(r, baseQuick(c.tac, c.attacker)) ? null : r; };
export const newSeat = (): SeatRules => ({ lv: -1, aggr: -1, loyal: -1, skill: -1 });

/** 화면만 바꾸는 단추. 남에게 보내지 않는다. */
export const onlyView = (v: string) => /^(tab|sec|seat|plat|span|who)=/.test(v);
/** 이 사람이 i번 나라를 고칠 수 있는지. 각자 짜기에서는 그 나라에 앉은 사람이 고치고, 빈 나라는 방장이 맡는다. */
export function mayNation(c: Cfg, people: Person[], id: string, i: number): boolean {
  const me = people.find((p) => p.id === id);
  if (!me || !c.custom) return false;
  if (!c.share) return me.host;
  return people.some((p) => p.pick.side === i && p.pick.role !== 'watch') ? me.pick.side === i && me.pick.role !== 'watch' : me.host;
}
/** 이 사람이 이 단추를 눌러도 되는지 */
export function mayEdit(c: Cfg, people: Person[], id: string, v: string): boolean {
  const m = /^(\d)\.(\w+)/.exec(v), host = !!people.find((p) => p.id === id)?.host;
  if (onlyView(v) || /:(?!-?\d+$)/.test(v)) return false; // 늘리고 줄이는 단추에는 숫자만 온다
  // 남의 나라까지 바뀌는 단추는 방장이 혼자 짤 때만 쓴다.
  if (m ? m[2] === 'same' : v === 'off' || v.startsWith('rnd=')) return c.custom && host && !c.share;
  return m ? mayNation(c, people, id, Number(m[1])) : c.custom && host;
}

/** 소대 하나를 고친다. path는 lv, preset, add, del.0, q.0.lv, q.0.job, q.0.men.2 가운데 하나 */
function editPlatoon(old: PlatoonRules | undefined, path: string[], rel: boolean, arg: string): PlatoonRules {
  const p = structuredClone(old ?? stdPlatoon()), by = Number(arg), [k, i, f, c] = path, q = p.squads[Number(i)];
  if (k === 'lv') p.lv = by as PlatoonRules['lv'];
  else if (k === 'preset') p.squads = structuredClone((PLATOONS.find((x) => x.id === arg) ?? PLATOONS[0]).squads);
  else if (k === 'add') { if (p.squads.length < SQUAD_MAX) p.squads.push({ lv: -1, men: [4, 1, 1, 0], job: 0 }); }
  else if (k === 'del') { if (p.squads.length > 1) p.squads.splice(Number(i), 1); }
  else if (q && f === 'lv') q.lv = by as PlatoonRules['lv'];
  else if (q && f === 'job') q.job = by;
  else if (q && f === 'men') { const n = Number(c); if (n in q.men && rel) q.men[n] = Math.max(0, q.men[n] + by); }
  return p;
}
/** 단추 하나를 누른 결과. 화면만 바뀌면 null */
export function editRules(c: Cfg, v: string): { rules: Rules | null } | null {
  if (v === 'off') return { rules: null };
  const cut = v.search(/[:=]/), rel = v[cut] === ':', path = cut < 0 ? v : v.slice(0, cut), arg = cut < 0 ? '' : v.slice(cut + 1), by = Number(arg);
  if (path === 'tab') { view.tab = by; view.seat = view.plat = 0; return null; }
  if (path === 'sec') { view.sec = arg; return null; }
  if (path === 'span' || path === 'who') { view[path] = arg; return null; }
  if (path === 'seat' || path === 'plat') { view[path] = by; return null; }
  const R = structuredClone(rulesOf(c)), [i, k, u, ...rest] = path.split('.');
  if (path === 'rnd' || k === 'rnd') {
    const q = luck(arg), only = path === 'rnd' ? -1 : Number(i);
    return q && only < R.nations.length ? { rules: tidyRules(rollRules(q.s, q.k, q.part, R, baseRules(c.mode, c.world, c.size), only), c) } : null;
  }
  if (path === 'days' || path === 'raids' || path === 'shell' || path === 'men' || path === 'time') R[path] = rel ? R[path] + by : by;
  else {
    const n = R.nations[Number(i)], t = n?.army[Number(u)];
    if (!n) return null;
    if (k === 'base') R.nations[Number(i)] = baseRules(c.mode, c.world, c.size).nations[Number(i)];
    else if (k === 'same') R.nations = R.nations.map(() => structuredClone(n));
    else if (k === 'preset') n.army = preset(n.army, PRESETS.find((p) => p.id === arg) ?? PRESETS[0]);
    else if (k === 'add') { if (n.army.length < UNIT_MAX) n.army.push({ inf: 4, arm: 2, art: 2, n: 1 }); }
    else if (k === 'del') { if (n.army.length > 1) n.army.splice(Number(u), 1); }
    else if (k === 'u' && t) t[rest[0] as keyof Unit] += by;
    else if (k === 's') {
      const s = n.seats[Number(u)] ?? newSeat(), f = rest[0] as 'aggr';
      if (rest[0] === 'lv') s.lv = by as SeatRules['lv']; else s[f] = !rel ? by : s[f] < 0 ? 50 : Math.max(0, s[f] + by);
      n.seats[Number(u)] = s;
    } else if (k === 'sall') { const s = cleanSeat(n.seats[Number(u)]); for (let j = 3; j < 3 + armyCount(n); j++) if (s) n.seats[j] = { ...s }; else delete n.seats[j]; }
    else if (k === 'p') n.plats[Number(u)] = editPlatoon(n.plats[Number(u)], rest, rel, arg);
    else if (k === 'pall') { const p = n.plats[Number(u)]; for (let j = 0; j < armyCount(n); j++) if (p) n.plats[j] = structuredClone(p); else delete n.plats[j]; }
    else if (k === 'bot') n.bot = by as SeatRules['lv'];
    else if (k === 'stock' || k === 'staff') n[k] = by;
    else if (k === 'prod' || k === 'air' || k in PCT_RANGE) { const f = k as 'prod'; n[f] = rel ? n[f] + by : by; }
  }
  return { rules: tidyRules(R, c) };
}
export function editQuick(c: Cfg, v: string): { qrules: QuickRules | null } {
  if (v === 'off') return { qrules: null };
  const cut = v.search(/[:=]/), rel = v[cut] === ':', path = cut < 0 ? v : v.slice(0, cut), arg = cut < 0 ? '' : v.slice(cut + 1), by = Number(arg);
  const R = structuredClone(quickOf(c)), [i, k, ...rest] = path.split('.'), s = R.sides[Number(i)];
  if (path === 'rnd' || k === 'rnd') {
    const q = luck(arg);
    return { qrules: tidyQuick(q && (path === 'rnd' || s) ? rollQuick(q.s, q.k, R, baseQuick(c.tac, c.attacker), c.tac, c.attacker, path === 'rnd' ? -1 : Number(i)) : R, c) };
  }
  if (path === 'time' || path === 'trench') R[path] += by;
  else if (path === 'night') R.night = by === 1;
  else if (s && k === 'p') s.plat = editPlatoon(s.plat, rest, rel, arg);
  else if (s && k === 'base') R.sides[Number(i)] = baseQuick(c.tac, c.attacker).sides[Number(i)];
  else if (s && k === 'same') R.sides = [structuredClone(s), structuredClone(s)];
  else if (s && k === 'bot') s.bot = by as SeatRules['lv'];
  else if (s && k === 'skill') s.skill = by;
  else if (s && (k === 'tickets' || k === 'tanks' || k === 'strikes' || k === 'shells' || k === 'hp' || k === 'wait')) s[k] += by;
  return { qrules: tidyQuick(R, c) };
}
/** 지도 크기나 나라 구성이 달라졌을 때, 손대지 않은 편제와 기간은 새 기본값으로 바꾼다. */
export function carry(r: Rules, was: Pick<Cfg, 'mode' | 'world' | 'size'>, c: Cfg): Rules {
  const a = baseRules(was.mode, was.world, was.size), b = baseRules(c.mode, c.world, c.size);
  return { ...r, days: r.days === a.days ? b.days : r.days, nations: r.nations.map((n, i) => (b.nations[i] && same(n.army, a.nations[i]?.army) ? { ...n, army: b.nations[i].army } : n)) };
}
/** 설정을 바꾸고 나머지를 거기에 맞춘다. */
export function change(c: Cfg, to: Partial<Cfg>) {
  const was = { ...c };
  Object.assign(c, to); settle(c, to);
  if (c.rules && !to.rules && !to.mode && was.mode === c.mode) c.rules = tidyRules(carry(c.rules, was, c), c);
}
/** 설정을 바꾼 뒤 서로 맞지 않는 값을 바로잡는다. 세부 설정은 커스텀에서만 쓴다. */
export function settle(c: Cfg, change: Partial<Cfg>) {
  if (!c.custom) { c.share = false; c.rules = c.qrules = null; if (c.mode === 'custom') { c.mode = 'classic'; change = { ...change, mode: 'classic' }; } }
  const m = modeOf(c.mode);
  if (!m.shapes.includes(c.shape)) { c.shape = m.shapes[0]; change = { ...change, shape: c.shape }; }
  c.size = cleanSize(c.size, c.shape);
  if (c.mode !== 'custom') c.world = null;
  else if (!c.world || change.shape || change.size !== undefined || change.seed !== undefined) refit(c, !change.world);
  if (c.rules) c.rules = change.mode && !change.rules ? null : tidyRules(c.rules, c);
  if (c.qrules) c.qrules = change.tac && !change.qrules ? null : tidyQuick(c.qrules, c);
}
