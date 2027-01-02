import { runBots, thinkers } from './bots';
import { aid, answer, ask, leavePact, runPacts, share } from './pact';
import { foresee, type Plans } from './foresee';
import { seatLevel, seatNo } from './platoon';
import { runRaids } from './raids';
import { pick, rand, range } from './rng';
import { modeOf, modeWith } from './modes';
import { airMax, armyOf, capOf, cleanLevel, cleanRules, kindOfTpl, prodRate, slotTypes, tplCap, tplOf } from './rules';
import { CMD_NAMES, SPARE_NAMES, josa } from './text';
import type { BotLevel, Battle, Cmd, CorpsNo, Div, Level, LogItem, ModeId, Objective, Player, Province, Rules, Seat, Side, SideState, State, WorldMap } from './types';

export const MAX_STACK = 3;
/** 지형이 방어를 돕는 배율, 다 판 참호가 더하는 방어력, 다 파는 데 걸리는 시간 */
export const TERRAIN_BONUS = { plain: 1, forest: 1.15, hill: 1.25, city: 1.35 }, DIG_BONUS = 0.45, DIG_HOURS = 72;
const START_HOUR = 6;
/** 저장 파일에 무한대를 쓸 수 없어서 쓰는 값 */
const NEVER = 1e9;

// ───────── 조회 ─────────
export const seatId = (S: State, side: Side, level: Level, idx: number) =>
  S.seats.findIndex((s) => s.side === side && s.level === level && s.idx === idx);
export const seatOfDiv = (S: State, d: Div) => S.seats[d.seat];
export const divOfSeat = (S: State, seat: number) => S.divs.find((d) => d.seat === seat)!;
export const divsOf = (S: State, side: Side) => S.divs.filter((d) => d.side === side);
export const hostile = (S: State, a: Side, b: Side) => S.team[a] !== S.team[b];
export const ours = (S: State, prov: number, side: Side) => S.team[S.owner[prov]] === S.team[side];
export const short = (S: State, side: Side) => S.names[side].short;
export const playerOf = (S: State, id: string) => S.players.find((p) => p.id === id);
export const skillOf = (S: State, seat: Seat) => (seat.human ? seat.skill : Math.max(0.05, Math.min(1, seat.skill + [-0.2, 0, 0.3, 0.6][seatLevel(S, seat)])));
export const divLabel = (d: Div) => `제${d.num}${{ inf: '', armor: '기갑', art: '포병' }[d.kind]}사단`;
export const clock = (h: number) => {
  const t = h + START_HOUR;
  return { day: Math.floor(t / 24) + 1, hour: t % 24 };
};
export const divsAt = (S: State, prov: number, side?: Side) =>
  S.divs.filter((d) => d.alive && d.loc === prov && (side === undefined || d.side === side));
export const enemiesAt = (S: State, prov: number, side: Side) => S.divs.filter((d) => d.alive && d.loc === prov && hostile(S, d.side, side));
export const friendsAt = (S: State, prov: number, side: Side) => S.divs.filter((d) => d.alive && d.loc === prov && !hostile(S, d.side, side));
export const battleOf = (S: State, divId: number) =>
  S.battles.find((b) => b.def.includes(divId)) ?? S.battles.find((b) => b.atk.includes(divId));
export const isFighting = (S: State, d: Div) => S.hour - d.lastFight <= 1;

export function atkPower(d: Div, p: Province, skill: number): number {
  const tank = { plain: 2.4, forest: 1.1, hill: 1.3, city: 0.9 }[p.terrain];
  return (d.ak ?? 1) * (d.men * 0.6 + d.guns * 1.3 + d.tanks * tank) * (0.3 + 0.7 * d.org / 100) * (d.supplied ? 1 : 0.55) * (0.85 + 0.3 * skill);
}
export function defPower(d: Div, p: Province, skill: number): number {
  const ter = TERRAIN_BONUS[p.terrain];
  return (d.dk ?? 1) * (d.men * 0.85 + d.guns * 1.1 + d.tanks * 1.1) * (0.3 + 0.7 * d.org / 100) * ter * (1 + d.dig * DIG_BONUS) * (d.supplied ? 1 : 0.6) * (0.85 + 0.3 * skill);
}
/** side가 이 지역을 칠 때 맞설 적의 방어력 */
export const foeDefense = (S: State, M: WorldMap, prov: number, side: Side) =>
  enemiesAt(S, prov, side).reduce((a, d) => a + defPower(d, M.provs[prov], seatOfDiv(S, d).skill), 0);

/** 우리 땅, 우리 사단, 그리고 그와 맞닿은 지역만 보인다. 봇도 같은 규칙을 쓴다. */
export function visibleSet(S: State, M: WorldMap, side: Side): Set<number> {
  const v = new Set<number>();
  const see = (p: number) => { v.add(p); for (const q of M.provs[p].adj) v.add(q); };
  S.owner.forEach((o, p) => { if (!hostile(S, o, side)) see(p); });
  for (const d of S.divs) if (d.alive && !hostile(S, d.side, side)) see(d.loc);
  return v;
}
export const frontProvs = (S: State, M: WorldMap, side: Side) =>
  M.provs.filter((p) => S.owner[p.id] === side && p.adj.some((q) => !ours(S, q, side)));

/** 해협을 건너는 중인지 */
const M_SEA = (p: Province, d: Div) => p.sea.includes(d.loc);
const moveHours = (S: State, p: Province, d: Div) =>
  ({ plain: 11, forest: 16, hill: 18, city: 13 })[p.terrain] * (tplOf(S, d).arm >= 4 ? 0.72 : 1)
  * (100 / (S.rules?.nations[d.side].speed ?? 100)) * (M_SEA(p, d) ? 1.7 : 1) * (ours(S, p.id, d.side) ? 0.8 : p.capital ? 3.2 : p.vp ? 1.9 : 1.35); // 도시는 민병대가 버텨 점령이 더디다

