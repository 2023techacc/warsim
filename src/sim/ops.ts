import { apply, atkPower, capitalOf, enemiesAt, findPath, foeDefense, frontProvs, hostile, lateral, log, ours, seatId, skillOf, seatOfDiv, supplyNet, visibleSet } from './engine';
import { rand, range } from './rng';
import { josa } from './text';
import type { Div, OpKind, Side, State, WarPlan, Wing, WorldMap } from './types';

/**
 * 어려움 난이도의 총사령부. 정예 사단을 뽑아 작전 하나를 세우고, 모은 뒤 한꺼번에 친다.
 * 그동안 나머지 군단은 평소처럼 전선을 민다. 명령은 다른 봇과 똑같이 apply()로 내리고, 적은 보이는 것만 안다.
 */
export const OPS_NAME: Record<OpKind, string> = { break: '집중 돌파', pincer: '포위', feint: '양동', landing: '상륙', capital: '수도 직공', counter: '유인 반격' };
const dist = (M: WorldMap, a: number, b: number) => Math.hypot(M.provs[a].x - M.provs[b].x, M.provs[a].y - M.provs[b].y);
const armyOf = (S: State, side: Side) => S.divs.filter((d) => d.alive && d.side === side);
const mean = (ds: Div[], f: (d: Div) => number) => ds.reduce((a, d) => a + f(d), 0) / Math.max(1, ds.length);

export function runOps(S: State, M: WorldMap, side: Side) {
  const sd = S.sides[side], army = armyOf(S, side);
  if (!army.length) return;
  if (sd.op && finished(S, M, side, sd.op)) { sd.lastOp = sd.op.k; sd.op = null; }
  if (!sd.op) {
    sd.op = choose(S, M, side, army);
    if (sd.op) { (sd.ops ??= []).push(sd.op.k); rumor(S, M, side, sd.op); }
  }
  command(S, M, side, army, sd.op ?? null);
}

