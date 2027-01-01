import type { Side, Terrain } from '../src/sim/types';
import { Battle } from '../src/tac/sim';
import type { Input, TacSetup } from '../src/tac/types';
export const IDLE: Input = { mx: 0, my: 0, ax: 0, ay: 0, fire: false, sprint: false, crouch: false, reload: false, special: false, strike: false };
export function setup(terrain: Terrain, attacker: Side, seed: number, raid = false, skill: [number, number] = [0.7, 0.7]): TacSetup {
  const side = (i: number) => ({ label: '', tickets: raid ? (i === attacker ? 12 : 9) : 48, skill: skill[i], tanks: raid ? 0 : 1, strikes: raid ? 0 : 1, ammo: 1 });
  return { raid, seed, terrain, place: '', prov: 0, playerSide: 0, attacker, sides: [side(0), side(1)], trench: 0.5, rank: 0, night: raid };
}
/** 봇끼리 끝까지 싸우게 하고, 도중에 상태가 깨지지 않는지 본다. */
export function fight(t: TacSetup) {
  const b = new Battle(t, true);
  while (!b.over && b.t < 1500) {
    b.update(1 / 30, IDLE);
    for (const u of b.units) if (!(u.x >= 0 && u.x <= b.f.w && u.y >= 0 && u.y <= b.f.h)) throw new Error(`전장 밖: ${u.x}, ${u.y}`);
  }
  return b;
}