const ROUGH = { plain: 1, forest: 1.4, hill: 1.5, city: 1.1 };
/** 출발지를 뺀 경로. 적이 지키는 지역은 비싸게 쳐서 되도록 돌아간다. */
export function findPath(S: State, M: WorldMap, side: Side, from: number, to: number): number[] {
  const N = M.provs.length, dist = new Float64Array(N).fill(Infinity), prev = new Int16Array(N).fill(-1), foes = new Uint8Array(N), wait = new Uint8Array(N);
  for (const d of S.divs) if (d.alive && hostile(S, d.side, side)) foes[d.loc]++;
  dist[from] = 0;
  const open = [from];
  while (open.length) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[k]]) k = i;
    const u = open[k]; open.splice(k, 1); wait[u] = 0;
    if (u === to) break;
    for (const v of M.provs[u].adj) {
      const p = M.provs[v];
      const c = ROUGH[p.terrain] + (ours(S, v, side) ? 0 : 0.6) + (p.sea.includes(u) ? 0.8 : 0) + foes[v] * 3;
      if (dist[u] + c < dist[v]) { dist[v] = dist[u] + c; prev[v] = u; if (!wait[v]) { wait[v] = 1; open.push(v); } }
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
  S.log.push({ id: ++S.logId, h: S.hour, side: -1, from: '', corps: -1, div: -1, prov: -1, to: '', ...it });
  if (S.log.length > 160) S.log.splice(0, S.log.length - 160);
}
export function radio(S: State, d: Div, text: string, prov = d.loc) {
  log(S, { kind: 'radio', side: d.side, from: `${divLabel(d)} ${seatOfDiv(S, d).name}`, text, corps: d.corps, div: d.id, prov });
}

// ───────── 시작 ─────────
export function newState(M: WorldMap, seed: number, modeId: ModeId = 'classic', level: BotLevel = 1, rules?: Rules | null, ally: BotLevel = 1): State {
  const mode = modeWith(modeId, M.world, M.size), N = mode.nations.length;
  const box = { rng: seed ^ 0x5bd1e995 };
  const owner = M.provs.map((p) => p.home);
  if (modeId === 'civil') splitCountry(M, box, owner);
  const seats: Seat[] = [], divs: Div[] = [];
  const low = modeId === 'civil' ? 0.1 : 0.25;
  mode.nations.forEach((_, side) => {
    const R = rules?.nations[side], army = armyOf(modeId, rules, side, M.world, M.size), divN = army.reduce((a, u) => a + u.n, 0), spare = SPARE_NAMES.slice() as string[];
    const names = CMD_NAMES[side].slice() as string[];
    const sit = (level: Level, idx: number) => {
      seats.push({
        id: seats.length, side, level, idx, name: names.splice(Math.floor(rand(box) * names.length), 1)[0] ?? spare.shift() ?? '무명 장교', human: false,
        aggr: range(box, 0.1, 0.95), loyal: range(box, low, 1), skill: Math.max(0.05, Math.min(1, range(box, 0.2, 0.95) + ((R?.staff ?? 1) - 1) * 0.25)),
      });
      const own = R?.seats[seatNo({ level, idx })];
      if (own) for (const k of ['aggr', 'loyal', 'skill'] as const) if (own[k] >= 0) seats[seats.length - 1][k] = Math.max(0.05, own[k] / 100);
      return seats.length - 1;
    };
    sit('S', 0); sit('C', 0); sit('C', 1);
    const spots = deploy(M, owner, side, divN), half = Math.ceil(divN / 2);
    const types = slotTypes(army);
    for (let i = 0; i < divN; i++) {
      const corps = (i < half ? 0 : 1) as CorpsNo, tpl = types[i], kind = kindOfTpl(army[tpl]), full = tplCap(army[tpl]);
      const put = (k: 0 | 1 | 2, part: number) => Math.min(full[k], Math.round(full[k] * part * ((R?.fill ?? 100) / 100)));
      divs.push({
        id: divs.length, side, corps, num: i + 1, kind, tpl, seat: sit('D', i), loc: spots[i],
        men: put(0, 0.95), tanks: put(1, kind === 'armor' ? 0.75 : 0.4), guns: put(2, 0.68), org: R?.org ?? 90, dig: (R?.dig ?? (mode.holdout === side ? 80 : 30)) / 100,
        ...(R && R.atk !== 100 ? { ak: R.atk / 100 } : {}), ...(R && R.def !== 100 ? { dk: R.def / 100 } : {}),
        supplied: true, outH: 0, cutUntil: 0, moveTo: -1, prog: 0, path: [], order: null, excuse: '', pressedUntil: 0,
        alive: true, rebuildAt: 0, lastFight: -99, lastAttack: -99,
      });
    }
  });
  const S: State = {
    v: 2, level, ...(ally === 1 ? {} : { ally }), seed, rng: seed, hour: 0, mode: modeId, shape: M.shape, ...(M.size === undefined ? {} : { size: M.size }), team: mode.team.slice(), names: mode.nations.map(({ name, short }) => ({ name, short })),
    out: Array(N).fill(false), endHour: (rules?.days ?? mode.days) * 24, ...(rules ? { rules } : {}), ...(M.world ? { world: M.world } : {}), owner, divs, seats,
    sides: mode.nations.map((_, i): SideState => ({ prod: [50, 25, 25], stock: [10, 2, 2].map((v) => v * [0, 1, 4][rules?.nations[i].stock ?? 1]) as SideState['stock'], prio: null, air: Math.min(1, rules?.nations[i].air ?? 1), airAt: 30, obj: [null, null], plan: [null, null] })),
    battles: [], log: [], logId: 0, players: [], winner: null, endReason: '',
  };
  const open: Record<ModeId, string> = {
    classic: '새벽 6시, 양국이 선전포고했습니다. 전 전선에서 교전이 예상됩니다.',
    tri: '새벽 6시, 삼국의 평화 조약이 깨졌습니다. 이제 모두가 적입니다.',
    alliance: '새벽 6시, 두 동맹이 서로 선전포고했습니다.',
    civil: '새벽 6시, 군이 둘로 갈라졌습니다. 나라 곳곳에서 총성이 들립니다.',
    custom: mode.team.every((t, i) => t === i) ? '새벽 6시, 나라들이 서로 선전포고했습니다. 이제 모두가 적입니다.' : '새벽 6시, 동맹들이 서로 선전포고했습니다.',
    invasion: `새벽 6시, 카르덴군이 국경을 넘었습니다. 벨로아는 ${Math.round(S.endHour / 24)}일을 버텨야 합니다.`,
  };
  log(S, { kind: 'front', text: open[modeId] });
  return S;
}

