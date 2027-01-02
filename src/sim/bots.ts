import { apply, atkPower, battleOf, cantShell, capitalOf, divsOf, enemiesAt, findPath, foeDefense, friendsAt, frontProvs, hostile, isFighting, lateral, ours, radio, seatId, seatOfDiv, skillOf, strike, supplyNet, turnOrder, visibleSet } from './engine';
import { locked } from './foresee';
import { pactWork } from './pact';
import { runOps } from './ops';
import { seatLevel } from './platoon';
import { capOf } from './rules';
import { pick, rand, range } from './rng';
import { josa } from './text';
import type { CorpsNo, Div, Seat, Side, State, WorldMap } from './types';

/** 봇은 apply()로만 명령하고, 사람이 앉은 자리는 건드리지 않는다. */
export function runBots(S: State, M: WorldMap) {
  if (S.lesson === 'hold') return;
  if (S.lesson === 'mine') {
    for (const d of divsOf(S, 0)) { const seat = seatOfDiv(S, d); if (d.alive && !seat.human) { division(S, M, d, seat); guns(S, M, d, seat); } }
    return;
  }
  for (const side of turnOrder(S)) {
    if (S.out[side]) continue;
    const boss = S.seats[seatId(S, side, 'S', 0)];
    const lvS = seatLevel(S, boss), hard = lvS >= 2;
    if (!hard && S.sides[side].op) S.sides[side].op = null;
    if (!boss.human) {
      if (S.hour % 12 === 1) supreme(S, M, boss);
      if (S.hour % 4 === 2) airForce(S, M, side);
    }
    // 어려움은 정예를 뽑아 작전을 벌이고, 나머지 군단이 평소처럼 전선을 민다. 유인 반격 때는 모두 작전을 따른다.
    if (hard) { if (S.hour % 3 === 1) runOps(S, M, side); if (S.sides[side].op?.k === 'counter') continue; }
    for (const c of [0, 1] as CorpsNo[]) {
      const seat = S.seats[seatId(S, side, 'C', c)];
      if (!seat.human && S.hour % 6 === 2 + c * 2) corps(S, M, seat, c);
    }
  }
  for (const d of turnOrder(S).flatMap((side) => divsOf(S, side))) {
    const seat = seatOfDiv(S, d);
    if (S.goal?.divs?.includes(d.id)) continue; // 갇힌 사단은 연료가 없어 그 자리에서 버틴다. 요새 수비대도 나오지 않는다.
    // 쉬움은 굼뜨게, 어려움은 매시간 판단한다.
    if (d.alive && !seat.human && !locked(S, d) && (S.hour + d.id) % [3, 2, 1, 1][seatLevel(S, seat)] === 0) { division(S, M, d, seat); guns(S, M, d, seat); }
  }
}
/** 이번 시간에 앞일을 그려 볼 나라들. 훈련 지도에서는 아무도 하지 않는다. */
export const thinkers = (S: State): Side[] => (S.lesson === 'hold' || S.lesson === 'mine' ? [] : turnOrder(S).filter((side) => !S.out[side]));

const dist = (M: WorldMap, a: number, b: number) => Math.hypot(M.provs[a].x - M.provs[b].x, M.provs[a].y - M.provs[b].y);
/** 그 자리를 맡을 부대. 이미 맡고 있던 부대를 먼저 쳐서 배치를 바꿀 때마다 자리를 맞바꾸지 않게 한다. */
export function nearest(M: WorldMap, free: Set<Div>, t: number): Div {
  const far = (d: Div) => dist(M, d.loc, t) - (d.order?.kind === 'hold' && d.order.target === t ? 190 : 0);
  return [...free].sort((a, b) => far(a) - far(b))[0];
}
/** 이 군단이 부릴 수 있는 사단. 총사령부 작전에 뽑혀 간 사단은 뺀다. */
const mine = (S: State, side: Side, c: CorpsNo) => S.divs.filter((d) => d.alive && d.side === side && d.corps === c && !S.sides[side].op?.wings.some((w) => w.divs.includes(d.id)));

