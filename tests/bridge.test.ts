import { expect, test } from 'vitest';
import { applyResult, battleSetup, joinable, kindOf, opSetup, raidSetup, raidTargets } from '../src/sim/bridge';
import { addMerit, newPlayer, newState, retreat, step, takeSeat } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { josa } from '../src/sim/text';
import type { ModeId, ShapeId } from '../src/sim/types';
import type { TacResult, TacSetup, TSide } from '../src/tac/types';

function untilBattle(seed: number, side = 0) {
  const M = makeMap(seed), S = newState(M, seed), p = newPlayer('me', '나', side);
  S.players.push(p);
  takeSeat(S, p, 'soldier', 1);
  while (!joinable(S, p)) step(S, M);
  return { M, S, p, b: joinable(S, p)! };
}
const result = (t: TacSetup, side: TSide, won: boolean, kills = 9): TacResult => {
  const winner = (won ? side : 1 - side) as TSide;
  return { winner, quit: false, losses: side ? [40, 20] : [20, 40], humans: [{ pid: 'me', side, kills, deaths: 1, captures: 2, quit: false, won }] };
};
test('병사가 이기면 적 조직력이 꺾이고 공훈과 계급이 오른다', () => {
  const { M, S, p, b } = untilBattle(77), t = battleSetup(S, M, b);
  const foe = S.divs[(b.atkSide === 0 ? b.def : b.atk)[0]], ours = S.divs[1], org = foe.org, mine = ours.org;
  const rep = applyResult(S, M, t, result(t, 0, true));
  expect(org - foe.org).toBeGreaterThan(10);
  expect(org - foe.org).toBeGreaterThan(mine - ours.org);
  expect(p.merit).toBe(9 * 2 + 16 + 25);
  expect(p.rank).toBe(2);
  expect(rep.get('me')!.title).toBe('승리');
  expect(joinable(S, p)).toBe(null); // 같은 전투에 연달아 들어갈 수 없다
});
test('지친 수비대는 전투에서 지면 바로 물러난다', () => {
  for (let s = 1; s < 40; s++) {
    const { M, S, b } = untilBattle(s * 13);
    if (b.atkSide !== 0) continue;
    const t = battleSetup(S, M, b);
    for (const i of b.def) S.divs[i].org = 20;
    applyResult(S, M, t, result(t, 0, true));
    for (const i of b.def) expect(!S.divs[i].alive || S.divs[i].loc !== b.prov).toBe(true);
    return;
  }
  throw new Error('공격 전투를 찾지 못함');
});
test('매복에 성공하면 적 보급이 끊기고, 매복을 직접 막아 내면 우리 사단이 회복한다', () => {
  for (let s = 1; s < 60; s++) {
    const M = makeMap(s), S = newState(M, s), p = newPlayer('me', '나', 0);
    S.players.push(p); takeSeat(S, p, 'soldier', 1);
    for (let i = 0; i < 30 && !raidTargets(S, M, p).length; i++) step(S, M);
    const to = raidTargets(S, M, p)[0];
    if (to === undefined) continue;
    const a = opSetup(S, M, p, to, 'ambush'), e = raidSetup(S, M, { op: 'ambush', by: a.def[0], to: p.div, at: S.hour });
    expect([a.attacker, e.attacker]).toEqual([0, 1]);
    applyResult(S, M, a, result(a, 0, true));
    for (const i of a.def) expect(S.divs[i].cutUntil).toBe(S.hour + 12);
    const d = S.divs[p.div]; d.org = 50; d.men = 60;
    applyResult(S, M, e, { ...result(e, 0, true), humans: [] });
    expect([d.org, d.men]).toEqual([50, 60]); // 부대가 알아서 막았을 때는 지키기만 한다.
    applyResult(S, M, e, result(e, 0, true));
    expect([d.org, d.men]).toEqual([68, 68]);
    return;
  }
  throw new Error('작전할 곳을 찾지 못함');
});
test('모드와 지도에 따라 여러 전투 종류가 나온다', () => {
  const seen = new Set<string>();
  const go = (mode: ModeId, shape: ShapeId, seed: number) => {
    const M = makeMap(seed, shape), S = newState(M, seed, mode);
    while (S.winner === null && S.hour < 480) { step(S, M); for (const b of S.battles) seen.add(kindOf(S, M, b)); }
  };
  go('classic', 'continent', 3); go('classic', 'channel', 4); go('tri', 'tri', 5); go('civil', 'lake', 6);
  expect([...seen].sort()).toEqual(['assault', 'control', 'landing', 'siege']);
}, 30000);
test('공훈을 채우면 사단장 승진을 제안받고 자리를 넘겨받는다', () => {
  const { S, p } = untilBattle(5);
  addMerit(S, p, 230);
  expect(p.offer).toBe('D');
  takeSeat(S, p, 'D', 1);
  expect(S.seats[p.seat]).toMatchObject({ human: true, name: '나', level: 'D', idx: 1 });
});
test('조사', () => {
  expect([josa('크라스', '을'), josa('오르벤', '을'), josa('엘름', '으로'), josa('시벨', '으로')]).toEqual(['크라스를', '오르벤을', '엘름으로', '시벨로']);
});
test('매복으로 보급이 잠깐 끊긴 사단은 거듭 밀려도 포위된 것으로 치지 않는다', () => {
  for (const ambushed of [true, false]) {
    const M = makeMap(5), S = newState(M, 5), d = S.divs[0], foe = S.divs.find((x) => x.side === 1)!;
    d.loc = M.provs.find((p) => p.home === 0 && p.adj.every((q) => M.provs[q].home === 0))!.id;
    for (const x of S.divs) if (x !== d) x.loc = M.provs.find((p) => p.capital && p.home === x.side)!.id;
    S.hour = 50; Object.assign(d, { supplied: false, outH: 5, fled: 45, cutUntil: ambushed ? 60 : 0 });
    retreat(S, M, d, { prov: d.loc, atk: [foe.id] }); expect(d.alive).toBe(ambushed);
  }
});
