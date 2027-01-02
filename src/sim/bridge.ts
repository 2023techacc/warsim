import { addMerit, battleOf, divLabel, enemiesAt, hostile, log, playerLevel, retreat, seatOfDiv, short, skillOf } from './engine';
import { rand } from './rng';
import { botLevel, cleanPlatoon, platoonLevel, squadsFor, toSquads } from './platoon';
import { airMax, capOf } from './rules';
import { josa } from './text';
import type { Battle, BotLevel, Div, LevelPick, PlatoonRules, Player, Raid, Side, State, Terrain, WorldMap } from './types';
import { KINDS, TIME, type TacKind, type TacResult, type TacSetup, type TacSideSetup, type TSide } from '../tac/types';

/** 이 사람이 지금 들어갈 수 있는 전투 */
export function joinable(S: State, p: Player): Battle | null {
  if (p.div < 0 || !S.divs[p.div]?.alive || S.hour < p.battleAt) return null;
  return battleOf(S, p.div) ?? null;
}
/** 우리 사단이 바로 곁에 있어 도우러 갈 수 있는 동맹의 전투 */
export function allyBattle(S: State, M: WorldMap, p: Player): Battle | null {
  const d = S.divs[p.div];
  if (!d?.alive || S.hour < p.battleAt || battleOf(S, d.id)) return null;
  const pal = (i: number) => S.divs[i].side !== p.side && !hostile(S, S.divs[i].side, p.side), near = (q: number) => q === d.loc || M.provs[d.loc].adj.includes(q);
  return S.battles.find((b) => (b.atk.some(pal) && (near(b.prov) || b.atk.some((i) => near(S.divs[i].loc)))) || (b.def.some(pal) && near(b.prov))) ?? null;
}
/** 매복에 당한 사단의 보급이 끊기는 시간. 작전 간격(18시간)보다 짧아야 적이 내내 굶지 않는다. */
const CUT = 12;
export type Op = 'raid' | 'ambush';
export const OPS: Record<Op, { name: string; gain: string }> = {
  raid: { name: '야간 습격', gain: '이기면 적의 조직력과 참호를 깎습니다.' },
  ambush: { name: '보급대 매복', gain: `이기면 적 사단의 보급이 ${CUT}시간 끊깁니다.` },
};
/** 전투가 없을 때 병사와 사단장이 자원하는 작전 */
export function raidTargets(S: State, M: WorldMap, p: Player): number[] {
  const d = S.divs[p.div];
  if (!d?.alive || S.hour < p.raidAt || battleOf(S, d.id)) return [];
  return M.provs[d.loc].adj.filter((n) => !M.provs[n].sea.includes(d.loc) && enemiesAt(S, n, p.side).length);
}

/** 지형과 준비 상태로 전투 종류가 정해진다. */
export function kindOf(S: State, M: WorldMap, b: Battle): TacKind {
  const p = M.provs[b.prov], dig = Math.max(0, ...b.def.map((i) => S.divs[i].dig));
  if (b.atk.every((i) => p.sea.includes(S.divs[i].loc))) return 'landing';
  if (p.capital || (p.vp && dig > 0.45)) return 'siege';
  if (p.vp || dig < 0.22) return 'control';
  return 'assault';
}