function supreme(S: State, M: WorldMap, me: Seat) {
  const side = me.side, sd = S.sides[side];
  const army = S.divs.filter((d) => d.alive && d.side === side);
  const power = (t: number) => S.divs.filter((d) => d.alive && S.team[d.side] === t).reduce((a, d) => a + d.men + d.tanks * 2 + d.guns, 0);
  // 적이 여럿이면 가장 센 편과 견준다.
  const ratio = power(S.team[side]) / Math.max(1, ...[...new Set(S.team)].filter((t) => t !== S.team[side]).map(power));
  const cap = capitalOf(M, side);
  const danger = cap.adj.some((n) => !ours(S, n, side) || M.provs[n].adj.some((k) => !ours(S, k, side) && enemiesAt(S, k, side).length));

  const info = ([0, 1] as CorpsNo[]).map((c) => {
    const ds = mine(S, side, c);
    const n = Math.max(1, ds.length);
    const cx = ds.reduce((a, d) => a + M.provs[d.loc].x, 0) / n, cy = ds.reduce((a, d) => a + M.provs[d.loc].y, 0) / n;
    return { c, ds, org: ds.reduce((a, d) => a + d.org, 0) / n, cx, cy };
  });
  const capDist = (i: typeof info[0]) => Math.hypot(i.cx - cap.x, i.cy - cap.y);
  const guard = danger ? (capDist(info[0]) < capDist(info[1]) ? 0 : 1) : -1;
  const best = info[0].org * info[0].ds.length >= info[1].org * info[1].ds.length ? 0 : 1;
  for (const i of info) {
    if (!i.ds.length) continue;
    const pact = pactWork(S, side, i.c);
    if (pact) { apply(S, M, me.id, { t: 'objective', corps: i.c, target: pact.prov, stance: pact.kind }); continue; }
    if (i.c === guard) { apply(S, M, me.id, { t: 'objective', corps: i.c, target: cap.id, stance: 'defend' }); continue; }
    const aim = M.provs.filter((p) => p.vp && !ours(S, p.id, side))
      .map((p) => ({ p, s: Math.hypot(p.x - i.cx, p.y - i.cy) - (p.capital ? 0 : 60) - (hostile(S, p.home, side) ? 0 : 120) })).sort((a, b) => a.s - b.s)[0]?.p;
    // 캠페인 임무: 우리 총사령부는 목표를 따르고, 적은 지키는 곳을 노린다.
    const g = S.goal, us = S.team[side] === S.team[0], left = g ? g.provs.filter((q) => g.t === 'take' || g.t === 'cut' ? !ours(S, q, side) : true) : [];
    if (g?.t === 'take' && us && left.length) { apply(S, M, me.id, { t: 'objective', corps: i.c, target: left[i.c % left.length], stance: 'attack' }); continue; }
    if (g?.t === 'hold' && !us && i.c === best && !ours(S, g.provs[0], side)) { apply(S, M, me.id, { t: 'objective', corps: i.c, target: g.provs[0], stance: 'attack' }); continue; }
    if (g?.t === 'hold' && us && i.c !== best) { apply(S, M, me.id, { t: 'objective', corps: i.c, target: g.provs[0], stance: 'defend' }); continue; }
    // 요새는 정면을 피해 둘레부터 친다.
    if (g?.t === 'cut' && us && left.length) {
      const ring = left.flatMap((q) => M.provs[q].adj).filter((q) => !ours(S, q, side) && !g.provs.includes(q)).sort((a, b) => Math.hypot(M.provs[a].x - i.cx, M.provs[a].y - i.cy) - Math.hypot(M.provs[b].x - i.cx, M.provs[b].y - i.cy));
      const to = ring.length ? ring[Math.min(ring.length - 1, i.c)] : left[0];
      apply(S, M, me.id, { t: 'objective', corps: i.c, target: to, stance: 'attack' }); continue;
    }
    if (g?.t === 'link' && us) { const ring = M.provs[g.provs[0]].adj.filter((q) => !ours(S, q, side)).sort((a, b) => Math.hypot(M.provs[a].x - i.cx, M.provs[a].y - i.cy) - Math.hypot(M.provs[b].x - i.cx, M.provs[b].y - i.cy))[0]; if (ring !== undefined) { apply(S, M, me.id, { t: 'objective', corps: i.c, target: ring, stance: 'attack' }); continue; } }
    if (!aim) continue;
    const go = i.org > 62 - me.aggr * 20 && (ratio > 0.85 || i.c === best);
    const own = M.provs.filter((p) => p.vp && S.owner[p.id] === side).sort((a, b) => Math.hypot(a.x - i.cx, a.y - i.cy) - Math.hypot(b.x - i.cx, b.y - i.cy))[0];
    apply(S, M, me.id, { t: 'objective', corps: i.c, target: go || !own ? aim.id : own.id, stance: go || !own ? 'attack' : 'defend' });
  }
  const men = army.reduce((a, d) => a + 100 - (d.men / capOf(S, d)[0]) * 100, 0) / Math.max(1, army.length);
  apply(S, M, me.id, { t: 'prod', prod: men > 25 ? [70, 15, 15] : men > 12 ? [50, 28, 22] : [30, 40, 30] });
  if (sd.prio !== null) sd.prio = null;
}

