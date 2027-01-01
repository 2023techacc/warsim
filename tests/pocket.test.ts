import { expect, test } from 'vitest';
import { newState, step } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';

test('고립된 사단이 같은 두 지역을 끝없이 오가지 않는다', () => {
  let cut = 0, all = 0; const N = 16;
  for (let i = 0; i < N; i++) {
    const M = makeMap(i * 37 + 5), S = newState(M, i * 37 + 5), at = S.divs.map((d) => [d.loc]);
    while (S.winner === null) {
      step(S, M);
      for (const d of S.divs) {
        const h = at[d.id]; if (!d.alive) { h.length = 0; continue; }
        if (h.at(-1) === d.loc) continue;
        h.push(d.loc); const n = h.length;
        if (n > 3 && h[n - 1] === h[n - 3] && h[n - 2] === h[n - 4]) { all++; if (!d.supplied) cut++; }
      }
    }
  }
  expect(cut / N).toBeLessThan(1.5); // 고치기 전에는 한 판에 36번이었다.
  expect(all / N).toBeLessThan(18); // 고치기 전에는 62번
}, 60000);
test('이어질 길이 없이 갇힌 사단은 제자리를 지키고, 길이 비어 있으면 뚫고 나온다', () => {
  const M = makeMap(5), S = newState(M, 5), d = S.divs[3];
  const inner = M.provs.find((p) => p.home === 1 && p.adj.every((q) => M.provs[q].home === 1) && !p.vp)!;
  for (const x of S.divs) if (x !== d) { x.org = 0; x.order = null; if (x.side === 0) x.loc = S.divs[0].loc; }
  const mate = inner.adj.find((q) => !M.provs[q].vp)!;
  S.owner[inner.id] = 0; S.owner[mate] = 0; Object.assign(d, { loc: inner.id, supplied: false, outH: 8, org: 90, moveTo: -1, path: [] });
  for (const x of S.divs) if (x.side === 1) x.loc = M.provs.find((p) => p.capital && p.home === 1)!.id;
  step(S, M);
  for (let h = 0; h < 6; h++) step(S, M);
  expect(d.moveTo >= 0 || S.owner[d.loc] === 0).toBe(true);
  if (d.moveTo >= 0) expect(d.path.length ? S.owner[d.path.at(-1)!] : S.owner[d.moveTo]).toBe(0);
});
