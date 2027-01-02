import { expect, test } from 'vitest';
import { KINDS, type TacKind } from '../src/tac/types';
import { fight, setup } from './helper';

/** 전투 종류 하나를 지형마다 봇끼리 싸우게 해서, 꼭 끝나고 한쪽으로 쏠리지 않는지 본다. */
export function kindSuite(kind: TacKind) {
  test(`${KINDS[kind].name}: 모든 지형에서 끝나고 양쪽 다 이길 수 있다`, () => {
    let atk = 0, n = 0;
    for (const terrain of ['plain', 'forest', 'hill', 'city'] as const) for (let i = 0; i < 4; i++) {
      const at = (i % 2) as 0 | 1, b = fight(setup(kind, terrain, at, i * 991 + 7)), D = (1 - at) as 0 | 1;
      n++;
      if (b.over!.winner === at) atk++;
      expect(b.t).toBeGreaterThan(8);
      expect(b.t).toBeLessThan(700);
      // 남은 병력이 0인 편이 이기는 일은 없다.
      expect(b.left(b.over!.winner) > 0 || kind === 'ambush').toBe(true);
      if (kind === 'siege' && b.zone > 1) expect(b.breached).toBe(true);
      if (kind === 'ambush') expect(b.trucks[0] >= 3 ? at : D).toBe(b.over!.winner);
    }
    expect(atk / n).toBeGreaterThan(0.12);
    expect(atk / n).toBeLessThan(0.94);
  }, 180000);
}
