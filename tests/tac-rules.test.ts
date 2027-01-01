import { expect, test } from 'vitest';
import { makeField } from '../src/tac/field';
import { Battle } from '../src/tac/sim';
import { IDLE } from '../src/tac/types';
import { fight, setup } from './helper';

/** 아무도 끼어들지 않는 빈 전장에 사람 하나 */
function duel() {
  const b = new Battle(setup('assault', 'plain', 0, 5));
  const hu = b.join('me', '나', 0, 0), p = b.body(hu)!, e = b.units.find((u) => u.side === 1)!;
  for (const u of b.units) if (u !== p) { u.alive = false; u.respawn = 999; }
  Object.assign(p, { x: 200, y: 60 }); Object.assign(e, { alive: true, x: 400, y: 60, think: 999, repath: 999 });
  b.f.blobs = []; b.f.walls = []; b.tanks = [];
  const shoot = (s: number) => { for (let t = 0; t < s; t += 1 / 60) { b.humans[hu].inp = { ...IDLE, ax: 400, ay: 60, fire: true }; b.update(1 / 60); } };
  return { b, hu, p, e, shoot };
}
test('사기와 지휘가 좋은 쪽이 대체로 이긴다', () => {
  let good = 0;
  for (let i = 0; i < 10; i++) if (fight(setup('assault', 'plain', (i % 2) as 0 | 1, i * 313, [1, 0.2])).over!.winner === 0) good++;
  expect(good).toBeGreaterThanOrEqual(7);
}, 60000);
test('사람이 쏘면 탄이 줄고, 벽은 총알을 막고, 마지막 사람이 떠나면 패배다', () => {
  const { b, p, e, shoot } = duel();
  b.f.walls = [{ id: 0, x: 300, y: 0, w: 12, h: 200, tall: true, kind: 'wall', hp: 0 }];
  shoot(1.2);
  expect(p.mag).toBeLessThan(8);
  expect(e.hp).toBe(100);
  b.f.walls = [];
  shoot(3);
  expect(e.alive).toBe(false);
  expect(b.humans[0].kills).toBe(1);
  b.leave('me');
  expect(b.over).toMatchObject({ winner: 1, quit: true });
});
test('남은 병력은 예비대와 싸우는 병사의 합이고, 0이 되면 바로 끝난다', () => {
  const { b, e, shoot } = duel();
  b.tickets[1] = 0;
  expect(b.left(1)).toBe(1);
  shoot(3.5);
  expect(e.alive).toBe(false);
  expect(b.left(1)).toBe(0);
  expect(b.over).toMatchObject({ winner: 0, quit: false });
});
test('예비대가 없을 때 쓰러지면 살아 있는 전우로 옮겨 간다', () => {
  const { b, hu, p } = duel();
  b.tickets[0] = 0;
  const pal = b.units.find((u) => u.side === 0 && u !== p)!;
  Object.assign(pal, { alive: true, x: 120, y: 400, think: 999, repath: 999 });
  p.alive = false; p.respawn = 0.1;
  for (let i = 0; i < 30; i++) b.update(1 / 60);
  expect(b.body(hu)).toBe(pal);
  expect(p.hu).toBe(-1);
});
test('여러 사람이 양편에 나뉘어 들어오고, 한 명이 나가도 전투는 이어진다', () => {
  const b = new Battle(setup('control', 'city', 0, 9));
  const ids = ['a', 'b', 'c', 'd'].map((n, i) => b.join(n, n, (i % 2) as 0 | 1, 5));
  expect(new Set(ids.map((i) => b.body(i)!.id)).size).toBe(4);
  expect(b.join('a', 'a', 0, 5)).toBe(ids[0]);
  b.leave('b');
  expect(b.over).toBe(null);
  expect(b.units.filter((u) => u.hu >= 0).length).toBe(3);
});
test('성벽은 총알에 멀쩡하고 폭발에는 무너진다', () => {
  const b = new Battle(setup('siege', 'plain', 0, 3)), gate = b.f.walls.find((w) => w.kind === 'gate')!;
  const n = b.f.walls.length;
  for (let i = 0; i < 40 && !b.breached; i++) { b.nades.push({ x: gate.x - 20, y: gate.y + 40, sx: gate.x - 20, sy: gate.y + 40, tx: gate.x - 20, ty: gate.y + 40, t: 9, dur: 1, side: 0, by: -2 }); b.update(1 / 60); }
  expect(b.breached).toBe(true);
  expect(b.f.walls.length).toBeLessThan(n);
});
test('거점에는 항상 숨을 자리가 있다', () => {
  for (const k of ['assault', 'siege', 'landing', 'control', 'raid'] as const) for (const t of ['plain', 'forest', 'hill', 'city'] as const) for (let i = 0; i < 6; i++) for (const z of makeField(setup(k, t, (i % 2) as 0 | 1, i * 51)).zones) expect(z.spots.length).toBeGreaterThanOrEqual(8);
}, 30000);