/** 내전: 점대칭을 지키면서 땅을 얼룩덜룩하게 나눈다. 수도 주변은 갈라지지 않는다. */
function splitCountry(M: WorldMap, box: { rng: number }, owner: Side[]) {
  const a = range(box, 0, 6.28), b = range(box, 0, 6.28);
  const cx = M.w / 2, cy = M.h / 2, mc = Math.max(...M.provs.map((p) => p.c)) / 2, mr = Math.max(...M.provs.map((p) => p.r)) / 2, caps = M.provs.filter((p) => p.capital);
  for (const p of M.provs) {
    const x = (p.c - mc) / mc, y = (p.r - mr) / mr;
    // 홀함수라서 반대편 지역은 반드시 반대 진영이 된다.
    const v = -x * 0.55 + Math.sin(x * 3.6 + y * 2.4 * Math.cos(a)) * 0.5 + Math.sin(y * 3.1 * Math.sin(b) - x * 2.2) * 0.45;
    owner[p.id] = v > 0 ? 0 : 1;
    const cap = caps.find((q) => Math.abs(q.c - p.c) <= 1 && Math.abs(q.r - p.r) <= 1);
    if (cap) owner[p.id] = cap.home;
    else if (Math.abs(v) < 1e-6) owner[p.id] = (p.x - cx) * 2 + (p.y - cy) < 0 ? 0 : 1;
  }
}

/** 전선에 고르게, 나머지는 가까운 도시에. 1군단이 북쪽(또는 서쪽)을 맡는다. */
function deploy(M: WorldMap, owner: Side[], side: Side, n: number): number[] {
  const mine = M.provs.filter((p) => owner[p.id] === side), cap = mine.find((p) => p.capital)!;
  const key = lateral(M, cap);
  const front = mine.filter((p) => p.adj.some((q) => owner[q] !== side && !p.sea.includes(q))).sort((a, b) => key(a) - key(b));
  const F = front.length ? front : mine;
  const rear = mine.filter((p) => p.vp && !F.includes(p)).sort((a, b) => Math.min(...F.map((f) => Math.hypot(f.x - a.x, f.y - a.y))) - Math.min(...F.map((f) => Math.hypot(f.x - b.x, f.y - b.y))));
  const half = Math.ceil(n / 2), out: number[] = [];
  for (const [from, cnt] of [[0, half], [1, n - half]]) {
    const line = F.length > 1 ? (from ? F.slice(Math.floor(F.length / 2)) : F.slice(0, Math.ceil(F.length / 2))) : F;
    const at = cnt > 3 ? cnt - 1 : cnt;
    const ids = Array.from({ length: at }, (_, i) => line[Math.min(line.length - 1, Math.floor(((i + 0.5) / at) * line.length))].id);
    if (cnt > at) ids.push((rear.slice().sort((a, b) => Math.hypot(a.x - line[0].x, a.y - line[0].y) - Math.hypot(b.x - line[0].x, b.y - line[0].y))[0] ?? cap).id);
    out.push(...ids);
  }
  // 나라가 좁아 한곳에 너무 몰리면 가까운 우리 땅으로 나눈다.
  const at = (p: number) => out.filter((x) => x === p).length;
  out.forEach((p, i) => {
    if (at(p) <= MAX_STACK) return;
    const q = mine.filter((x) => at(x.id) < MAX_STACK).sort((a, b) => Math.hypot(a.x - M.provs[p].x, a.y - M.provs[p].y) - Math.hypot(b.x - M.provs[p].x, b.y - M.provs[p].y))[0];
    if (q) out[i] = q.id;
  });
  return out;
}
/** 전선을 따라 늘어선 순서. 봇이 군단 구역을 나눌 때도 쓴다. */
export function lateral(M: WorldMap, cap: Province): (p: Province) => number {
  const dx = M.w / 2 - cap.x, dy = M.h / 2 - cap.y;
  return Math.abs(dx) >= Math.abs(dy) * 0.9 ? (p) => p.y : (p) => p.x;
}
export const capitalOf = (M: WorldMap, side: Side) => M.provs.find((p) => p.capital && p.home === side)!;

