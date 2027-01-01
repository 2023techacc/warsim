import type { Terrain } from '../src/sim/types';
import { Battle } from '../src/tac/sim';
import type { TacKind, TacSetup, TSide } from '../src/tac/types';
import { quickSetup } from '../src/sim/bridge';

export function setup(kind: TacKind, terrain: Terrain, attacker: TSide, seed: number, skill: [number, number] = [0.7, 0.7]): TacSetup {
  const s = quickSetup(kind, terrain, attacker, seed);
  s.sides[0].skill = skill[0]; s.sides[1].skill = skill[1];
  return s;
}
/** 봇끼리 끝까지 싸우게 하고, 도중에 상태가 깨지지 않는지 본다. */
export function fight(t: TacSetup) {
  const b = new Battle(t);
  while (!b.over && b.t < 1500) {
    b.update(1 / 30);
    for (const u of b.units) if (!(u.x >= 0 && u.x <= b.f.w && u.y >= 0 && u.y <= b.f.h)) throw new Error(`전장 밖: ${u.x}, ${u.y}`);
  }
  return b;
}
