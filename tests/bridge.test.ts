import { expect, test } from 'vitest';
import { applyResult, joinable, makeSetup } from '../src/sim/bridge';
import { addMerit, newState, step, takeSeat } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { josa } from '../src/sim/text';

function untilBattle(seed: number) {
  const M = makeMap(seed), S = newState(M, seed);
  S.player = { name: '나', side: 0, seat: -1, div: 0, merit: 0, trust: 60, rank: 0, kills: 0, deaths: 0, battles: 0, wins: 0, raidAt: 0, battleAt: 0, offer: null, judgedAt: 0 };
  takeSeat(S, 'soldier', 1);
  while (!joinable(S)) step(S, M);
  return { M, S, b: joinable(S)! };
}
test('병사가 이기면 적 조직력이 꺾이고 공훈과 계급이 오른다', () => {
  const { M, S, b } = untilBattle(77);
  const t = makeSetup(S, M, b.prov, false);
  const foe = (b.atkSide === 0 ? b.def : b.atk).map((i) => S.divs[i]), ours = S.divs[1];
  const org = foe[0].org, mine = ours.org;
  applyResult(S, M, t, { won: true, quit: false, kills: 9, deaths: 1, captures: 2, losses: [20, 40] });
  expect(foe[0].org).toBeLessThan(org - 10);
  expect(org - foe[0].org).toBeGreaterThan(mine - ours.org);
  expect(S.player!.merit).toBe(9 * 2 + 16 + 25);
  expect(S.player!.rank).toBe(2);
  expect(joinable(S)).toBe(null); // 같은 전투에 연달아 들어갈 수 없다
});
test('지친 수비대는 전투에서 지면 바로 물러난다', () => {
  for (let s = 1; s < 40; s++) {
    const { M, S, b } = untilBattle(s * 13);
    if (b.atkSide !== 0) continue;
    const t = makeSetup(S, M, b.prov, false);
    for (const i of b.def) S.divs[i].org = 20;
    applyResult(S, M, t, { won: true, quit: false, kills: 1, deaths: 0, captures: 1, losses: [5, 30] });
    for (const i of b.def) expect(!S.divs[i].alive || S.divs[i].loc !== b.prov).toBe(true);
    return;
  }
  throw new Error('공격 전투를 찾지 못함');
});
test('공훈을 채우면 사단장 승진을 제안받고 자리를 넘겨받는다', () => {
  const { S } = untilBattle(5);
  addMerit(S, 230);
  expect(S.player!.offer).toBe('D');
  takeSeat(S, 'D', 1);
  expect(S.seats[S.player!.seat]).toMatchObject({ human: true, name: '나', level: 'D', idx: 1 });
});
test('조사', () => {
  expect([josa('크라스', '을'), josa('오르벤', '을'), josa('엘름', '으로'), josa('시벨', '으로')]).toEqual(['크라스를', '오르벤을', '엘름으로', '시벨로']);
});
