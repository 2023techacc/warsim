import { expect, test } from 'vitest';
import { newState, retreat, step } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { MODES } from '../src/sim/modes';

test('밀려난 사단이 두 지역 사이를 오가지 않는다', () => {
  for (const mode of ['classic', 'alliance', 'invasion'] as const) {
    const m = MODES.find((x) => x.id === mode)!; let back = 0, again = 0;
    for (let i = 0; i < 12; i++) {
      const M = makeMap(i * 53 + 1, m.shapes[i % m.shapes.length]), S = newState(M, i * 53 + 1, mode, 1), left = S.divs.map(() => [] as { h: number; p: number }[]);
      while (S.winner === null) {
        const was = S.divs.map((d) => ({ loc: d.loc, fled: d.fled })); step(S, M);
        for (const d of S.divs) {
          if (!d.alive || d.fled === was[d.id].fled) continue;
          const from = was[d.id].loc, l = left[d.id].filter((x) => S.hour - x.h < 24);
          if (l.some((x) => x.p === d.loc)) back++;
          if (l.some((x) => x.p === from)) again++;
          left[d.id].push({ h: S.hour, p: from });
        }
      }
    }
    expect(back).toBe(0); // 고치기 전 동맹전은 한 판에 서른 번이 넘었다.
    expect(again).toBeLessThan(6); // 쉬지 않고 돌아가 또 밀리는 일도 드물다.
  }
}, 60000);

test('적이 치러 오는 땅은 피하고, 방금 버린 땅밖에 없으면 항복한다', () => {
  const M = makeMap(3), S = newState(M, 3), d = S.divs[0], foe = S.divs.find((x) => x.side === 1)!;
  const home = M.provs.find((p) => p.home === 0 && p.adj.filter((q) => M.provs[q].home === 0).length >= 3 && p.adj.some((q) => M.provs[q].home === 1))!;
  for (const x of S.divs) if (x !== d && x !== foe) x.alive = false;
  foe.loc = home.adj.find((q) => M.provs[q].home === 1)!;
  const by = { prov: home.id, atk: [foe.id] };
  d.loc = home.id; S.hour = 50; retreat(S, M, d, by); const first = d.loc;
  // 처음 고른 땅으로 적이 가고 있으면 다른 땅을 고른다.
  Object.assign(d, { loc: home.id, fled: undefined, fledFrom: undefined }); foe.moveTo = first; retreat(S, M, d, by);
  expect(d.alive).toBe(true); expect(d.loc).not.toBe(first); expect(d.fledFrom).toBe(home.id);
  // 이제 사방이 적 땅이고 방금 버린 곳만 남았다.
  for (const q of M.provs[d.loc].adj) if (q !== home.id) S.owner[q] = 1;
  S.hour += 3; retreat(S, M, d, { prov: d.loc, atk: [foe.id] });
  expect(d.alive).toBe(false);
});