// ───────── 작전 고르기 ─────────
function choose(S: State, M: WorldMap, side: Side, army: Div[]): WarPlan | null {
  const seen = visibleSet(S, M, side), sd = S.sides[side];
  const def = (q: number) => (seen.has(q) ? foeDefense(S, M, q, side) : 45); // 안 보이는 곳은 사단 하나쯤 있다고 본다.
  const own = (q: number) => ours(S, q, side), near = (q: number) => M.provs[q].adj.filter(own);
  const entry = M.provs.filter((p) => !own(p.id) && near(p.id).length).map((p) => p.id);
  if (!entry.length) return null;
  const fit = army.filter((d) => d.org > 45);
  // 수도가 위험하면 지킬 만큼 남긴다.
  const spare = Math.max(2, Math.round(army.length * 0.4));
  /** q를 칠 부대를 가까운 순서로 고른다. 기갑은 먼 데서도 부른다. */
  const pickDivs = (q: number, n: number, used: Set<number>) => fit.filter((d) => !used.has(d.id))
    .sort((a, b) => dist(M, a.loc, q) - a.org * 1.2 - a.tanks * 2.5 - (dist(M, b.loc, q) - b.org * 1.2 - b.tanks * 2.5)).slice(0, n).map((d) => { used.add(d.id); return d.id; });
  const force = (ids: number[], q: number) => ids.slice(0, 3).reduce((a, i) => a + atkPower({ ...S.divs[i], org: 90 }, M.provs[q], skillOf(S, seatOfDiv(S, S.divs[i]))), 0) * 1.18;
  const wing = (path: number[], n: number, used: Set<number>): Wing => ({ divs: pickDivs(path[0], n, used), path });
  const goals = M.provs.filter((p) => p.vp && !own(p.id));
  /** q에서 시작해 가장 가까운 도시까지 이어지는 진격로 */
  const drive = (q: number) => {
    const g = goals.slice().sort((a, b) => dist(M, a.id, q) - a.vp * 12 - dist(M, b.id, q) + b.vp * 12)[0];
    return !g || g.id === q ? [q] : [q, ...findPath(S, M, side, q, g.id).filter((x) => !own(x))].slice(0, 4);
  };
  const cand: { s: number; plan: WarPlan }[] = [];
  const put = (k: OpKind, s: number, aim: number, wings: Wing[], wait: number, last: number, fake = -1, bag: number[] = []) => {
    if (k !== 'counter' && wings.some((w) => !w.divs.length || !w.path.length)) return;
    // 같은 작전을 거듭 쓰면 읽힌다.
    cand.push({ s: s * range(S, 0.8, 1.25) - (sd.ops ?? []).slice(-4).filter((x) => x === k).length * 0.25, plan: { k, aim, fake, bag, wings, go: S.hour + Math.round(wait * 0.6), until: S.hour + Math.round(wait * 0.6) + last, on: false } });
  };
  /** 한 점을 여러 방향에서 칠수록 좋다. */
  const worth = (q: number) => {
    const used = new Set<number>(), ids = pickDivs(q, 3, used), path = drive(q);
    return Math.min(2.2, force(ids, q) / (def(q) + 30)) + M.provs[q].vp * 0.12 + near(q).length * 0.12 - path.length * 0.22 - mean(ids.map((i) => S.divs[i]), (d) => dist(M, d.loc, q)) / 420;
  };
  const ranked = entry.map((q) => ({ q, s: worth(q) })).sort((a, b) => b.s - a.s);

  { // 집중 돌파: 약한 곳 하나에 몰아넣고 도시까지 내달린다.
    const { q, s } = ranked[0], used = new Set<number>();
    put('break', s, q, [wing(drive(q), Math.min(3, spare), used)], 18, 78);
  }
  { // 양동: 멀리 떨어진 곳을 먼저 건드려 예비대를 끌어낸다.
    const key = lateral(M, capitalOf(M, side)), { q, s } = ranked[0];
    const fake = entry.filter((x) => Math.abs(key(M.provs[x]) - key(M.provs[q])) > 170 && enemiesAt(S, x, side).length).sort((a, b) => M.provs[b].vp * 20 - def(b) - M.provs[a].vp * 20 + def(a))[0];
    if (fake !== undefined && army.length >= 5) {
      const used = new Set<number>(), main = wing(drive(q), Math.min(2, spare), used);
      put('feint', s + 0.25, q, [main, { ...wing([fake], army.length > 7 ? 2 : 1, used), bait: true }], 26, 72, fake);
    }
  }
  { // 포위: 보급로가 지나는 길목 몇 곳을 이어서 끊으면 몇 개 사단이 갇히는지 센다.
    const best = pockets(S, M, side, entry, def, seen)[0];
    if (best) {
      const used = new Set<number>(), p = best.path, n = Math.min(5, spare), two = p.length > 1 && entry.includes(p[p.length - 1]);
      const wings = two ? [wing(p.slice(0, Math.ceil(p.length / 2)), Math.ceil(n / 2), used), wing(p.slice(Math.ceil(p.length / 2)).reverse(), Math.floor(n / 2), used)] : [wing(p, n, used)];
      put('pincer', 0.3 + best.s, best.bag[0], wings, 20, 90, -1, best.bag);
    }
  }
  { // 상륙: 해협 건너 비어 있는 해안
    const q = entry.filter((x) => near(x).some((n) => M.provs[x].sea.includes(n))).map((x) => ({ x, s: 1.5 - def(x) / 60 + M.provs[x].vp * 0.12 })).sort((a, b) => b.s - a.s)[0];
    if (q) put('landing', q.s, q.x, [wing(drive(q.x), Math.min(4, spare), new Set())], 20, 78);
  }
  { // 수도 직공: 길이 짧고 비어 있으면 곧장 수도로
    for (const c of goals.filter((p) => p.capital)) {
      const way = entry.map((q) => [q, ...(q === c.id ? [] : findPath(S, M, side, q, c.id))].filter((x) => !own(x))).filter((w) => w.length && w.length <= 3 && w[w.length - 1] === c.id).sort((a, b) => a.length * 60 + def(a[0]) - b.length * 60 - def(b[0]))[0];
      if (way) put('capital', 2.5 - way.reduce((a, q) => a + def(q), 0) / 130 - way.length * 0.15, c.id, [wing(way, Math.min(6, spare), new Set())], 14, 84);
    }
  }
  { // 유인 반격: 지쳤으면 물러서 쉬다가, 덤비느라 지친 적을 친다.
    const org = mean(army, (d) => d.org);
    if (org < 50) put('counter', 2.6 - org / 50 + (fit.length < army.length * 0.6 ? 0.8 : 0), entry[0], [], 0, 30);
  }
  cand.sort((a, b) => b.s - a.s);
  return (cand.find((c) => c.plan.k !== sd.lastOp && c.s > 0) ?? cand[0])?.plan ?? null;
}

