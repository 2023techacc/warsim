import { expect, test } from 'vitest';
import { applyResult, raidSetup } from '../src/sim/bridge';
import { clock, newPlayer, newState, step, takeSeat } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { WARN, incoming } from '../src/sim/raids';
import type { Raid } from '../src/sim/types';

/** 사람이 병사로 앉은 전쟁을 돌려, 그 사단을 노리는 첫 작전이 잡힌 순간에 멈춘다. */
function untilRaid(op?: Raid['op']) {
  for (let s = 1; s < 60; s++) {
    const M = makeMap(s), S = newState(M, s, 'classic', 2), p = newPlayer('me', '나', 0);
    S.players.push(p); takeSeat(S, p, 'soldier', 1);
    while (S.winner === null && S.hour < 1500) { step(S, M); const x = incoming(S, p); if (x && (!op || x.op === op)) return { M, S, p, x }; }
  }
  throw new Error('적이 작전을 걸지 않음');
}

test('봇이 밤에는 습격, 낮에는 매복을 걸고 사람에게는 미리 알린다', () => {
  for (const op of ['raid', 'ambush'] as const) {
    const { S, x, p } = untilRaid(op), h = clock(S.hour).hour;
    expect(x.to).toBe(p.div); expect(S.divs[x.by].side).not.toBe(p.side);
    expect(x.at - S.hour).toBeGreaterThanOrEqual(WARN - 1);
    expect(op === 'raid' ? h >= 18 : h >= 5 && h <= 17).toBe(true);
  }
});
test('나서지 않아도 때가 되면 결과가 나고 예고는 사라진다', () => {
  const { S, M, p, x } = untilRaid();
  for (let i = 0; i <= WARN; i++) step(S, M);
  expect(S.raids!.includes(x)).toBe(false); expect(incoming(S, p)).toBeUndefined();
});
test('막으러 나가 이기면 보급이 지켜지고, 자원 작전의 쉬는 시간은 그대로다', () => {
  const { S, M, p, x } = untilRaid('ambush'), t = raidSetup(S, M, x), me = t.sides[0].nation === p.side ? 0 : 1;
  expect(t.attacker).toBe(1 - me); expect(t.op).toBe('ambush');
  const cut = S.divs[p.div].cutUntil, org = S.divs[x.by].org, rest = p.raidAt;
  applyResult(S, M, t, { winner: me, quit: false, losses: [5, 5], humans: [{ pid: 'me', side: me, kills: 3, deaths: 1, captures: 0, quit: false, won: true }] });
  expect(S.divs[p.div].cutUntil).toBe(cut); expect(S.divs[x.by].org).toBeLessThan(org);
  expect(p.raidAt).toBe(rest); expect(p.merit).toBeGreaterThan(0);
});
test('사람이 없는 사단끼리도 작전을 주고받는다', () => {
  const M = makeMap(3), S = newState(M, 3, 'classic', 1); let seen = 0;
  while (S.winner === null && S.hour < 900) { const n = S.divs.map((d) => d.raidRest); step(S, M); S.divs.forEach((d, i) => { if (d.raidRest !== n[i]) seen++; }); }
  expect(seen).toBeGreaterThan(2); expect(S.raids ?? []).toEqual([]);
});
