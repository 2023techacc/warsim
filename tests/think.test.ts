import { expect, it } from 'vitest';
import { newState, step } from '../src/sim/engine';
import { planAhead, willThink } from '../src/sim/foresee';
import { makeMap } from '../src/sim/map';

it.each(['classic', 'alliance'] as const)('%s: 미리 나눠 생각해도 한 번에 돌린 것과 결과가 같다', (mode) => {
  const shape = mode === 'classic' ? 'continent' : 'quad', M = makeMap(9, shape), A = newState(M, 9, mode, 3), B = structuredClone(A);
  let thought = 0, moved = 0;
  for (let h = 0; h < 60; h++) {
    step(A, M);
    if (willThink(B)) {
      const before = JSON.stringify(B), g = planAhead(B, M);
      let r = g.next(); while (!r.done) r = g.next();
      expect(JSON.stringify(B)).toBe(before);
      thought++; moved += [...r.value.values()].filter(Boolean).length;
      step(B, M, r.value);
    } else step(B, M);
  }
  expect(B).toEqual(A); expect(thought).toBeGreaterThan(20); expect(moved).toBeGreaterThan(3);
}, 30000);
it('최강이 없으면 미리 생각할 일이 없다', () => {
  const M = makeMap(9, 'continent'), S = newState(M, 9, 'classic', 2);
  for (let h = 0; h < 20; h++) { step(S, M); expect(willThink(S)).toBe(false); }
});