/** 이 길목들을 차지하면 보급이 끊기는 적 사단을 찾는다. */
function pockets(S: State, M: WorldMap, side: Side, entry: number[], def: (q: number) => number, seen: Set<number>) {
  const foes = S.divs.filter((d) => d.alive && d.supplied && hostile(S, d.side, side) && seen.has(d.loc));
  const teams = [...new Set(foes.map((d) => S.team[d.side]))], out: { path: number[]; bag: number[]; s: number }[] = [], did = new Set<string>();
  const test = (path: number[]) => {
    const id = path.slice().sort((a, b) => a - b).join();
    if (did.has(id)) return;
    did.add(id);
    const owner = S.owner.slice();
    for (const q of path) owner[q] = side;
    const net = new Map(teams.map((t) => [t, supplyNet(S, M, t, owner)]));
    const cut = foes.filter((d) => { const n = net.get(S.team[d.side])!; return !path.includes(d.loc) && !n.has(d.loc) && !M.provs[d.loc].adj.some((k) => n.has(k)); });
    if (!cut.length) return;
    const cost = path.reduce((a, q) => a + def(q), 0);
    out.push({ path, bag: [...new Set(cut.map((d) => d.loc))], s: Math.min(3, cut.length) * 0.85 - cost / 110 - path.length * 0.22 });
  };
  const walk = (path: number[]) => {
    test(path);
    if (path.length >= 3) return;
    for (const n of M.provs[path[path.length - 1]].adj) if (!ours(S, n, side) && !path.includes(n) && def(n) < 95) walk([...path, n]);
  };
  for (const q of entry) if (def(q) < 130) walk([q]);
  return out.sort((a, b) => b.s - a.s);
}

// ───────── 작전 이끌기 ─────────
const target = (S: State, side: Side, w: Wing) => w.path.find((q) => !ours(S, q, side)) ?? -1;
const alive = (S: State, w: Wing) => w.divs.map((i) => S.divs[i]).filter((d) => d.alive);

function finished(S: State, M: WorldMap, side: Side, op: WarPlan): boolean {
  if (S.hour >= op.until) return true;
  if (op.k === 'counter') return mean(armyOf(S, side), (d) => d.org) > 84;
  const main = op.wings.filter((w) => !w.bait), ds = main.flatMap((w) => alive(S, w));
  if (!ds.length || (op.on && mean(ds, (d) => d.org) < 30)) return true;
  return main.every((w) => target(S, side, w) < 0) && !op.bag.some((q) => !ours(S, q, side));
}

function command(S: State, M: WorldMap, side: Side, army: Div[], op: WarPlan | null) {
  const boss = seatId(S, side, 'S', 0);
  const order = (d: Div, kind: 'attack' | 'hold', t: number) => { free.delete(d); apply(S, M, boss, { t: 'order', div: d.id, kind, target: t }); };
  const free = new Set(army), own = (q: number) => ours(S, q, side);
  if (op && op.k !== 'counter') {
    if (!op.on) {
      // 다 모였거나 시간이 되면 시작한다.
      const ready = op.wings.filter((w) => !w.bait).every((w) => { const t = target(S, side, w); return t < 0 || alive(S, w).every((d) => M.provs[t].adj.includes(d.loc) && d.org > 72); });
      if (S.hour >= op.go || (ready && !op.wings.some((w) => w.bait))) { op.on = true; if (op.k === 'feint') reveal(S, M, side, op); for (const w of op.wings) if (!w.bait) for (const d of alive(S, w)) apply(S, M, boss, { t: 'press', div: d.id }); }
    }
    for (const w of op.wings) {
      const ds = alive(S, w);
      if (w.bait) { // 미끼는 먼저 치고, 지치면 그만둔다.
        if (S.hour >= op.go - 14 && !own(w.path[0])) for (const d of ds) if (d.org > 48) order(d, 'attack', w.path[0]);
        continue;
      }
      let t = target(S, side, w);
      if (t < 0) { // 길목을 다 막았으면 갇힌 적을 친다.
        t = op.bag.filter((q) => !own(q) && M.provs[q].adj.some(own)).sort((a, b) => foeDefense(S, M, a, side) - foeDefense(S, M, b, side))[0] ?? -1;
        if (t < 0) continue;
      }
      if (op.on && S.sides[side].air >= 1 && foeDefense(S, M, t, side) > 40 && S.battles.some((b) => b.prov === t && !hostile(S, b.atkSide, side) && b.ratio < 1.3)) apply(S, M, boss, { t: 'air', prov: t }); // 막히면 폭격으로 뚫는다.
      if (op.on) { for (const d of ds) if (d.org > 28) order(d, 'attack', t); continue; }
      // 집결: 목표와 맞닿은 우리 땅에 나눠 선다.
      const spots = M.provs[t].adj.filter((n) => own(n) && !M.provs[t].sea.includes(n)), base = spots.length && op.k !== 'landing' ? spots : M.provs[t].adj.filter(own);
      const room = new Map(base.map((q) => [q, 0]));
      for (const d of ds.slice().sort((a, b) => Math.min(...base.map((q) => dist(M, a.loc, q))) - Math.min(...base.map((q) => dist(M, b.loc, q))))) {
        const q = base.slice().sort((a, b) => dist(M, d.loc, a) + room.get(a)! * 70 - dist(M, d.loc, b) - room.get(b)! * 70)[0];
        if (q === undefined) break;
        room.set(q, room.get(q)! + 1); order(d, 'hold', q);
      }
    }
  }
  if (op?.k !== 'counter') return; // 나머지는 군단장들이 부린다.
  // 유인 반격: 전선을 지키며 쉬다가, 비었거나 지친 이웃만 골라 친다.
  for (const d of [...free]) {
    if (d.org < 60 || S.battles.some((b) => b.def.includes(d.id))) continue;
    const t = M.provs[d.loc].adj.filter((q) => !own(q) && !M.provs[q].sea.includes(d.loc))
      .map((q) => ({ q, r: atkPower(d, M.provs[q], skillOf(S, seatOfDiv(S, d))) / Math.max(25, foeDefense(S, M, q, side)) + M.provs[q].vp * 0.1 })).sort((a, b) => b.r - a.r)[0];
    if (t && t.r > 1.45) order(d, 'attack', t.q);
  }
  screen(S, M, side, free, (d, q) => order(d, 'hold', q));
}

