import { expect, test } from 'vitest';
import { botLevel } from '../src/sim/platoon';
import { newPlayer, newState, skillOf, step, takeSeat, upgrade, vpOf } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { fight, setup } from './helper';

test('난이도는 사람이 없는 편에만 적용된다', () => {
  const S = newState(makeMap(3, 'quad'), 3, 'alliance', 2);
  S.players.push(newPlayer('a', 'a', 0));
  const ally = S.team.findIndex((t, i) => i && t === S.team[0]), foe = S.team.findIndex((t) => t !== S.team[0]);
  expect([botLevel(S, 0), botLevel(S, ally), botLevel(S, foe)]).toEqual([1, 1, 2]);
  const seat = S.seats.find((x) => x.side === foe && x.skill < 0.6)!;
  expect(skillOf(S, seat)).toBeGreaterThan(seat.skill);
  S.players.push(newPlayer('b', 'b', foe));
  expect(botLevel(S, foe)).toBe(1);
});
test('난이도가 없는 예전 저장은 보통으로 열린다', () => {
  const S = JSON.parse(JSON.stringify(newState(makeMap(3), 3))); delete S.level;
  expect(upgrade(S)!.level).toBe(1);
  S.level = 2; expect(upgrade(S)!.level).toBe(2);
});
test('전쟁: 어려운 상대일수록 우리 편 점수가 낮다', () => {
  const score = (lv: 0 | 2) => {
    let v = 0;
    for (let i = 0; i < 8; i++) {
      const side = i % 2, M = makeMap(i * 53 + 9), S = newState(M, i * 53 + 9, 'classic', lv), p = newPlayer('x', 'x', side);
      S.players.push(p); takeSeat(S, p, 'soldier', 0);
      while (S.winner === null) step(S, M);
      v += vpOf(S, M, side) - vpOf(S, M, 1 - side);
    }
    return v / 8;
  };
  expect(score(0)).toBeGreaterThan(score(2) + 8);
}, 60000);
test('전투: 쉬움은 이기고 어려움은 밀린다', () => {
  const wins = (lv: 0 | 2) => [0, 1, 2, 3, 4, 5].filter((i) => { const t = setup('assault', 'plain', (i % 2) as 0 | 1, i * 91 + 3); t.sides[1].bot = lv; return fight(t).over!.winner === 0; }).length;
  expect(wins(0)).toBeGreaterThanOrEqual(5);
  expect(wins(2)).toBeLessThanOrEqual(2);
}, 60000);