/** 여러 나라가 섞였으면 나라마다 묶어 부른다. */
const forces = (S: State, ds: Div[], always = false) => { const ns = [...new Set(ds.map((d) => d.side))]; return ns.map((n) => `${always || ns.length > 1 ? `${short(S, n)} ` : ''}${ds.filter((d) => d.side === n).map(divLabel).join(', ')}`).join(', '); };
/** back은 이 싸움터를 옆에서 포격하고 있는 아군 사단 */
function sideSetup(S: State, ds: Div[], side: Side, back: Div[]): TacSideSetup {
  const n = Math.max(1, ds.length);
  const sum = (f: (d: Div) => number) => ds.reduce((a, d) => a + f(d), 0);
  const org = sum((d) => d.org) / n, men = sum((d) => d.men), tanks = sum((d) => d.tanks);
  const cmd = sum((d) => skillOf(S, seatOfDiv(S, d))) / n, R = S.rules?.nations[side], bot = ds[0] ? platoonLevel(S, ds[0]) : botLevel(S, side), squads = squadsFor(S, ds, bot);
  return {
    label: forces(S, ds, S.names.length > 2) || '수비대', nation: side, short: [...new Set([side, ...ds.map((d) => d.side)])].map((n) => short(S, n)).join('·'),
    tickets: Math.round((18 + Math.min(200, men) * 0.16 + org * 0.1) * ((S.rules?.men ?? 100) / 100)),
    skill: Math.min(1, 0.2 + org / 190 + cmd * 0.25),
    tanks: Math.min(2, Math.round(tanks / 20)),
    strikes: Math.min(1, S.sides[side].air),
    shells: Math.min(9, Math.round(((sum((d) => d.guns) + back.reduce((a, d) => a + d.guns, 0)) / 12) * (ds.every((d) => d.supplied) ? 1 : 0.5))),
    ammo: ds.every((d) => d.supplied) ? 1 : 0.5, bot,
    ...(squads ? { squads } : {}), ...(R && R.hp !== 100 ? { hp: R.hp / 100 } : {}), ...(R && R.wait !== 100 ? { wait: R.wait / 100 } : {}),
  };
}
/** 전투 종류마다 다른 병력 규모. tickets는 전장 밖에 있는 예비대 수다. */
function shape(t: TacSetup): TacSetup {
  const a = t.sides[t.attacker], d = t.sides[1 - t.attacker];
  if (t.kind === 'raid') { Object.assign(a, { tickets: 12, tanks: 0, strikes: 0, shells: 0 }); Object.assign(d, { tickets: 9, tanks: 0, strikes: 0, shells: 0 }); t.night = true; }
  if (t.kind === 'ambush') { Object.assign(a, { tickets: 10, tanks: 0, strikes: 0, shells: 0 }); Object.assign(d, { tickets: 16, tanks: 0, strikes: 0, shells: 0 }); if (t.terrain === 'city') t.terrain = 'forest'; t.trench = 0; }
  if (t.kind === 'landing') { a.tanks = 0; d.tanks = Math.min(1, d.tanks); a.tickets = Math.round(a.tickets * 1.15); t.trench = Math.max(0.5, t.trench); }
  if (t.kind === 'siege') { a.tickets = Math.round(a.tickets * 1.15); a.tanks = Math.max(1, a.tanks); d.tanks = Math.min(1, d.tanks); }
  return t;
}