/** 남은 부대는 위협이 큰 전선부터 막는다. */
function screen(S: State, M: WorldMap, side: Side, free: Set<Div>, hold: (d: Div, q: number) => void) {
  let F = frontProvs(S, M, side);
  if (!F.length) F = M.provs.filter((p) => ours(S, p.id, side) && p.adj.some((q) => !ours(S, q, side)));
  const cap = capitalOf(M, side);
  const need = F.map((p) => ({ id: p.id, w: p.adj.reduce((a, q) => a + foeDefense(S, M, q, side), 0) + p.vp * 14 + 10 + (p.id === cap.id ? 60 : 0) }));
  if (!need.length) return;
  while (free.size) {
    need.sort((a, b) => b.w - a.w);
    const t = need[0], d = [...free].sort((a, b) => dist(M, a.loc, t.id) - dist(M, b.loc, t.id))[0];
    free.delete(d); hold(d, t.id);
    t.w = t.w * 0.45 - 40;
  }
}

// ───────── 상대에게 새는 정보 ─────────
const victims = (S: State, side: Side) => S.names.map((_, i) => i).filter((i) => hostile(S, i, side) && !S.out[i] && S.players.some((p) => p.side === i));
/** 정찰대가 낌새를 챈다. 양동이면 미끼 쪽이 보고된다. */
function rumor(S: State, M: WorldMap, side: Side, op: WarPlan) {
  if (rand(S) > 0.75) return;
  const nm = (q: number) => M.provs[q].name, prov = op.k === 'feint' ? op.fake : op.aim, who = S.names[side].short;
  const gather = `${who}군이 ${nm(prov)} 맞은편에 모이고 있습니다.`;
  const text = { break: gather, feint: gather, pincer: `${who}군이 ${nm(prov)} 양옆으로 움직입니다. 포위를 조심하십시오.`, landing: `${nm(prov)} 건너편 해안에 배가 모이고 있습니다.`, capital: `${who}군이 수도 ${nm(prov)} 쪽으로 방향을 틀었습니다.`, counter: `${who}군이 공격을 멈추고 부대를 쉬게 하고 있습니다. 함부로 덤비면 반격당합니다.` }[op.k];
  for (const i of victims(S, side)) log(S, { kind: 'front', side: i, from: '정찰대', prov, text });
}
function reveal(S: State, M: WorldMap, side: Side, op: WarPlan) {
  for (const i of victims(S, side)) log(S, { kind: 'front', side: i, from: '정찰대', prov: op.aim, text: `${M.provs[op.fake].name} 공격은 눈속임이었습니다. 진짜 공격은 ${josa(M.provs[op.aim].name, '으로')} 옵니다!` });
}
