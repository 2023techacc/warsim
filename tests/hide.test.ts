import { expect, test } from 'vitest';
import { Battle } from '../src/tac/sim';
import { guard, hidePoints } from '../src/tac/hide';
import type { BotLevel } from '../src/sim/types';
import type { Field } from '../src/tac/types';
import { setup } from './helper';

/** 아무것도 없는 들판 */
const flat = (): Field => ({ w: 1600, h: 900, walls: [], blobs: [], trenches: [], floors: [], farms: [], craters: [], road: [{ x: 0, y: 450 }, { x: 1600, y: 450 }], water: null, gate: null, cover: [],
  zones: [{ x: 1100, y: 450, r: 90, name: '진지', owner: 1, by: 0, prog: 0, spots: [{ x: 1100, y: 450 }] }] });
const wall = (x: number, y: number) => ({ id: 0, x, y, w: 14, h: 60, tall: false, kind: 'sandbag' as const, hp: 100 });
/** 봇 하나와 가만히 선 적 하나만 남긴다. */
function duel(f: Field, lv: BotLevel, x: number, y: number, attacker: 0 | 1 = 1, seed = 3) {
  const s = setup('assault', 'plain', attacker, seed); s.sides[0].bot = s.sides[1].bot = lv; s.sides[0].tanks = s.sides[1].tanks = 0;
  const b = new Battle(s, f), u = b.units.find((o) => o.side === 0 && o.cls === 'rifle')!, e = b.units.find((o) => o.side === 1 && o.cls === 'rifle')!;
  for (const o of b.units) if (o !== u && o !== e) { o.alive = false; o.respawn = 1e9; }
  Object.assign(u, { x, y, flank: false, special: 0 }); Object.assign(e, { x: x + 300, y, still: true, hp: 1e6, special: 0 });
  return { b, u, e };
}
const run = (b: Battle, sec: number) => { for (let i = 0; i < sec * 30; i++) b.update(1 / 30); };

test('담은 적과 나 사이에 있을 때만 막아 주고, 참호는 어느 쪽이든 막아 준다', () => {
  const f = flat(); f.walls.push(wall(500, 420)); f.trenches.push({ x: 800, y: 400, w: 30, h: 100 });
  expect(guard(f, 483, 450, 900, 450)).toBeGreaterThan(0.6);
  expect(guard(f, 531, 450, 900, 450)).toBeCloseTo(0.22);
  expect(guard(f, 815, 450, 100, 450)).toBeCloseTo(0.7); expect(guard(f, 815, 450, 1500, 450)).toBeCloseTo(0.7);
  expect(hidePoints(f).length).toBeGreaterThan(4);
});
test('맨몸으로 적을 만나면 보통과 어려움 봇은 가까운 담 뒤로 간다', () => {
  for (const lv of [1, 2] as const) {
    const f = flat(); f.walls.push(wall(540, 380)); const { b, u, e } = duel(f, lv, 500, 450);
    run(b, 2.5); expect(guard(f, u.x, u.y, e.x, e.y)).toBeGreaterThan(0.45); expect(u.crouch).toBe(true);
  }
});
test('공격하는 봇은 일부만 숨고 나머지는 계속 밀고 나간다', () => {
  let hid = 0;
  for (let i = 0; i < 40; i++) {
    const f = flat(); f.walls.push(wall(540, 380)); const { b, u, e } = duel(f, 1, 500, 450, 0, i);
    run(b, 1.2); if (guard(f, u.x, u.y, e.x, e.y) > 0.45) hid++;
  }
  expect(hid).toBeGreaterThan(6); expect(hid).toBeLessThan(30);
});
test('포격 예고가 뜨면 맨땅에서는 벗어나고 참호에서는 버틴다. 쉬움은 그대로 있다', () => {
  const out = (lv: BotLevel, trench: boolean) => {
    let n = 0;
    for (let i = 0; i < 20; i++) {
      const f = flat(); if (trench) f.trenches.push({ x: 440, y: 380, w: 120, h: 140 });
      const { b, u } = duel(f, lv, 500, 450), x = 490 + i; u.hp = 1e6;
      run(b, 0.5); b.shells[1] = 1; b.callShells(1, x, 450); run(b, 2.3);
      if (Math.hypot(u.x - x, u.y - 450) > 95) n++;
    }
    return n;
  };
  const easy = out(0, false), mid = out(1, false), hard = out(2, false);
  expect(hard).toBeGreaterThan(mid); expect(mid).toBeGreaterThan(easy + 3);
  expect(out(2, true)).toBeLessThan(5);
});
