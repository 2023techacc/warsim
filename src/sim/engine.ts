import { runBots } from './bots';
import { pick, rand, range } from './rng';
import { CMD_NAMES, SIDE_SHORT, josa } from './text';
import type { Battle, Cmd, CorpsNo, Div, Level, LogItem, Objective, Province, Seat, Side, SideState, State, WorldMap } from './types';

export const END_HOUR = 24 * 40;
export const MAX_STACK = 3;
export const AIR_MAX = 2;
const START_HOUR = 6;
const SEATS = 11;

// ───────── 조회 ─────────
export const seatId = (side: Side, level: Level, idx: number) =>
  side * SEATS + (level === 'S' ? 0 : level === 'C' ? 1 + idx : 3 + idx);
export const seatOfDiv = (S: State, d: Div) => S.seats[seatId(d.side, 'D', d.num - 1)];
export const divLabel = (d: Div) => `제${d.num}${d.kind === 'armor' ? '기갑' : ''}사단`;
export const clock = (h: number) => {
  const t = h + START_HOUR;
  return { day: Math.floor(t / 24) + 1, hour: t % 24 };
};
export const divsAt = (S: State, prov: number, side?: Side) =>
  S.divs.filter((d) => d.alive && d.loc === prov && (side === undefined || d.side === side));
export const enemiesAt = (S: State, prov: number, side: Side) => divsAt(S, prov, (1 - side) as Side);
export const battleOf = (S: State, divId: number) =>
  S.battles.find((b) => b.def.includes(divId)) ?? S.battles.find((b) => b.atk.includes(divId));
export const isFighting = (S: State, d: Div) => S.hour - d.lastFight <= 1;

export function atkPower(d: Div, p: Province, skill: number): number {
  const tank = { plain: 2.4, forest: 1.1, hill: 1.3, city: 0.9 }[p.terrain];
  return (d.men * 0.6 + d.guns * 1.3 + d.tanks * tank) * (0.3 + 0.7 * d.org / 100) * (d.supplied ? 1 : 0.55) * (0.85 + 0.3 * skill);
}
export function defPower(d: Div, p: Province, skill: number): number {
  const ter = { plain: 1, forest: 1.15, hill: 1.25, city: 1.35 }[p.terrain];
  return (d.men * 0.85 + d.guns * 1.1 + d.tanks * 1.1) * (0.3 + 0.7 * d.org / 100) * ter * (1 + d.dig * 0.45) * (d.supplied ? 1 : 0.6) * (0.85 + 0.3 * skill);
}
export const provDefense = (S: State, M: WorldMap, prov: number, side: Side) =>
  divsAt(S, prov, side).reduce((a, d) => a + defPower(d, M.provs[prov], seatOfDiv(S, d).skill), 0);

/** 우리 땅, 우리 사단, 그리고 그와 맞닿은 지역만 보인다. 봇도 같은 규칙을 쓴다. */
export function visibleSet(S: State, M: WorldMap, side: Side): Set<number> {
  const v = new Set<number>();
  const see = (p: number) => { v.add(p); for (const q of M.provs[p].adj) v.add(q); };
  S.owner.forEach((o, p) => { if (o === side) see(p); });
  for (const d of S.divs) if (d.alive && d.side === side) see(d.loc);
  return v;
}
export const frontProvs = (S: State, M: WorldMap, side: Side) =>
  M.provs.filter((p) => S.owner[p.id] === side && p.adj.some((q) => S.owner[q] !== side));

const moveHours = (S: State, p: Province, d: Div) =>
  ({ plain: 11, forest: 16, hill: 18, city: 13 })[p.terrain] * (d.kind === 'armor' ? 0.72 : 1) 
  * (S.owner[p.id] === d.side ? 0.8 : p.capital ? 3.2 : p.vp ? 1.9 : 1.35); // 도시는 민병대가 버텨 점령이 더디다