/** 전략 지도의 상태(사기, 참호, 전차, 보급, 지형)를 그대로 전투 조건으로 옮긴다. */
export function battleSetup(S: State, M: WorldMap, b: Battle): TacSetup {
  return make(S, M, b.prov, kindOf(S, M, b), b.atk, b.def, 'battle');
}
export function opSetup(S: State, M: WorldMap, p: Player, prov: number, op: Op): TacSetup {
  return make(S, M, prov, op, [p.div], enemiesAt(S, prov, p.side).map((d) => d.id), op);
}
/** 봇이 걸어온 습격이나 매복 */
export const raidSetup = (S: State, M: WorldMap, x: Raid): TacSetup => ({ ...make(S, M, S.divs[x.to].loc, x.op, [x.by], [x.to], x.op), bot: true });
function make(S: State, M: WorldMap, prov: number, kind: TacKind, atk: number[], def: number[], op: TacSetup['op']): TacSetup {
  const A = atk.map((i) => S.divs[i]), D = def.map((i) => S.divs[i]);
  // 나라 번호가 작은 쪽이 늘 서쪽이라 색과 방향이 헷갈리지 않는다.
  const attacker: TSide = A[0].side < D[0].side ? 0 : 1;
  const back = (side: Side, at: number[]) => S.divs.filter((x) => x.alive && x.gun && at.includes(x.gun.to) && !hostile(S, x.side, side) && !A.includes(x) && !D.includes(x));
  const a = sideSetup(S, A, A[0].side, back(A[0].side, [prov])), d = sideSetup(S, D, D[0].side, back(D[0].side, A.map((x) => x.loc)));
  return shape({
    kind, seed: (S.seed * 31 + S.hour * 977 + prov) | 0, terrain: M.provs[prov].terrain, place: M.provs[prov].name, prov,
    attacker, sides: attacker ? [d, a] : [a, d], trench: Math.max(0, ...D.map((x) => x.dig)), night: false, atk, def, op,
    ...(S.rules && S.rules.time !== 100 ? { time: Math.round((TIME[kind] * S.rules.time) / 100) } : {}),
  });
}
/** 전략 없이 바로 한 판 */
export function quickSetup(kind: TacKind, terrain: Terrain, attacker: TSide, seed: number, bots: [BotLevel, BotLevel] = [1, 1]): TacSetup {
  const side = (i: number): TacSideSetup => ({ label: i ? '카르덴 부대' : '벨로아 부대', nation: i, short: i ? '카르덴' : '벨로아', tickets: 46, skill: 0.65, tanks: 1, strikes: 1, shells: 3, ammo: 1, bot: bots[i] });
  return shape({ kind, seed, terrain, place: KINDS[kind].name, prov: -1, attacker, sides: [side(0), side(1)], trench: kind === 'control' ? 0 : 0.5, night: false, atk: [], def: [], op: 'quick' });
}
/** 바로 전투의 세부 설정 */
export interface QuickSide { tickets: number; tanks: number; strikes: number; shells: number; /** 0 신병, 1 보통, 2 정예 */ skill: number; /** 봇 난이도 */ bot: LevelPick; /** 체력과 다시 나오는 시간(%) */ hp: number; wait: number; /** 따로 짠 소대 */ plat?: PlatoonRules }
export interface QuickRules { time: number; /** 참호 깊이(%) */ trench: number; night: boolean; sides: [QuickSide, QuickSide] }
/** 탄약고 습격과 매복은 전장이 좁아 전차가 없고, 상륙하는 쪽은 전차를 못 싣는다. */
export const tankOk = (kind: TacKind, attacker: TSide, side: number) => kind !== 'raid' && kind !== 'ambush' && !(kind === 'landing' && side === attacker);
export function baseQuick(kind: TacKind, attacker: TSide): QuickRules {
  const t = quickSetup(kind, 'plain', attacker, 1);
  return { time: TIME[kind], trench: Math.round(t.trench * 100), night: t.night, sides: t.sides.map((s) => ({ tickets: s.tickets, tanks: s.tanks, strikes: s.strikes, shells: s.shells, skill: 1, bot: -1, hp: 100, wait: 100 })) as QuickRules['sides'] };
}
export function cleanQuick(x: unknown, kind: TacKind, attacker: TSide): QuickRules {
  const b = baseQuick(kind, attacker), o = (x ?? {}) as Partial<QuickRules>;
  const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : or);
  return { time: num(o.time, 60, 900, b.time), trench: num(o.trench, 0, 100, b.trench), night: typeof o.night === 'boolean' ? o.night : b.night, sides: b.sides.map((d, i) => { const q = ((Array.isArray(o.sides) ? o.sides[i] : null) ?? {}) as Partial<QuickSide>; const plat = cleanPlatoon(q.plat); return { tickets: num(q.tickets, 0, 300, d.tickets), tanks: tankOk(kind, attacker, i) ? num(q.tanks, 0, 6, d.tanks) : 0, strikes: num(q.strikes, 0, 9, d.strikes), shells: num(q.shells, 0, 9, d.shells), skill: num(q.skill, 0, 2, 1), bot: num(q.bot, -1, 3, -1) as LevelPick, hp: num(q.hp, 25, 400, 100), wait: num(q.wait, 0, 300, 100), ...(plat ? { plat } : {}) }; }) as QuickRules['sides'] };
}
export function withQuick(t: TacSetup, q: QuickRules | null): TacSetup {
  if (!q) return t;
  t.time = q.time; t.trench = q.trench / 100; t.night = q.night;
  t.sides.forEach((s, i) => { const r = q.sides[i]; Object.assign(s, { tickets: r.tickets, tanks: r.tanks, strikes: r.strikes, shells: r.shells, skill: [0.4, 0.65, 0.9][r.skill] });
    if (r.bot >= 0) s.bot = r.bot as BotLevel;
    if (r.hp !== 100) s.hp = r.hp / 100;
    if (r.wait !== 100) s.wait = r.wait / 100;
    if (r.plat) { s.squads = toSquads(r.plat, s.bot); if (r.plat.lv >= 0) s.bot = r.plat.lv as BotLevel; }
  });
  return t;
}
export const tacSideOf = (t: TacSetup, S: State, nation: Side): TSide | -1 =>
  S.team[t.sides[0].nation] === S.team[nation] ? 0 : S.team[t.sides[1].nation] === S.team[nation] ? 1 : -1;

export interface Report { title: string; lines: string[] }