/** 예전 저장 파일(두 나라 전용)을 지금 형식으로 바꾼다. */
export function upgrade(raw: unknown): State | null {
  const o = raw as { v?: number; player?: Player | null } & Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  if (o.v === 2) {
    if (!Array.isArray(o.players)) return null;
    const S = { ...o, level: cleanLevel(o.level), ...(o.ally === undefined ? {} : { ally: cleanLevel(o.ally) }) } as unknown as State;
    if (S.rules) S.rules = cleanRules(S.rules, S.mode, S.world, S.size);
    // 포병사단이 따로 없던 때의 저장
    for (const d of S.divs) if (d.kind === 'inf' && S.rules) d.kind = kindOfTpl(tplOf(S, d));
    return S;
  }
  if (o.v !== 1 || !o.player) return null;
  const { player, ...rest } = o;
  const mode = modeOf('classic');
  const S = { ...rest, v: 2, level: 1, mode: 'classic', shape: 'continent', team: [0, 1], names: mode.nations.map(({ name, short }) => ({ name, short })), out: [false, false], endHour: 960, players: [{ ...player, id: 'me' }] } as unknown as State;
  for (const d of S.divs) { d.seat = d.side * 11 + 2 + d.num; d.cutUntil = 0; }
  for (const l of S.log) l.to = '';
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
    case 'ask': case 'answer': case 'aid':
      if (me.level !== 'S') return no('동맹과의 일은 총사령관만 정합니다.');
      return cmd.t === 'ask' ? ask(S, M, me, cmd.to, cmd.prov, cmd.kind) : cmd.t === 'answer' ? answer(S, M, me, cmd.id, cmd.corps) : aid(S, me, cmd.to);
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
      const broke = me.human ? leavePact(S, me, cmd.corps, cmd.target) : '';
      if (old && old.target === o.target && old.stance === o.stance) return yes();
      sd.obj[cmd.corps] = o; sd.plan[cmd.corps] = null;
      log(S, { kind: 'order', side: me.side, from: `총사령관 ${me.name}`, corps: cmd.corps, prov: cmd.target, text: `${cmd.corps + 1}군단, ${o.stance === 'attack' ? `${josa(tp!.name, '을')} 점령하라.` : `${tp!.name} 일대를 사수하라.`}` });
      return yes(`${cmd.corps + 1}군단에 목표를 내렸습니다.${broke}`);
    }
    case 'air':
      if (me.level !== 'S') return no('폭격은 총사령관만 승인합니다.');
      return strike(S, M, me.side, cmd.prov);
    case 'askAir': {
      const boss = S.seats[seatId(S, me.side, 'S', 0)];
      if (boss.human || me.level === 'S') return no('직접 폭격을 지시하세요.');
      if (!enemiesAt(S, cmd.prov, me.side).length) return no('그곳에는 적이 없습니다.');
      if (sd.air < 1) return no('출격할 폭격기가 없습니다.');
      const trust = S.players.find((p) => p.seat === seat)?.trust ?? 50;
      if (rand(S) < 0.3 + trust / 140) return strike(S, M, me.side, cmd.prov);
      log(S, { kind: 'radio', side: me.side, from: `총사령관 ${boss.name}`, corps: me.level === 'C' ? me.idx as CorpsNo : divOfSeat(S, me.id).corps, div: -1, prov: cmd.prov, text: '폭격 요청은 거절한다. 더 급한 전선이 있다.' });
      return no('총사령관이 폭격 요청을 거절했습니다.');
    }
    case 'fire': {
      if (me.level !== 'S') return no('해임은 총사령관만 할 수 있습니다.');
      const st = seatOfDiv(S, d!);
      if (st.human) return no('사람이 맡은 자리입니다.');
      const used = new Set(S.seats.map((s) => s.name));
      const old = st.name;
      st.name = pick(S, free(CMD_NAMES[me.side], used));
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
      if (human || S.players.some((p) => p.div === d!.id)) log(S, { kind: 'order', side: me.side, from: `${me.level === 'S' ? '총사령관' : `${me.idx + 1}군단장`} ${me.name}`, corps: d!.corps, div: d!.id, prov: cmd.target, text: `${divLabel(d!)}, ${cmd.kind === 'attack' ? `${tp!.name} 방면으로 공격하라.` : `${josa(tp!.name, '을')} 지켜라.`}` });
      return yes(`${divLabel(d!)}에 명령을 보냈습니다.`);
    }
    case 'move': {
      if (!ownDiv) return no('사단은 사단장만 직접 움직입니다.');
      if (cmd.target === d!.loc) return halt(d!);
      const path = findPath(S, M, d!.side, d!.loc, cmd.target);
      if (!path.length) return no('갈 수 있는 길이 없습니다.');
      if (d!.moveTo !== path[0]) { d!.moveTo = path[0]; d!.prog = 0; }
      d!.path = path.slice(1); d!.gun = null;
      return yes(`${josa(tp!.name, '으로')} 이동합니다.`);
    }
    case 'halt':
      if (!ownDiv) return no('사단은 사단장만 직접 움직입니다.');
      d!.gun = null;
      return halt(d!);
    case 'shell': {
      if (!ownDiv && !ownCorps && me.level !== 'S') return no('예하 사단에만 포격을 명령할 수 있습니다.');
      if (!cmd.on) { d!.gun = null; return yes('포격을 멈췄습니다.'); }
      const why = cantShell(S, M, d!, cmd.prov);
      if (why) return no(why);
      d!.gun = { to: cmd.prov, man: me.human };
      return yes(`${josa(divLabel(d!), '이')} ${josa(tp!.name, '을')} 포격합니다.`);
    }
  }
}
function halt(d: Div): Result {
  d.moveTo = -1; d.prog = 0; d.path = [];
  return yes('정지하고 참호를 팝니다.');
}

