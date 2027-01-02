import { expect, test } from 'vitest';
import { makeField, makeGrid, route } from '../src/tac/field';
import { PLACES, type PlaceId } from '../src/tac/places';
import type { TacKind } from '../src/tac/types';
import { setup } from './helper';

const TERR = ['plain', 'forest', 'hill', 'city'] as const, KIND: TacKind[] = ['assault', 'control', 'siege', 'landing', 'raid'];
const fields = KIND.flatMap((k) => TERR.flatMap((t) => Array.from({ length: 12 }, (_, i) => ({ k, t, f: makeField(setup(k, t, (i % 2) as 0 | 1, i * 137 + 5)) }))));
test('거점 이름과 실제로 지은 장소가 같고, 만든 장소는 모두 어딘가에 나온다', () => {
  const seen = new Set<PlaceId>();
  for (const { k, f } of fields) for (const z of f.zones) {
    seen.add(z.place!); expect(k === 'siege' ? [PLACES[z.place!].name, '성안 광장', '바깥 진지'] : [PLACES[z.place!].name]).toContain(z.name);
    const near = (look: string) => f.walls.some((w) => w.look === look && Math.hypot(w.x + w.w / 2 - z.x, w.y + w.h / 2 - z.y) < 180);
    const sign: Partial<Record<PlaceId, string>> = { station: 'engine', market: 'stall', factory: 'chimney', church: 'spire', depot: 'container', plaza: 'fountain', windmill: 'mill', farm: 'silo', mine: 'mine', light: 'light', battery: 'gun', radio: 'dish' };
    if (sign[z.place!]) expect(near(sign[z.place!]!), `${z.name}에 ${sign[z.place!]}`).toBe(true);
    if (z.place === 'station') expect(f.props!.some((p) => p.k === 'rail' && p.w === f.w)).toBe(true);
    if (z.place === 'bridge') expect(f.shallow!.length).toBeGreaterThan(0);
  }
  expect([...seen].sort()).toEqual(Object.keys(PLACES).sort());
});
test('깃발 자리는 비어 있고, 두 진영과 모든 방에서 걸어갈 수 있다', () => {
  for (const { k, t, f } of fields) {
    const g = makeGrid(f, 6);
    for (const z of f.zones) {
      const at = `${k} ${t} ${z.name}`;
      expect(f.walls.some((w) => z.x > w.x - 12 && z.x < w.x + w.w + 12 && z.y > w.y - 12 && z.y < w.y + w.h + 12), at).toBe(false);
      expect(z.spots.length, at).toBeGreaterThan(8);
      if (k !== 'siege') for (const x of [60, f.w - 60]) expect(route(g, x, f.h / 2, z.x, z.y).length, at).toBeGreaterThan(0);
      for (const r of f.floors) if (r.tone !== undefined && Math.hypot(r.x + r.w / 2 - z.x, r.y + r.h / 2 - z.y) < 180) expect(route(g, z.x, z.y, r.x + r.w / 2, r.y + r.h * 0.66).length, `${at} 방`).toBeGreaterThan(0);
    }
  }
}, 60000);
test('같은 씨앗이면 누구에게나 같은 전장이 나온다', () => { for (const k of KIND) expect(makeField(setup(k, 'city', 0, 77))).toEqual(makeField(setup(k, 'city', 0, 77))); });