/** 전투 결과를 전선에 반영한다. 진 쪽은 사기가 크게 꺾이고, 수비 쪽이 무너지면 바로 물러난다. */
export function applyResult(S: State, M: WorldMap, t: TacSetup, r: TacResult): Map<string, Report> {
  const out = new Map<string, Report>(), common: string[] = [];
  const A = t.atk.map((i) => S.divs[i]), D = t.def.map((i) => S.divs[i]);
  const attackWon = r.winner === t.attacker, W = attackWon ? A : D, L = attackWon ? D : A;
  const lost = (ds: Div[]) => r.losses[ds === A ? t.attacker : 1 - t.attacker];
  const hit = (ds: Div[], org: number) => ds.forEach((d) => {
    d.org = Math.max(0, d.org - org / Math.sqrt(ds.length)); d.men = Math.max(3, d.men - (lost(ds) * 0.16) / ds.length); d.lastFight = S.hour;
  });
  const names = (ds: Div[]) => forces(S, ds, true);
  if (t.op === 'battle') {
    const wl = r.quit ? 20 : 30;
    hit(L, wl); hit(W, 7);
    common.push(`${names(L)}의 조직력이 ${Math.round(wl / Math.sqrt(L.length))} 떨어졌습니다.`);
    // 진 쪽이 한계면 즉시 무너진다.
    for (const d of L) {
      if (!d.alive || d.org >= 18) continue;
      const nm = `${short(S, d.side)} ${josa(divLabel(d), '이')}`;
      if (L === D) { retreat(S, M, d, { prov: t.prov, atk: t.atk }); common.push(d.alive ? `${nm} ${M.provs[t.prov].name}에서 물러났습니다.` : `${nm} 항복했습니다.`); }
      else { d.moveTo = -1; d.path = []; d.prog = 0; common.push(`${nm} 공격을 포기했습니다.`); }
    }
    S.battles = S.battles.filter((x) => x.atk.some((i) => S.divs[i].alive && S.divs[i].moveTo === x.prov) && x.def.some((i) => S.divs[i].alive && S.divs[i].loc === x.prov));
  } else if (t.op === 'raid') {
    hit(L, 13); hit(W, 3);
    if (attackWon) for (const d of D) d.dig = Math.max(0, d.dig - 0.4);
    common.push(`${names(L)}의 조직력이 ${Math.round(13 / Math.sqrt(L.length))} 떨어졌습니다.${attackWon ? ' 참호도 무너졌습니다.' : ''}`);
  } else if (attackWon) {
    for (const d of D) { d.cutUntil = S.hour + CUT; d.men = Math.max(3, d.men - 4); }
    common.push(`${names(D)}의 보급이 ${CUT}시간 끊깁니다.`);
  } else {
    hit(A, 8); common.push(`${names(A)}의 조직력이 ${Math.round(8 / Math.sqrt(A.length))} 떨어졌습니다.`);
    // 사람이 직접 호위해 지켜 낸 보급은 넉넉히 들어온다.
    if (r.humans.some((h) => h.won && !h.quit && h.side !== t.attacker)) {
      for (const d of D) { d.org = Math.min(100, d.org + 18); d.men = Math.max(d.men, Math.min(capOf(S, d)[0], d.men + 8)); }
      common.push(`${names(D)}의 조직력과 병력이 회복됐습니다.`);
    }
  }

  const small = t.op !== 'battle';
  for (const h of r.humans) {
    const p = S.players.find((q) => q.id === h.pid);
    if (!p) continue;
    p.kills += h.kills; p.deaths += h.deaths; p.battles++;
    if (h.won) p.wins++;
    // 막으러 나간 것은 자원 작전을 쓴 것으로 치지 않는다.
    if (!small) p.battleAt = S.hour + 10; else if (!t.bot) p.raidAt = S.hour + 18;
    const merit = h.kills * 2 + h.captures * 8 + (h.won ? (small ? 14 : 25) : 3) - (h.quit ? 10 : 0);
    addMerit(S, p, merit);
    const sign = `${merit >= 0 ? '+' : ''}${merit}`, lines = [...common, `공훈 ${sign}`];
    if (h.won && small && rand(S) < 0.35 && S.sides[p.side].air < airMax(S, p.side)) { S.sides[p.side].air++; lines.push('적 포대 위치를 알아내 폭격 기회를 얻었습니다.'); }
    const res = h.won ? '승리' : h.quit ? '이탈' : '패배';
    log(S, { kind: 'career', side: p.side, to: p.id, prov: t.prov, text: `${t.place} ${KINDS[t.kind].name} ${res}. 사살 ${h.kills}, 공훈 ${sign}.` });
    out.set(h.pid, { title: h.won ? '승리' : h.quit ? '전장 이탈' : '패배', lines });
  }
  return out;
}
/** 전투에서 병사를 이끄는 계급. 장교는 늘 분대를 지휘한다. */
export const battleRank = (S: State, p: Player) => (playerLevel(S, p) === 'soldier' ? p.rank : 5);
