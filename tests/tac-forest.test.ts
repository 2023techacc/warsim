import { expect, test } from 'vitest';
import { fight, setup } from './helper';

test('forest: 전투와 습격이 모두 승패로 끝난다', () => {
  for (let i = 0; i < 4; i++) {
    const b = fight(setup('forest', (i % 2) as 0 | 1, i * 991 + 7));
    expect(b.over).not.toBe(null);
    expect(b.t).toBeGreaterThan(25);
    expect(b.t).toBeLessThan(700);
    expect(b.losses[0] + b.losses[1]).toBeGreaterThan(8);
    expect(fight(setup('forest', (i % 2) as 0 | 1, i * 77 + 3, true)).over).not.toBe(null);
  }
}, 60000);