/** 출발지를 뺀 경로. 적이 지키는 지역은 비싸게 쳐서 되도록 돌아간다. */
export function findPath(S: State, M: WorldMap, side: Side, from: number, to: number): number[] {
  const dist = M.provs.map(() => Infinity), prev = M.provs.map(() => -1);
  dist[from] = 0;
  const open = new Set([from]);
  while (open.size) {
    let u = -1;
    for (const q of open) if (u < 0 || dist[q] < dist[u]) u = q;
    open.delete(u);
    if (u === to) break;
    for (const v of M.provs[u].adj) {
      const p = M.provs[v];
      const c = { plain: 1, forest: 1.4, hill: 1.5, city: 1.1 }[p.terrain]
        + (S.owner[v] === side ? 0 : 0.6) + enemiesAt(S, v, side).length * 3;
      if (dist[u] + c < dist[v]) { dist[v] = dist[u] + c; prev[v] = u; open.add(v); }
    }
  }
  const out: number[] = [];
  for (let q = to; q !== from; q = prev[q]) { if (q < 0 || prev[q] < 0) return []; out.unshift(q); }
  return out;
}

export const vpOf = (S: State, M: WorldMap, side: Side) =>
  M.provs.reduce((a, p) => a + (S.owner[p.id] === side ? p.vp : 0), 0);
export const factories = (S: State, M: WorldMap, side: Side) =>
  M.provs.reduce((a, p) => a + (S.owner[p.id] === side && p.vp ? (p.capital ? 11 : 5) : 0), 0);

export function log(S: State, it: Partial<LogItem> & { text: string; kind: LogItem['kind'] }) {
  S.log.push({ id: ++S.logId, h: S.hour, side: -1, from: '', corps: -1, div: -1, prov: -1, ...it });
  if (S.log.length > 160) S.log.splice(0, S.log.length - 160);
}
export function radio(S: State, d: Div, text: string, prov = d.loc) {
  log(S, { kind: 'radio', side: d.side, from: `${divLabel(d)} ${seatOfDiv(S, d).name}`, text, corps: d.corps, div: d.id, prov });
}

// ───────── 시작 ─────────
export function newState(M: WorldMap, seed: number): State {
  const box = { rng: seed ^ 0x5bd1e995 };
  const names = CMD_NAMES.map((n) => n.slice());
  const seats: Seat[] = [];
  for (const side of [0, 1] as Side[]) for (let k = 0; k < SEATS; k++) {
    const level: Level = k === 0 ? 'S' : k < 3 ? 'C' : 'D';
    const name = names[side].splice(Math.floor(rand(box) * names[side].length), 1)[0];
    seats.push({
      id: seats.length, side, level, idx: k === 0 ? 0 : k < 3 ? k - 1 : k - 3, name, human: false,
      aggr: range(box, 0.1, 0.95), loyal: range(box, 0.25, 1), skill: range(box, 0.2, 0.95),
    });
  }
  const at = (c: number, r: number) => M.provs.find((p) => p.c === c && p.r === r)!.id;
  const spots: [number, number, CorpsNo, 'inf' | 'armor'][] = [
    [4, 0, 0, 'inf'], [4, 1, 0, 'armor'], [4, 2, 0, 'inf'], [3, 1, 0, 'inf'],
    [4, 3, 1, 'inf'], [4, 4, 1, 'armor'], [4, 5, 1, 'inf'], [3, 4, 1, 'inf'],
  ];
  const divs: Div[] = [];
  for (const side of [0, 1] as Side[]) spots.forEach(([c, r, corps, kind], i) => divs.push({
    id: divs.length, side, corps, num: i + 1, kind, loc: at(side ? 9 - c : c, r),
    men: 95, tanks: kind === 'armor' ? 34 : 4, guns: kind === 'armor' ? 10 : 16, org: 90, dig: 0.3,
    supplied: true, outH: 0, moveTo: -1, prog: 0, path: [], order: null, excuse: '', pressedUntil: 0,
    alive: true, rebuildAt: 0, lastFight: -99, lastAttack: -99,
  }));
  const ss = (): SideState => ({ prod: [50, 25, 25], stock: [10, 2, 2], prio: null, air: 1, airAt: 30, obj: [null, null], plan: [null, null] });
  const S: State = {
    v: 1, seed, rng: seed, hour: 0, owner: M.provs.map((p) => p.home), divs, seats, sides: [ss(), ss()],
    battles: [], log: [], logId: 0, player: null, winner: null, endReason: '',
  };
  log(S, { kind: 'front', text: '새벽 6시, 양국이 선전포고했습니다. 전 전선에서 교전이 예상됩니다.' });
  return S;
}

