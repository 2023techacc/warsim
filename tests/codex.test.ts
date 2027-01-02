import { expect, test } from 'vitest';
import { quickSetup } from '../src/sim/bridge';
import { makeField } from '../src/tac/field';
import { COVER, guard, shelter, stops } from '../src/tac/hide';
import { Battle } from '../src/tac/sim';
import { CLASSES, KINDS, type TacKind } from '../src/tac/types';
import { GROUPS, inField } from '../src/ui/codexData';

const all = Object.values(GROUPS).flat().flatMap((g) => g.list), ids = all.map((e) => e.id);
test('도감 번호는 겹치지 않고, 병과와 전투 종류가 빠짐없이 있다', () => {
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of [...CLASSES, ...Object.keys(KINDS).map((k) => `k-${k}`)]) expect(ids).toContain(c);
  for (const e of all) expect(`${e.text}${e.facts ?? ''}`).not.toMatch(/undefined|NaN/);
});
test('어느 전장이든 나오는 것은 모두 도감에 있다', () => {
  for (const k of Object.keys(KINDS) as TacKind[]) for (const t of ['plain', 'forest', 'hill', 'city'] as const) {
    const b = new Battle(quickSetup(k, t, 0, 3)), here = inField(b.f, b.tanks);
    for (const id of here) expect(ids).toContain(id);
    expect(here.has('trench')).toBe(b.f.trenches.length > 0); expect(here.has('sea')).toBe(k === 'landing'); expect(here.has('truck')).toBe(k === 'ambush');
  }
});
test('지금 서 있는 곳의 이름과 수치가 실제 규칙과 같다', () => {
  const f = makeField(quickSetup('assault', 'plain', 0, 3)), t = f.trenches[0], x = t.x + t.w / 2, y = t.y + 20;
  expect(shelter(f, x, y, false)).toEqual({ name: '참호 안', note: '총알 50% 피함' }); expect(shelter(f, x, y, true).note).toBe('총알 70% 피함');
  expect(1 - COVER.trench[1]).toBeCloseTo(0.3); expect(guard({ ...f, walls: [] }, x, y, x + 300, y)).toBeCloseTo(COVER.trench[1]);
  const bare = { ...f, trenches: [], craters: [], floors: [], walls: [] };
  expect(guard(bare, x, y, x + 300, y)).toBeCloseTo(COVER.open[1]); expect(shelter(bare, x, y, false)).toEqual({ name: '엄폐 없음', note: '' });
  const c = { x, y, r: 30 }; expect(shelter({ ...bare, craters: [c] }, x, y, true)).toEqual({ name: '포탄 구덩이 안', note: '총알 50% 피함' }); expect(guard({ ...bare, craters: [c] }, x, y, x + 300, y)).toBeCloseTo(COVER.crater[1]);
  const w = { id: 0, x: x + 14, y: y - 30, w: 14, h: 60, tall: false, kind: 'hedge' as const, hp: 0 };
  expect(shelter({ ...bare, walls: [w] }, x, y, false)).toEqual({ name: '산울타리 옆', note: `건너편 총알 ${stops('hedge') * 100}% 막음` });
  expect(shelter({ ...bare, walls: [{ ...w, tall: true, kind: 'wall' }] }, x, y, false).name).toBe('엄폐 없음'); // 높은 벽은 낮은 엄폐물이 아니다
});