/** 포격에 필요한 포와, 다시 쏘기까지 걸리는 시간 */
export const SHELL_GUNS = 10, SHELL_GAP = 12;
/** 이 사단이 그 지역을 포격할 수 없는 까닭. 할 수 있으면 빈 글 */
export function cantShell(S: State, M: WorldMap, d: Div, to: number): string {
  if (!M.provs[d.loc].adj.includes(to) || M.provs[to].sea.includes(d.loc)) return '포가 닿지 않는 곳입니다.';
  if (!enemiesAt(S, to, d.side).length) return '그곳에는 적이 없습니다.';
  if (d.guns < SHELL_GUNS) return `포가 모자랍니다. ${SHELL_GUNS}문은 있어야 합니다.`;
  if (d.moveTo >= 0) return '움직이는 중에는 포를 쏠 수 없습니다.';
  return d.supplied ? '' : '보급이 끊겨 포탄이 없습니다.';
}
/** 한 번 쏠 때의 세기. 포를 가득 채운 포병사단이 1에 가깝다. */
export const shellPower = (S: State, d: Div) => ((S.rules?.shell ?? 100) / 100) * (d.guns / 40) * (0.85 + 0.3 * skillOf(S, seatOfDiv(S, d)));
/** 표적을 정해 둔 사단은 12시간마다 쏜다. 참호를 부수고 조직력을 깎지만 포격만으로 적을 무너뜨리지는 못한다. */
function shelling(S: State, M: WorldMap) {
  if (S.shells?.length) S.shells = S.shells.filter((x) => S.hour - x.h < 3);
  for (const d of S.divs) {
    if (!d.gun) continue;
    if (!d.alive || cantShell(S, M, d, d.gun.to)) { d.gun = null; continue; }
    if (S.hour < (d.gunAt ?? 0) || isFighting(S, d)) continue;
    const to = d.gun.to, k = shellPower(S, d);
    d.gunAt = S.hour + SHELL_GAP; d.guns = Math.max(0, d.guns - 0.6);
    for (const e of enemiesAt(S, to, d.side)) {
      e.org = Math.max(Math.min(e.org, 25), e.org - 7 * k); e.dig = Math.max(0, e.dig - 0.3 * k); e.men = Math.max(5, e.men - 0.8 * k);
      if (S.players.some((p) => p.div === e.id) && S.hour >= (e.hitAt ?? 0)) { e.hitAt = S.hour + 48; radio(S, e, `적 포격을 받고 있습니다. 참호가 무너지고 있습니다.`); }
    }
    (S.shells ??= []).push({ from: d.loc, to, side: d.side, h: S.hour });
    if (S.battles.some((b) => b.prov === to && !hostile(S, b.atkSide, d.side))) credit(S, d, 1);
  }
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
  log(S, { kind: 'front', prov, text: `${short(S, side)} 폭격기가 ${josa(M.provs[prov].name, '을')} 폭격했습니다.` });
  return yes(`${josa(M.provs[prov].name, '을')} 폭격했습니다.`);
}

// ───────── 한 시간 ─────────
export function step(S: State, M: WorldMap, plans?: Plans) {
  if (S.winner !== null) return;
  dawn(S, M);
  for (const side of thinkers(S)) foresee(S, M, side, plans?.get(side));
  shelling(S, M);
  fight(S, M);
  runRaids(S, M);
  march(S, M);
  recover(S, M);
  if (S.hour % 6 === 0) produce(S, M);
  for (const p of S.players) judgePlayer(S, p);
  if (S.mode === 'civil' && S.hour % 24 === 0) uprising(S, M);
  checkEnd(S, M);
}

/** 한 시간의 앞부분. 최강 사단장이 앞일을 그려 보기 바로 전까지 */
export function dawn(S: State, M: WorldMap) { S.hour++; supply(S, M); runPacts(S, M); runBots(S, M); }

/** 수도(내전은 도시)와 이어져 보급이 닿는 지역 */
export function supplyNet(S: State, M: WorldMap, team: number, owner = S.owner): Set<number> {
  const city = modeOf(S.mode).cityBase || M.split, mine = (p: number) => S.team[owner[p]] === team;
  const q = M.provs.filter((p) => mine(p.id) && (city ? p.vp > 0 : p.capital && S.team[p.home] === team)).map((p) => p.id);
  const ok = new Set(q);
  while (q.length) for (const n of M.provs[q.pop()!].adj) if (mine(n) && !ok.has(n)) { ok.add(n); q.push(n); }
  return ok;
}
function supply(S: State, M: WorldMap) {
  for (const team of new Set(S.team)) {
    const ok = supplyNet(S, M, team);
    for (const d of S.divs) {
      if (S.team[d.side] !== team || !d.alive) continue;
      // 막 점령한 선두 사단은 뒤쪽 이웃이 보급권이면 보급을 받는다.
      const s = S.hour >= d.cutUntil && (ok.has(d.loc) || M.provs[d.loc].adj.some((n) => ok.has(n) && !enemiesAt(S, n, d.side).length));
      if (!s && d.supplied) radio(S, d, S.hour < d.cutUntil ? '보급대가 습격당했습니다. 탄약이 떨어져 갑니다.' : '보급로가 끊겼습니다! 포위된 것 같습니다.');
      d.supplied = s; d.outH = s ? 0 : d.outH + 1;
    }
  }
}

/** 내전: 아무도 지키지 않는 땅은 민심이 돌아선다. */
function uprising(S: State, M: WorldMap) {
  for (const side of S.names.keys()) {
    const c = M.provs.filter((p) => S.owner[p.id] !== side && !p.vp && !S.divs.some((d) => d.alive && (d.loc === p.id || (M.provs[d.loc].adj.includes(p.id) && d.side !== side))));
    if (!c.length || rand(S) > 0.55) continue;
    const p = pick(S, c);
    S.owner[p.id] = side;
    log(S, { kind: 'front', prov: p.id, text: `${p.name}에서 봉기가 일어나 ${short(S, side)} 편으로 돌아섰습니다.` });
  }
}

function fight(S: State, M: WorldMap) {
  const old = S.battles;
  S.battles = [];
  const coming = S.divs.filter((d) => d.alive && d.moveTo >= 0);
  for (const p of M.provs) for (const team of new Set(coming.filter((d) => d.moveTo === p.id).map((d) => S.team[d.side]))) {
    const atk = coming.filter((d) => d.moveTo === p.id && S.team[d.side] === team);
    const atkSide = atk[0].side;
    const def = enemiesAt(S, p.id, atkSide);
    if (!def.length) continue;
    const sk = (d: Div) => skillOf(S, seatOfDiv(S, d));
    const top = (a: Div[], f: (d: Div) => number) => a.map(f).sort((x, y) => y - x).slice(0, MAX_STACK).reduce((x, y) => x + y, 0);
    const dirs = new Set(atk.map((d) => d.loc)).size;
    const A = top(atk, (d) => atkPower(d, p, sk(d)) * (M_SEA(p, d) ? 0.72 : 1)) * (1 + 0.18 * (dirs - 1));
    const D = Math.max(1, top(def, (d) => defPower(d, p, sk(d))));
    const r = A / D;
    const prev = old.find((b) => b.prov === p.id && S.team[b.atkSide] === team);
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
    for (const id of b.def) if (S.divs[id].alive && S.divs[id].loc === b.prov && S.divs[id].org < 12) retreat(S, M, S.divs[id], b);
  }
}