// ───────── 명령 ─────────
export interface Result { ok: boolean; msg: string }
const no = (msg: string): Result => ({ ok: false, msg });
const yes = (msg = ''): Result => ({ ok: true, msg });

/** 모든 명령의 유일한 입구. 자리의 권한을 여기서만 검사하므로 나중에 서버로 옮겨도 그대로 쓴다. */
export function apply(S: State, M: WorldMap, seat: number, cmd: Cmd): Result {
  const me = S.seats[seat];
  if (!me) return no('자리가 없습니다.');
  if (S.winner !== null) return no('전쟁이 끝났습니다.');
  const sd = S.sides[me.side];
  const d = 'div' in cmd ? S.divs[cmd.div] : undefined;
  if ('div' in cmd && (!d || d.side !== me.side)) return no('우리 사단이 아닙니다.');
  if (d && !d.alive) return no(`${josa(divLabel(d), '은')} 재편성 중입니다.`);
  const tp = 'target' in cmd ? M.provs[cmd.target] : 'prov' in cmd ? M.provs[cmd.prov] : undefined;
  if (('target' in cmd || 'prov' in cmd) && !tp) return no('없는 지역입니다.');
  const ownDiv = d && me.level === 'D' && d.num - 1 === me.idx;
  const ownCorps = d && me.level === 'C' && d.corps === me.idx;

  switch (cmd.t) {
    case 'prod': {
      if (me.level !== 'S') return no('생산은 총사령관만 정합니다.');
      const sum = cmd.prod.reduce((a, b) => a + Math.max(0, b), 0);
      if (!(sum > 0)) return no('생산 비율이 잘못됐습니다.');
      sd.prod = cmd.prod.map((v) => Math.round((Math.max(0, v) / sum) * 100)) as [number, number, number];
      return yes();
    }
    case 'prio':
      if (me.level !== 'S') return no('보충 우선순위는 총사령관만 정합니다.');
      sd.prio = cmd.corps;
      return yes();
    case 'objective': {
      if (me.level !== 'S') return no('군단 목표는 총사령관만 정합니다.');
      const o: Objective = { target: cmd.target, stance: cmd.stance };
      const old = sd.obj[cmd.corps];
      if (old && old.target === o.target && old.stance === o.stance) return yes();
      sd.obj[cmd.corps] = o; sd.plan[cmd.corps] = null;
      log(S, { kind: 'order', side: me.side, from: `총사령관 ${me.name}`, corps: cmd.corps, prov: cmd.target, text: `${cmd.corps + 1}군단, ${o.stance === 'attack' ? `${josa(tp!.name, '을')} 점령하라.` : `${tp!.name} 일대를 사수하라.`}` });
      return yes(`${cmd.corps + 1}군단에 목표를 내렸습니다.`);
    }
    case 'air':
      if (me.level !== 'S') return no('폭격은 총사령관만 승인합니다.');
      return strike(S, M, me.side, cmd.prov);
    case 'askAir': {
      const boss = S.seats[seatId(me.side, 'S', 0)];
      if (boss.human || me.level === 'S') return no('직접 폭격을 지시하세요.');
      if (!enemiesAt(S, cmd.prov, me.side).length) return no('그곳에는 적이 없습니다.');
      if (sd.air < 1) return no('출격할 폭격기가 없습니다.');
      const trust = S.player && S.player.seat === seat ? S.player.trust : 50;
      if (rand(S) < 0.3 + trust / 140) return strike(S, M, me.side, cmd.prov);
      log(S, { kind: 'radio', side: me.side, from: `총사령관 ${boss.name}`, corps: me.level === 'C' ? me.idx as CorpsNo : S.divs[me.side * 8 + me.idx].corps, div: -1, prov: cmd.prov, text: '폭격 요청은 거절한다. 더 급한 전선이 있다.' });
      return no('총사령관이 폭격 요청을 거절했습니다.');
    }
    case 'fire': {
      if (me.level !== 'S') return no('해임은 총사령관만 할 수 있습니다.');
      const st = seatOfDiv(S, d!);
      if (st.human) return no('사람이 맡은 자리입니다.');
      const used = new Set(S.seats.map((s) => s.name));
      const old = st.name;
      st.name = pick(S, CMD_NAMES[me.side].filter((n) => !used.has(n)));
      st.aggr = range(S, 0.1, 0.95); st.loyal = range(S, 0.45, 1); st.skill = range(S, 0.2, 0.9);
      d!.org = Math.max(5, d!.org - 15); d!.excuse = '';
      log(S, { kind: 'order', side: me.side, from: `총사령관 ${me.name}`, corps: d!.corps, div: d!.id, text: `${divLabel(d!)}장 ${josa(old, '을')} 해임하고 ${josa(st.name, '을')} 임명한다.` });
      return yes('사단장을 교체했습니다. 지휘 공백으로 사기가 떨어졌습니다.');
    }
    case 'press': {
      if (!ownCorps && me.level !== 'S') return no('예하 사단만 재촉할 수 있습니다.');
      const st = seatOfDiv(S, d!);
      if (st.human) return no('사람이 맡은 자리입니다.');
      if (d!.pressedUntil > S.hour) return no('이미 재촉했습니다.');
      if (rand(S) < 0.25 + st.loyal * 0.75) {
        d!.pressedUntil = S.hour + 24; d!.excuse = '';
        radio(S, d!, pick(S, ['알겠습니다. 피해를 감수하고 움직이겠습니다.', '명령이라면 가겠습니다. 책임은 사령부가 지십시오.', '즉시 이행하겠습니다.']));
      } else radio(S, d!, pick(S, ['현장을 모르시는 말씀입니다.', '못 들은 걸로 하겠습니다.']));
      st.loyal = Math.max(0.1, st.loyal - 0.06);
      return yes();
    }
    case 'order': {
      if (!ownCorps && !(me.level === 'S')) return no('예하 사단에만 명령할 수 있습니다.');
      const o = d!.order;
      if (o && o.kind === cmd.kind && o.target === cmd.target) return yes();
      d!.order = { kind: cmd.kind, target: cmd.target, since: S.hour };
      d!.excuse = '';
      const human = me.human || seatOfDiv(S, d!).human;
      if (human || S.player?.div === d!.id) log(S, { kind: 'order', side: me.side, from: `${me.level === 'S' ? '총사령관' : `${me.idx + 1}군단장`} ${me.name}`, corps: d!.corps, div: d!.id, prov: cmd.target, text: `${divLabel(d!)}, ${cmd.kind === 'attack' ? `${tp!.name} 방면으로 공격하라.` : `${josa(tp!.name, '을')} 지켜라.`}` });
      return yes(`${divLabel(d!)}에 명령을 보냈습니다.`);
    }
    case 'move': {
      if (!ownDiv) return no('사단은 사단장만 직접 움직입니다.');
      if (cmd.target === d!.loc) return halt(d!);
      const path = findPath(S, M, d!.side, d!.loc, cmd.target);
      if (!path.length) return no('갈 수 있는 길이 없습니다.');
      if (d!.moveTo !== path[0]) { d!.moveTo = path[0]; d!.prog = 0; }
      d!.path = path.slice(1);
      return yes(`${josa(tp!.name, '으로')} 이동합니다.`);
    }
    case 'halt':
      if (!ownDiv) return no('사단은 사단장만 직접 움직입니다.');
      return halt(d!);
  }
}
function halt(d: Div): Result {
  d.moveTo = -1; d.prog = 0; d.path = [];
  return yes('정지하고 참호를 팝니다.');
}