function airForce(S: State, M: WorldMap, side: Side) {
  if (S.sides[side].air < 1) return;
  const seen = visibleSet(S, M, side);
  const b = S.battles.filter((x) => !hostile(S, x.atkSide, side) || x.def.some((i) => S.divs[i].side === side)).map((x) => !hostile(S, x.atkSide, side)
    ? { prov: x.prov, s: 1 - Math.abs(x.ratio - 0.95) }
    : { prov: S.divs[x.atk[0]].loc, s: x.ratio > 0.9 ? 0.9 + M.provs[x.prov].vp * 0.05 : 0 })
    .filter((x) => x.s > 0.5 && seen.has(x.prov)).sort((a, c) => c.s - a.s)[0];
  if (b && rand(S) < [0.25, 0.6, 1, 1][seatLevel(S, S.seats[seatId(S, side, 'S', 0)])]) strike(S, M, side, b.prov);
}

function corps(S: State, M: WorldMap, me: Seat, c: CorpsNo) {
  const side = me.side, sd = S.sides[side];
  const ds = mine(S, side, c);
  if (!ds.length) return;
  const other = mine(S, side, (1 - c) as CorpsNo).length;
  const key = lateral(M, capitalOf(M, side));
  let F = frontProvs(S, M, side);
  // 내 국경이 조용하면 동맹의 전선을 돕는다.
  if (!F.length) F = M.provs.filter((p) => ours(S, p.id, side) && p.adj.some((q) => !ours(S, q, side)));
  F.sort((a, b) => key(a) - key(b));
  if (!F.length) return;
  const cut = Math.round((F.length * (c === 0 ? ds.length : other)) / (ds.length + other));
  let sector = c === 0 ? F.slice(0, cut) : F.slice(cut);
  if (!sector.length) sector = F;

  const threat = (p: number) => M.provs[p].adj.reduce((a, q) => a + foeDefense(S, M, q, side), 0) + M.provs[p].vp * 12 + 10;
  const free = new Set(ds);
  const obj = sd.obj[c], help = pactWork(S, side, c);
  if (obj?.stance === 'attack' && !ours(S, obj.target, side)) {
    let plan = sd.plan[c];
    const reach = (q: number) => !ours(S, q, side) && M.provs[q].adj.some((n) => ours(S, n, side));
    // 동맹과 약속한 곳이면 맡은 구역을 벗어나 곧장 친다.
    if (help && reach(obj.target)) plan = sd.plan[c] = { target: obj.target, until: help.until };
    else if (!plan || !reach(plan.target) || S.hour > plan.until) {
      const cand = new Set((help ? M.provs.filter((p) => ours(S, p.id, side)) : sector).flatMap((p) => p.adj.filter((q) => !ours(S, q, side))));
      const t = [...cand].map((q) => ({
        q, s: -dist(M, q, obj.target) / 75 - foeDefense(S, M, q, side) / 55
          + M.provs[q].adj.filter((n) => ours(S, n, side)).length * 0.5 + M.provs[q].vp * 0.15 + range(S, 0, 0.8 * (1.2 - me.skill)),
      })).sort((a, b) => b.s - a.s)[0];
      plan = t ? { target: t.q, until: S.hour + 54 } : null;
      sd.plan[c] = plan;
    }
    if (plan) {
      const t = plan.target;
      const n = Math.max(1, Math.round(ds.length * (0.45 + me.aggr * 0.3 + [-0.1, 0, 0.1, 0.2][seatLevel(S, me)])));
      ds.filter((d) => d.org > 40 || d.order?.target === t && d.org > 25)
        .sort((a, b) => dist(M, a.loc, t) - a.tanks * 2 - a.org - (dist(M, b.loc, t) - b.tanks * 2 - b.org))
        .slice(0, n).forEach((d) => { free.delete(d); apply(S, M, me.id, { t: 'order', div: d.id, kind: 'attack', target: t }); });
    }
  }
  const need = sector.map((p) => ({ id: p.id, w: threat(p.id) }));
  if (obj?.stance === 'defend' && ours(S, obj.target, side) && !need.some((x) => x.id === obj.target)) need.push({ id: obj.target, w: help ? 420 : 200 });
  while (free.size) {
    need.sort((a, b) => b.w - a.w);
    const t = need[0];
    const d = nearest(M, free, t.id);
    free.delete(d);
    apply(S, M, me.id, { t: 'order', div: d.id, kind: 'hold', target: t.id });
    t.w = t.w * 0.45 - 40;
  }
}