/** 적이 치러 오지 않는 땅을 먼저 고른다. 하루 안에 버린 땅으로는 되돌아가지 않으므로, 갈 곳이 거기뿐이면 포위된 것이다. */
export function retreat(S: State, M: WorldMap, d: Div, b: Pick<Battle, 'prov' | 'atk'>) {
  const left = S.hour - (d.fled ?? -99) < 24 ? d.fledFrom : -1, hit = new Set(S.divs.filter((e) => e.alive && e.moveTo >= 0 && hostile(S, e.side, d.side)).map((e) => e.moveTo));
  const opts = M.provs[d.loc].adj
    .filter((n) => n !== left && ours(S, n, d.side) && !enemiesAt(S, n, d.side).length && friendsAt(S, n, d.side).length < MAX_STACK + 1)
    .map((n) => ({ n, s: M.provs[n].adj.filter((k) => !ours(S, k, d.side)).length + friendsAt(S, n, d.side).length + (hit.has(n) ? 50 : 0) }))
    .sort((a, c) => a.s - c.s);
  const from = M.provs[d.loc];
  halt(d); d.dig = 0; d.gun = null;
  // 포위된 채 거듭 무너지면 더 물러설 곳이 없다. 매복으로 잠깐 보급이 끊긴 것은 포위가 아니다.
  if (!opts.length || (!d.supplied && d.outH > 0 && S.hour >= d.cutUntil && S.hour - (d.fled ?? -99) < 24)) { destroy(S, M, d, b.atk); return; }
  d.fled = S.hour; d.fledFrom = d.loc;
  d.loc = opts[0].n;
  d.org = Math.max(d.org, 8);
  radio(S, d, `${from.name}에서 물러납니다. ${josa(M.provs[d.loc].name, '으로')} 후퇴 중.`, from.id);
}

function destroy(S: State, M: WorldMap, d: Div, by: number[]) {
  if (S.goal && d.side === 0) S.goal.fell++;
  d.alive = false; d.rebuildAt = S.hour + 96; d.order = null; d.gun = null;
  log(S, { kind: 'front', prov: d.loc, text: `${short(S, d.side)} ${josa(divLabel(d), '이')} ${M.provs[d.loc].name}에서 포위되어 항복했습니다.` });
  for (const id of by) credit(S, S.divs[id], 15);
}

/** 늘 같은 나라가 먼저 움직이면 유리해지므로 차례를 돌린다. */
export function turnOrder(S: State): Side[] {
  const n = S.names.length, k = Math.floor(S.hour * 0.618 * 7) % n;
  return Array.from({ length: n }, (_, i) => (i + k) % n);
}
function march(S: State, M: WorldMap) {
  for (const d of turnOrder(S).flatMap((side) => divsOf(S, side))) {
    if (!d.alive || d.moveTo < 0) continue;
    const p = M.provs[d.moveTo];
    if (enemiesAt(S, p.id, d.side).length) { d.prog = Math.min(d.prog, 0.5); continue; }
    if (ours(S, p.id, d.side) && friendsAt(S, p.id, d.side).length >= MAX_STACK && !d.path.length) { halt(d); continue; }
    d.dig = 0;
    d.prog += 1 / moveHours(S, p, d);
    if (d.prog < 1) continue;
    d.loc = p.id; d.prog = 0;
    d.moveTo = d.path.shift() ?? -1;
    if (!ours(S, p.id, d.side)) {
      // 동맹의 옛 땅을 되찾으면 돌려준다.
      S.owner[p.id] = !hostile(S, p.home, d.side) && !S.out[p.home] ? p.home : d.side;
      credit(S, d, 5 + p.vp * 2);
      radio(S, d, `${josa(p.name, '을')} 점령했습니다.`);
      if (p.vp) log(S, { kind: 'front', prov: p.id, text: `${short(S, d.side).replace(/군$/, '')}군이 ${josa(p.name, '을')} 점령했습니다.` });
    }
  }
}

function recover(S: State, M: WorldMap) {
  for (const d of S.divs) {
    if (!d.alive) {
      if (S.hour < d.rebuildAt) continue;
      const cap = M.provs.filter((p) => p.vp && ours(S, p.id, d.side) && !enemiesAt(S, p.id, d.side).length).sort((a, b) => Number(b.home === d.side) * b.vp - Number(a.home === d.side) * a.vp)[0];
      if (!cap) continue;
      Object.assign(d, { alive: true, loc: cap.id, men: Math.min(50, capOf(S, d)[0]), tanks: Math.min(d.kind === 'armor' ? 10 : 2, capOf(S, d)[1]), guns: Math.min(6, capOf(S, d)[2]), org: 40, dig: 0, moveTo: -1, path: [], prog: 0, supplied: true, outH: 0, excuse: '' });
      radio(S, d, `${cap.name}에서 재편성을 마쳤습니다.`);
      continue;
    }
    const busy = isFighting(S, d);
    if (!d.supplied && d.outH > 12) { d.org = Math.max(0, d.org - 0.5); d.men = Math.max(3, d.men - 0.15); }
    else if (!busy) d.org = Math.min(100, d.org + (d.moveTo >= 0 ? 0.25 : 1.15) * ((S.rules?.nations[d.side].heal ?? 100) / 100));
    if (!busy && d.moveTo < 0) d.dig = Math.min(1, d.dig + 1 / DIG_HOURS);
  }
  for (const s of S.sides) if (S.hour >= s.airAt) { s.airAt = S.hour + 30; s.air = Math.min(airMax(S, S.sides.indexOf(s)), s.air + 1); }
}