export function strike(S: State, M: WorldMap, side: Side, prov: number): Result {
  const sd = S.sides[side];
  const es = enemiesAt(S, prov, side);
  if (!es.length) return no('그곳에는 적이 없습니다.');
  if (sd.air < 1) return no('출격할 폭격기가 없습니다.');
  sd.air--;
  if (sd.airAt <= S.hour) sd.airAt = S.hour + 30;
  for (const d of es) {
    d.org = Math.max(3, d.org - 14); d.men = Math.max(5, d.men - 3); d.dig = Math.max(0, d.dig - 0.5);
  }
  log(S, { kind: 'front', prov, text: `${SIDE_SHORT[side]} 폭격기가 ${josa(M.provs[prov].name, '을')} 폭격했습니다.` });
  return yes(`${josa(M.provs[prov].name, '을')} 폭격했습니다.`);
}

// ───────── 한 시간 ─────────
export function step(S: State, M: WorldMap) {
  if (S.winner !== null) return;
  S.hour++;
  supply(S, M);
  runBots(S, M);
  fight(S, M);
  march(S, M);
  recover(S, M);
  if (S.hour % 6 === 0) produce(S, M);
  judgePlayer(S);
  checkEnd(S, M);
}

function supply(S: State, M: WorldMap) {
  for (const side of [0, 1] as Side[]) {
    const ok = new Set<number>();
    const cap = M.provs.find((p) => p.capital && p.home === side)!;
    const q = S.owner[cap.id] === side ? [cap.id] : [];
    for (const p of q) ok.add(p);
    while (q.length) for (const n of M.provs[q.pop()!].adj) if (S.owner[n] === side && !ok.has(n)) { ok.add(n); q.push(n); }
    for (const d of S.divs) {
      if (d.side !== side || !d.alive) continue;
      // 막 점령한 선두 사단은 뒤쪽 이웃이 보급권이면 보급을 받는다.
      const s = ok.has(d.loc) || M.provs[d.loc].adj.some((n) => ok.has(n) && !enemiesAt(S, n, side).length);
      if (!s && d.supplied) radio(S, d, '보급로가 끊겼습니다! 포위된 것 같습니다.');
      d.supplied = s; d.outH = s ? 0 : d.outH + 1;
    }
  }
}