/** 포격할 이웃을 고른다. 아군이 치는 곳, 아군을 치러 온 적, 곧 칠 곳, 참호가 깊은 곳 차례다. */
function guns(S: State, M: WorldMap, d: Div, me: Seat) {
  if (d.gun?.man || d.guns < 10 || d.moveTo >= 0 || !d.supplied) return;
  const lv = seatLevel(S, me), want = d.order?.kind === 'attack' ? findPath(S, M, d.side, d.loc, d.order.target)[0] : -1;
  const t = M.provs[d.loc].adj.filter((q) => !cantShell(S, M, d, q)).map((q) => {
    const help = S.battles.some((b) => b.prov === q && !hostile(S, b.atkSide, d.side)), save = S.battles.some((b) => hostile(S, b.atkSide, d.side) && !hostile(S, S.divs[b.def[0]].side, d.side) && b.atk.some((i) => S.divs[i].loc === q));
    return { q, s: (help ? 4 : 0) + (save ? 3 : 0) + (q === want ? 2 : 0) + Math.max(...enemiesAt(S, q, d.side).map((e) => e.dig)) + (d.gun?.to === q ? 0.3 : 0) };
  }).sort((a, b) => b.s - a.s)[0];
  // 쉬움은 싸움이 벌어졌을 때만 쏜다. 보병사단의 포는 아껴 두었다가 필요할 때 쓴다.
  const need = lv === 0 ? 3 : d.kind === 'art' ? 0.15 : lv >= 2 ? 0.6 : 2;
  const to = t && t.s >= need ? t.q : -1;
  if (to !== (d.gun?.to ?? -1)) apply(S, M, me.id, { t: 'shell', div: d.id, prov: to < 0 ? d.gun!.to : to, on: to >= 0 });
}

const say = (S: State, d: Div, excuse: string) => { if (d.excuse !== excuse) { d.excuse = excuse; if (excuse) radio(S, d, excuse); } };