const COST = [0.5, 1.4, 1.2];
/** 6시간마다 생산하고, 보급이 닿는 사단부터 모자란 만큼 채운다. */
function produce(S: State, M: WorldMap) {
  for (const side of S.sides.keys()) {
    if (S.out[side]) continue;
    const s = S.sides[side];
    const pts = (factories(S, M, side) / 4) * prodRate(S, side);
    const made = share(S, side, s.prod.map((v, i) => (pts * v) / 100 / COST[i]));
    for (let i = 0; i < 3; i++) s.stock[i] = Math.min(60, s.stock[i] + made[i]);
    const list = S.divs.filter((d) => d.alive && d.side === side && d.supplied && !isFighting(S, d))
      .sort((a, b) => Number(b.corps === s.prio) - Number(a.corps === s.prio) || a.men - b.men);
    const keys = ['men', 'tanks', 'guns'] as const;
    for (const d of list) keys.forEach((k, i) => {
      const give = Math.min(s.stock[i], Math.max(0, capOf(S, d)[i] - d[k]), i === 0 ? 4 : 2);
      d[k] += give; s.stock[i] -= give;
    });
  }
}

// ───────── 사람의 경력 ─────────
export const RANKS = ['이병', '일병', '상병', '병장', '하사', '중사'];
export const RANK_AT = [0, 15, 40, 75, 120, 170];
export const PROMOTE_AT: Record<'soldier' | Level, number> = { soldier: 220, D: 90, C: 140, S: Infinity };

export function playerLevel(S: State, p: Player): 'soldier' | Level {
  return p.seat < 0 ? 'soldier' : S.seats[p.seat].level;
}
export function addMerit(S: State, p: Player, n: number) {
  p.merit = Math.max(0, Math.round(p.merit + n));
  const lv = playerLevel(S, p);
  if (lv === 'soldier') {
    while (p.rank < RANKS.length - 1 && p.merit >= RANK_AT[p.rank + 1]) {
      p.rank++;
      log(S, { kind: 'career', side: p.side, to: p.id, text: `${josa(RANKS[p.rank], '으로')} 진급했습니다.` });
    }
  }
  if (!S.camp && !p.offer && p.merit >= PROMOTE_AT[lv]) p.offer = lv === 'soldier' ? 'D' : lv === 'D' ? 'C' : 'S';
}
function credit(S: State, d: Div, n: number) {
  for (const p of S.players) {
    if (d.side !== p.side || p.seat < 0) continue;
    const st = S.seats[p.seat];
    if (st.id === d.seat) addMerit(S, p, n);
    else if (st.level === 'C' && st.idx === d.corps) addMerit(S, p, n * 0.6);
  }
}
export function newPlayer(id: string, name: string, side: Side): Player {
  return { id, name, side, seat: -1, div: -1, merit: 0, trust: 60, rank: 0, kills: 0, deaths: 0, battles: 0, wins: 0, raidAt: 0, battleAt: 0, offer: null, judgedAt: 0 };
}
/** 아직 안 쓴 이름. 다 썼으면 예비 이름 */
function free(names: readonly string[], used: Set<string>): string[] {
  const a = names.filter((n) => !used.has(n)), b = SPARE_NAMES.filter((n) => !used.has(n));
  return a.length ? a : b.length ? b : ['무명 장교'];
}
/** 사람이 떠난 자리는 봇이 이어받는다. */
export function leaveSeat(S: State, p: Player) {
  const old = S.seats[p.seat];
  if (old) { old.human = false; old.name = pick(S, free(CMD_NAMES[old.side], new Set(S.seats.map((s) => s.name)))); }
  p.seat = -1; p.div = -1;
}
/** 자리에 앉는다. 다른 사람이 있거나 없는 자리면 false. 병사는 몇 명이든 된다. */
export function takeSeat(S: State, p: Player, level: 'soldier' | Level, idx: number, side: Side = p.side): boolean {
  if (!S.names[side] || S.out[side]) return false;
  const divs = divsOf(S, side);
  const id = level === 'soldier' ? -1 : seatId(S, side, level, idx);
  if (level === 'soldier' ? !divs[idx] : !S.seats[id] || (S.seats[id].human && p.seat !== id)) return false;
  if (p.seat !== id || level === 'soldier') leaveSeat(S, p);
  p.side = side; p.offer = null; p.trust = 60; p.judgedAt = S.hour;
  if (level === 'soldier') { p.div = divs[idx].id; return true; }
  p.merit = 0;
  const st = S.seats[id];
  st.human = true; st.name = p.name;
  p.seat = id;
  p.div = level === 'D' ? divOfSeat(S, id).id : -1;
  return true;
}

/** 하루에 한 번 상관이 평가한다. 명령을 무시하면 신임을 잃고, 바닥나면 강등된다. */
function judgePlayer(S: State, p: Player) {
  if (S.camp || S.hour - p.judgedAt < 24) return; // 캠페인에서는 자리가 임무로 정해져 있다
  const lv = playerLevel(S, p);
  if (lv === 'soldier' || lv === 'S') { p.judgedAt = S.hour; return; }
  p.judgedAt = S.hour;
  let good: boolean | null = null;
  const idx = S.seats[p.seat].idx;
  if (lv === 'D') {
    const d = S.divs[p.div], o = d.order;
    if (!d.alive || !o || S.hour - o.since < 18) return;
    const heading = d.moveTo === o.target || d.path.includes(o.target);
    good = o.kind === 'attack'
      ? ours(S, o.target, p.side) || heading || S.hour - d.lastAttack < 24
      : d.loc === o.target || heading;
  } else {
    const o = S.sides[p.side].obj[idx as CorpsNo];
    if (!o) return;
    good = ours(S, o.target, p.side) || (o.stance === 'attack' && S.divs.some((d) => d.side === p.side && d.corps === idx && S.hour - d.lastAttack < 24));
  }
  p.trust = Math.max(0, Math.min(100, p.trust + (good ? 6 : -14)));
  const boss = lv === 'D' ? S.seats[seatId(S, p.side, 'C', S.divs[p.div].corps)] : S.seats[seatId(S, p.side, 'S', 0)];
  const from = `${lv === 'D' ? '군단장' : '총사령관'} ${boss.name}`;
  if (!good) log(S, { kind: 'career', side: p.side, to: p.id, from, text: p.trust > 25 ? '왜 명령대로 움직이지 않나? 신임이 떨어졌다.' : '마지막 경고다. 다음에도 어기면 해임한다.' });
  if (p.trust > 0) return;
  log(S, { kind: 'career', side: p.side, to: p.id, from, text: lv === 'D' ? '귀관을 해임한다. 병사로 복무하라.' : '귀관을 해임한다. 사단을 맡아라.' });
  const spare = divsOf(S, p.side).find((d) => d.corps === idx && !seatOfDiv(S, d).human);
  if (lv === 'D') takeSeat(S, p, 'soldier', idx);
  else if (!spare || !takeSeat(S, p, 'D', spare.num - 1)) takeSeat(S, p, 'soldier', 0);
  if (lv === 'D') { p.rank = 0; p.merit = 0; }
}