function fight(S: State, M: WorldMap) {
  const old = S.battles;
  S.battles = [];
  for (const p of M.provs) for (const atkSide of [0, 1] as Side[]) {
    const atk = S.divs.filter((d) => d.alive && d.side === atkSide && d.moveTo === p.id);
    if (!atk.length) continue;
    const def = enemiesAt(S, p.id, atkSide);
    if (!def.length) continue;
    const sk = (d: Div) => seatOfDiv(S, d).skill;
    const top = (a: Div[], f: (d: Div) => number) => a.map(f).sort((x, y) => y - x).slice(0, MAX_STACK).reduce((x, y) => x + y, 0);
    const dirs = new Set(atk.map((d) => d.loc)).size;
    const A = top(atk, (d) => atkPower(d, p, sk(d))) * (1 + 0.18 * (dirs - 1));
    const D = Math.max(1, top(def, (d) => defPower(d, p, sk(d))));
    const r = A / D;
    const prev = old.find((b) => b.prov === p.id && b.atkSide === atkSide);
    S.battles.push({ prov: p.id, atkSide, atk: atk.map((d) => d.id), def: def.map((d) => d.id), since: prev?.since ?? S.hour, ratio: r });
    const hurt = (d: Div, x: number) => {
      const o = Math.min(6, 1.9 * x * range(S, 0.6, 1.4));
      d.org = Math.max(0, d.org - o);
      d.men = Math.max(3, d.men - o * 0.15);
      d.tanks = Math.max(0, d.tanks - o * 0.07 * (d.tanks / 30));
      d.guns = Math.max(0, d.guns - o * 0.04);
      d.lastFight = S.hour;
    };
    for (const d of def) hurt(d, r ** 0.85);
    for (const d of atk) { hurt(d, (1 / r) ** 0.85); d.lastAttack = S.hour; d.dig = 0; }
  }
  for (const b of S.battles) {
    for (const id of b.atk) {
      const d = S.divs[id];
      if (d.alive && d.org < 15) {
        halt(d);
        radio(S, d, `${M.provs[b.prov].name} 공격을 중단합니다. 병력이 한계입니다.`, b.prov);
      }
    }
    for (const id of b.def) if (S.divs[id].alive && S.divs[id].org < 12) retreat(S, M, S.divs[id], b);
  }
}

