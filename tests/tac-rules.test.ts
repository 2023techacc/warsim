import { expect, test } from 'vitest';
import { makeField } from '../src/tac/field';
import { Battle } from '../src/tac/sim';
import { IDLE, fight, setup } from './helper';

test('사기와 지휘가 좋은 쪽이 대체로 이긴다', () => {
  let good = 0;
  for (let i = 0; i < 10; i++) if (fight(setup('plain', (i % 2) as 0 | 1, i * 313, false, [1, 0.2])).over!.won) good++;
  expect(good).toBeGreaterThanOrEqual(7);
}, 60000);
test('사람이 쏘면 탄이 줄고, 벽은 총알을 막고, 이탈은 패배다', () => {
  const b = new Battle(setup('plain', 0, 5));
  for (const u of b.units) if (u.id) { u.alive = false; u.respawn = 999; }
  const p = b.player, e = b.units.find((u) => u.side === 1)!;
  Object.assign(p, { x: 200, y: 60 }); Object.assign(e, { alive: true, x: 400, y: 60, think: 999, repath: 999 });
  b.f.blobs = []; b.f.walls = [{ x: 300, y: 0, w: 12, h: 200, tall: true, kind: 'wall' }]; b.tanks = [];
  const shoot = (s: number) => { for (let t = 0; t < s; t += 1 / 60) b.update(1 / 60, { ...IDLE, ax: 400, ay: 60, fire: true }); };
  shoot(1.2);
  expect(p.mag).toBeLessThan(8);
  expect(e.hp).toBe(100);
  b.f.walls = [];
  shoot(3);
  expect(e.alive).toBe(false);
  expect(b.kills).toBe(1);
  b.quit();
  expect(b.over).toMatchObject({ won: false, quit: true });
});
test('거점에는 항상 숨을 자리가 있다', () => {
  for (const t of ['plain', 'forest', 'hill', 'city'] as const) for (let i = 0; i < 12; i++) for (const z of makeField(setup(t, (i % 2) as 0 | 1, i * 51)).zones) expect(z.spots.length).toBeGreaterThan(10);
});