/** 수도를 잃은 나라는 항복하고, 남은 땅은 점령국에 넘어간다. */
function capitulate(S: State, M: WorldMap, side: Side, by: Side, why: string) {
  S.out[side] = true;
  log(S, { kind: 'front', prov: capitalOf(M, side).id, text: why });
  for (const d of divsOf(S, side)) { d.alive = false; d.rebuildAt = NEVER; d.moveTo = -1; d.path = []; d.order = null; }
  S.owner.forEach((o, p) => { if (o === side) S.owner[p] = by; });
  S.sides[side].obj = [null, null];
  for (const p of S.players) if (p.side === side) { leaveSeat(S, p); p.offer = null; }
  S.battles = S.battles.filter((b) => b.atk.some((i) => S.divs[i].alive) && b.def.some((i) => S.divs[i].alive));
}

function checkEnd(S: State, M: WorldMap) {
  const end = (w: number, why: string) => { S.winner = w; S.endReason = why; log(S, { kind: 'front', text: why }); };
  const two = S.names.length === 2;
  let why = '';
  if (S.goal) {
    const g = S.goal, us = S.team[0], foe = S.team[1], names = g.provs.map((q) => M.provs[q].name).join(', ');
    if (g.t === 'take' && g.provs.every((q) => ours(S, q, 0))) return end(us, `${josa(names, '을')} 모두 점령했습니다.`.replace(g.provs.length < 2 ? ' 모두' : '', ''));
    if (g.t === 'link') {
      const ds = g.divs!.map((i) => S.divs[i]), left = ds.filter((d) => d.alive);
      g.divs = left.map((d) => d.id);
      if (!left.length) return end(foe, '갇힌 사단이 모두 무너졌습니다.');
      const net = supplyNet(S, M, us);
      if (left.every((d) => net.has(d.loc))) return end(us, '보급로가 이어졌습니다. 갇혔던 전우들이 돌아옵니다.');
    }
    if (g.t === 'cut') {
      const net = supplyNet(S, M, foe), won = g.provs.filter((q) => ours(S, q, 0)).length;
      if (g.provs.some((q) => !ours(S, q, 0) && net.has(q))) g.lost = undefined;
      else if (won === g.provs.length) return end(us, `${josa(names, '을')} 빼앗았습니다.`);
      else if (g.lost === undefined) { g.lost = S.hour; log(S, { kind: 'front', prov: g.provs[0], text: `${names}의 보급이 끊겼습니다. 하루만 버티면 적이 손을 듭니다.` }); }
      else if (S.hour - g.lost >= 24) return end(us, `보급이 끊긴 ${names}의 적이 항복했습니다.`);
    }
    if (g.t === 'hold') {
      const gone = g.provs.find((q) => !ours(S, q, 0));
      if (gone === undefined) g.lost = undefined; else if (g.lost === undefined) { g.lost = S.hour; log(S, { kind: 'front', prov: gone, text: `${josa(M.provs[gone].name, '을')} 빼앗겼습니다. 하루 안에 되찾아야 합니다.` }); }
      else if (S.hour - g.lost >= 24) return end(foe, `${josa(M.provs[gone].name, '을')} 되찾지 못했습니다.`);
      if (S.hour >= g.by && gone === undefined) return end(us, `${josa(names, '을')} 끝까지 지켜냈습니다.`);
    }
    if (S.hour >= g.by) return end(foe, '기한이 지났습니다.');
  }
  for (const side of S.names.keys()) {
    if (S.out[side]) continue;
    const cap = capitalOf(M, side), by = S.owner[cap.id];
    if (hostile(S, by, side)) why = `${short(S, side)}의 수도 ${josa(cap.name, '이')} 함락됐습니다.`;
    else if (two && S.mode !== 'invasion' && vpOf(S, M, side) <= 10 && M.provs.some((p) => p.home === side && p.vp && !p.capital)) why = `${josa(short(S, side), '이')} 주요 도시를 모두 잃고 항복했습니다.`;
    else continue;
    // 두 나라뿐이면 땅을 넘길 필요 없이 전쟁이 끝난다.
    if (two) return end(S.team[1 - side], why);
    capitulate(S, M, side, by, why);
  }
  const left = new Set(S.team.filter((_, i) => !S.out[i]));
  if (left.size === 1) return end([...left][0], why);
  if (S.hour < S.endHour) return;
  const hold = modeOf(S.mode).holdout;
  if (hold !== undefined) return end(S.team[hold], `${josa(short(S, hold), '이')} 끝까지 수도를 지켜냈습니다.`);
  const sum = [...left].map((t) => ({ t, v: S.names.reduce((a, _, i) => a + (S.team[i] === t ? vpOf(S, M, i) : 0), 0), n: S.names.filter((_, i) => S.team[i] === t).map((x) => x.short).join('·') })).sort((a, b) => b.v - a.v);
  end(sum[0].v === sum[1].v ? -1 : sum[0].t, `휴전이 성립됐습니다. 도시 점수는 ${sum.map((x) => `${x.n} ${x.v}`).join(', ')}입니다.`);
}