export function retreat(S: State, M: WorldMap, d: Div, b: Pick<Battle, 'prov' | 'atk'>) {
  const opts = M.provs[d.loc].adj
    .filter((n) => S.owner[n] === d.side && !enemiesAt(S, n, d.side).length && divsAt(S, n, d.side).length < MAX_STACK + 1)
    .map((n) => ({ n, s: M.provs[n].adj.filter((k) => S.owner[k] !== d.side).length + divsAt(S, n, d.side).length }))
    .sort((a, c) => a.s - c.s);
  const from = M.provs[d.loc];
  halt(d); d.dig = 0;
  if (!opts.length) { destroy(S, M, d, b.atk); return; }
  d.loc = opts[0].n;
  d.org = Math.max(d.org, 8);
  radio(S, d, `${from.name}에서 물러납니다. ${josa(M.provs[d.loc].name, '으로')} 후퇴 중.`, from.id);
}

function destroy(S: State, M: WorldMap, d: Div, by: number[]) {
  d.alive = false; d.rebuildAt = S.hour + 96; d.order = null;
  log(S, { kind: 'front', prov: d.loc, text: `${SIDE_SHORT[d.side]} ${josa(divLabel(d), '이')} ${M.provs[d.loc].name}에서 포위되어 항복했습니다.` });
  for (const id of by) credit(S, S.divs[id], 15);
}

function march(S: State, M: WorldMap) {
  for (const d of S.divs) {
    if (!d.alive || d.moveTo < 0) continue;
    const p = M.provs[d.moveTo];
    if (enemiesAt(S, p.id, d.side).length) { d.prog = Math.min(d.prog, 0.5); continue; }
    if (S.owner[p.id] === d.side && divsAt(S, p.id, d.side).length >= MAX_STACK && !d.path.length) { halt(d); continue; }
    d.dig = 0;
    d.prog += 1 / moveHours(S, p, d);
    if (d.prog < 1) continue;
    d.loc = p.id; d.prog = 0;
    d.moveTo = d.path.shift() ?? -1;
    if (S.owner[p.id] !== d.side) {
      S.owner[p.id] = d.side;
      credit(S, d, 5 + p.vp * 2);
      radio(S, d, `${josa(p.name, '을')} 점령했습니다.`);
      if (p.vp) log(S, { kind: 'front', prov: p.id, text: `${SIDE_SHORT[d.side]}군이 ${josa(p.name, '을')} 점령했습니다.` });
    }
  }
}