function division(S: State, M: WorldMap, d: Div, me: Seat) {
  const go = (to: number) => apply(S, M, me.id, { t: 'move', div: d.id, target: to });
  const stop = () => { if (d.moveTo >= 0) apply(S, M, me.id, { t: 'halt', div: d.id }); };
  const pressed = d.pressedUntil > S.hour, lv = seatLevel(S, me), skill = skillOf(S, me);
  const b = battleOf(S, d.id);

  // 공격 중: 성격에 따라 버티거나 물러선다.
  if (b && b.atk.includes(d.id)) {
    if (!pressed && d.org < 42 - me.aggr * 24 && b.ratio < 1.25) {
      stop();
      say(S, d, `피해가 큽니다. ${M.provs[b.prov].name} 공격을 멈추고 재정비하겠습니다.`);
    }
    return;
  }
  /** 적이 있는 이웃 지역을 칠 만한지. 능력이 낮을수록 적을 잘못 본다. */
  const odds = (t: number) => {
    const p = M.provs[t];
    const friends = S.divs.filter((f) => f.alive && !hostile(S, f.side, d.side) && f.id !== d.id && p.adj.includes(f.loc)
      && (f.moveTo === t || (f.order?.kind === 'attack' && f.order.target === t && f.org > 45)));
    const a = atkPower(d, p, skill) + friends.slice(0, 2).reduce((x, f) => x + atkPower(f, p, 0.5) * 0.9, 0);
    return (a / Math.max(1, foeDefense(S, M, t, d.side))) * range(S, 0.8 + skill * 0.15, 1.25 - skill * 0.2);
  };
  // 포위됐으면 보급이 닿는 땅까지 길을 뚫고, 못 뚫으면 그 자리에서 버틴다. 고립된 땅 안에서 자리만 옮기지 않는다.
  const late = d.order && d.order.since > S.hour - d.outH && S.seats[seatId(S, d.side, 'C', d.corps)].human; // 갇힌 뒤에 사람이 내린 명령은 따른다.
  if (!d.supplied && d.outH > 5 && S.hour >= d.cutUntil && !b && !late) {
    const net = supplyNet(S, M, S.team[d.side]);
    const ways = M.provs.filter((p) => net.has(p.id)).sort((x, y) => dist(M, x.id, d.loc) - dist(M, y.id, d.loc)).slice(0, 3)
      .map((p) => findPath(S, M, d.side, d.loc, p.id)).filter((w) => w.length && friendsAt(S, w[w.length - 1], d.side).length < 3);
    const way = ways.sort((x, y) => x.length - y.length)[0];
    if (way && d.org > 45 && (!enemiesAt(S, way[0], d.side).length || odds(way[0]) > 0.75)) {
      if (d.moveTo !== way[0]) { say(S, d, `포위를 뚫고 ${josa(M.provs[way[way.length - 1]].name, '으로')} 나가겠습니다.`); go(way[way.length - 1]); }
    } else { stop(); say(S, d, '포위됐습니다. 구원이 올 때까지 이 자리를 지키겠습니다.'); }
    return;
  }
  const o = d.order;

  // 막 버리고 나온 땅으로는 기운을 차린 뒤에 돌아간다. 바로 가면 또 밀려난다.
  if (o && !b && !pressed && d.fled !== undefined && S.hour - d.fled < 48 && d.org < 48 && d.loc !== o.target) {
    const back = d.fledFrom!;
    if ((d.moveTo >= 0 ? d.moveTo : findPath(S, M, d.side, d.loc, o.target)[0]) === back) { stop(); say(S, d, `정비가 끝나면 ${josa(M.provs[back].name, '으로')} 돌아가겠습니다.`); return; }
  }

  // 독단적인 사단장은 기회가 보이면 명령 없이도 친다.
  if (!b && d.moveTo < 0 && o?.kind !== 'attack' && me.aggr > 0.6 && me.loyal < 0.6 && d.org > 70 && rand(S) < 0.12) {
    const t = M.provs[d.loc].adj.filter((n) => !ours(S, n, d.side)).map((n) => ({ n, r: odds(n) })).sort((x, y) => y.r - x.r)[0];
    if (t && t.r > 1.15) {
      radio(S, d, pick(S, [`${M.provs[t.n].name}의 적이 약합니다. 명령을 기다릴 시간이 없습니다!`, `기회입니다. ${josa(M.provs[t.n].name, '으로')} 돌격합니다!`]));
      go(t.n); return;
    }
  }
  if (!o) return;
  if (d.moveTo >= 0 && enemiesAt(S, d.moveTo, d.side).length === 0 && (d.moveTo === o.target || d.path.includes(o.target))) return;

  if (o.kind === 'hold') {
    if (d.loc === o.target) { if (!b && d.moveTo >= 0 && ours(S, d.moveTo, d.side)) stop(); say(S, d, ''); return; }
    if (b) return;
    const path = findPath(S, M, d.side, d.loc, o.target);
    if (!path.length || (enemiesAt(S, path[0], d.side).length && odds(path[0]) < 1)) return;
    if (friendsAt(S, o.target, d.side).length >= 3) return;
    // 밀려난 지 얼마 안 된 부대는 쉬고 나서 돌아간다. 바로 가면 또 밀려난다.
    if (!pressed && d.org < 48 && M.provs[path[0]].adj.some((n) => enemiesAt(S, n, d.side).length)) { stop(); say(S, d, `정비가 끝나면 ${josa(M.provs[o.target].name, '으로')} 돌아가겠습니다.`); return; }
    go(o.target);
    return;
  }

  if (ours(S, o.target, d.side) && !enemiesAt(S, o.target, d.side).length) { if (d.loc !== o.target && S.hour - o.since < 30 && !friendsAt(S, o.target, d.side).length) go(o.target); return; }
  if (b && d.org < 45) { say(S, d, '적의 공격을 받고 있어 움직일 수 없습니다.'); return; }
  const path = findPath(S, M, d.side, d.loc, o.target);
  if (!path.length) return;
  const nx = path[0];
  if (enemiesAt(S, nx, d.side).length || !ours(S, nx, d.side)) {
    const needOrg = (72 - me.aggr * 34) * (pressed ? 0.6 : 1);
    if (d.org < needOrg) { say(S, d, `부대가 지쳤습니다. 정비가 끝나면 ${josa(M.provs[nx].name, '으로')} 가겠습니다.`); stop(); return; }
    const need = (0.95 - me.aggr * 0.45 + [0.1, 0, 0, 0][lv]) * (1.15 - me.loyal * 0.25) * (pressed ? 0.6 : 1);
    if (enemiesAt(S, nx, d.side).length && odds(nx) < need) {
      say(S, d, me.loyal < 0.5 ? `${M.provs[nx].name} 공격은 자살행위입니다. 못 갑니다.` : `${M.provs[nx].name}의 적이 강합니다. 지원이 오면 공격하겠습니다.`);
      stop(); return;
    }
  }
  if (!isFighting(S, d) || d.moveTo < 0) { d.excuse = ''; go(o.target); }
}