function recover(S: State, M: WorldMap) {
  for (const d of S.divs) {
    if (!d.alive) {
      if (S.hour < d.rebuildAt) continue;
      const cap = M.provs.find((p) => p.capital && p.home === d.side)!;
      Object.assign(d, { alive: true, loc: cap.id, men: 50, tanks: d.kind === 'armor' ? 10 : 2, guns: 6, org: 40, dig: 0, moveTo: -1, path: [], prog: 0, supplied: true, outH: 0, excuse: '' });
      radio(S, d, `${cap.name}에서 재편성을 마쳤습니다.`);
      continue;
    }
    const busy = isFighting(S, d);
    if (!d.supplied && d.outH > 12) { d.org = Math.max(0, d.org - 0.5); d.men = Math.max(3, d.men - 0.15); }
    else if (!busy) d.org = Math.min(100, d.org + (d.moveTo >= 0 ? 0.25 : 1.15));
    if (!busy && d.moveTo < 0) d.dig = Math.min(1, d.dig + 1 / 72);
  }
  for (const s of S.sides) if (S.hour >= s.airAt) { s.airAt = S.hour + 30; s.air = Math.min(AIR_MAX, s.air + 1); }
}

const CAP = (d: Div): [number, number, number] => d.kind === 'armor' ? [100, 45, 14] : [100, 10, 24];
const COST = [0.5, 1.4, 1.2];
/** 6시간마다 생산하고, 보급이 닿는 사단부터 모자란 만큼 채운다. */
function produce(S: State, M: WorldMap) {
  for (const side of [0, 1] as Side[]) {
    const s = S.sides[side];
    const pts = factories(S, M, side) / 4;
    for (let i = 0; i < 3; i++) s.stock[i] = Math.min(60, s.stock[i] + (pts * s.prod[i]) / 100 / COST[i]);
    const list = S.divs.filter((d) => d.alive && d.side === side && d.supplied && !isFighting(S, d))
      .sort((a, b) => Number(b.corps === s.prio) - Number(a.corps === s.prio) || a.men - b.men);
    const keys = ['men', 'tanks', 'guns'] as const;
    for (const d of list) keys.forEach((k, i) => {
      const give = Math.min(s.stock[i], Math.max(0, CAP(d)[i] - d[k]), i === 0 ? 4 : 2);
      d[k] += give; s.stock[i] -= give;
    });
  }
}

// ───────── 사람의 경력 ─────────
export const RANKS = ['이병', '일병', '상병', '병장', '하사', '중사'];
export const RANK_AT = [0, 15, 40, 75, 120, 170];
export const PROMOTE_AT: Record<'soldier' | Level, number> = { soldier: 220, D: 90, C: 140, S: Infinity };

export function playerLevel(S: State): 'soldier' | Level {
  const p = S.player!;
  return p.seat < 0 ? 'soldier' : S.seats[p.seat].level;
}
export function addMerit(S: State, n: number) {
  const p = S.player;
  if (!p) return;
  p.merit = Math.max(0, Math.round(p.merit + n));
  const lv = playerLevel(S);
  if (lv === 'soldier') {
    while (p.rank < RANKS.length - 1 && p.merit >= RANK_AT[p.rank + 1]) {
      p.rank++;
      log(S, { kind: 'career', side: p.side, text: `${RANKS[p.rank]}으로 진급했습니다.`.replace('사으로', '사로') });
    }
  }
  if (!p.offer && p.merit >= PROMOTE_AT[lv]) p.offer = lv === 'soldier' ? 'D' : lv === 'D' ? 'C' : 'S';
}
function credit(S: State, d: Div, n: number) {
  const p = S.player;
  if (!p || d.side !== p.side) return;
  const lv = playerLevel(S);
  if (lv === 'D' && p.div === d.id) addMerit(S, n);
  else if (lv === 'C' && S.seats[p.seat].idx === d.corps) addMerit(S, n * 0.6);
}
/** 자리에 앉는다. 원래 있던 봇은 물러나고, 비운 자리는 봇이 이어받는다. */
export function takeSeat(S: State, level: 'soldier' | Level, idx: number) {
  const p = S.player!;
  const old = S.seats[p.seat];
  if (old) { old.human = false; old.name = pick(S, CMD_NAMES[p.side].filter((n) => !S.seats.some((s) => s.name === n))); }
  p.offer = null; p.trust = 60; p.judgedAt = S.hour;
  if (level === 'soldier') { p.seat = -1; p.div = p.side * 8 + idx; return; }
  p.merit = 0;
  const st = S.seats[seatId(p.side, level, idx)];
  st.human = true; st.name = p.name;
  p.seat = st.id;
  p.div = level === 'D' ? p.side * 8 + idx : -1;
}

/** 하루에 한 번 상관이 평가한다. 명령을 무시하면 신임을 잃고, 바닥나면 강등된다. */
function judgePlayer(S: State) {
  const p = S.player;
  if (!p || S.hour - p.judgedAt < 24) return;
  const lv = playerLevel(S);
  if (lv === 'soldier' || lv === 'S') { p.judgedAt = S.hour; return; }
  p.judgedAt = S.hour;
  let good: boolean | null = null;
  const idx = S.seats[p.seat].idx;
  if (lv === 'D') {
    const d = S.divs[p.div], o = d.order;
    if (!d.alive || !o || S.hour - o.since < 18) return;
    const heading = d.moveTo === o.target || d.path.includes(o.target);
    good = o.kind === 'attack'
      ? S.owner[o.target] === p.side || heading || S.hour - d.lastAttack < 24
      : d.loc === o.target || heading;
  } else {
    const o = S.sides[p.side].obj[idx as CorpsNo];
    if (!o) return;
    good = S.owner[o.target] === p.side || (o.stance === 'attack' && S.divs.some((d) => d.side === p.side && d.corps === idx && S.hour - d.lastAttack < 24));
  }
  p.trust = Math.max(0, Math.min(100, p.trust + (good ? 6 : -14)));
  const boss = lv === 'D' ? S.seats[seatId(p.side, 'C', S.divs[p.div].corps)] : S.seats[seatId(p.side, 'S', 0)];
  const from = `${lv === 'D' ? '군단장' : '총사령관'} ${boss.name}`;
  if (!good) log(S, { kind: 'career', side: p.side, from, text: p.trust > 25 ? '왜 명령대로 움직이지 않나? 신임이 떨어졌다.' : '마지막 경고다. 다음에도 어기면 해임한다.' });
  if (p.trust > 0) return;
  log(S, { kind: 'career', side: p.side, from, text: lv === 'D' ? '귀관을 해임한다. 병사로 복무하라.' : '귀관을 해임한다. 사단을 맡아라.' });
  takeSeat(S, lv === 'D' ? 'soldier' : 'D', lv === 'D' ? idx : idx * 4);
  if (lv === 'D') { p.rank = 0; p.merit = 0; }
}

function checkEnd(S: State, M: WorldMap) {
  const end = (w: Side | -1, why: string) => { S.winner = w; S.endReason = why; log(S, { kind: 'front', text: why }); };
  for (const p of M.provs) if (p.capital && S.owner[p.id] !== p.home) {
    return end(S.owner[p.id], `${SIDE_SHORT[p.home]}의 수도 ${josa(p.name, '이')} 함락됐습니다.`);
  }
  const v = [vpOf(S, M, 0), vpOf(S, M, 1)];
  for (const side of [0, 1] as Side[]) if (v[side] <= 10) return end((1 - side) as Side, `${josa(SIDE_SHORT[side], '이')} 주요 도시를 모두 잃고 항복했습니다.`);
  if (S.hour >= END_HOUR) end(v[0] === v[1] ? -1 : v[0] > v[1] ? 0 : 1, `휴전이 성립됐습니다. 도시 점수는 ${v[0]} 대 ${v[1]}입니다.`);
}
