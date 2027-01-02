import { describe, expect, test } from 'vitest';
import { capitalOf, findPath, hostile, newState, step, supplyNet } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { CUSTOM, modeWith } from '../src/sim/modes';
import { baseRules, divCount } from '../src/sim/rules';
import { blankWorld, citiesOf, fitWorld, splitCities, teamsOf } from '../src/sim/world';
import type { ShapeId, World } from '../src/sim/types';
import { editWorld } from '../src/ui/worldEdit';
import { change, settle } from '../src/ui/rulesEdit';
import type { Cfg } from '../src/ui/session';

const cfg = (x: Partial<Cfg> = {}): Cfg => { const c: Cfg = { kind: 'war', mode: 'custom', shape: 'continent', seed: 4, tac: 'assault', size: 1, terrain: 'plain', attacker: 0, level: 1, ally: 1, custom: true, share: false, rules: null, qrules: null, world: null, ...x }; settle(c, { mode: c.mode }); return c; };
const map = (c: Cfg) => makeMap(c.seed, c.shape, c.world);
const go = (c: Cfg, v: string) => { const w = editWorld(c, map(c), v); if (typeof w !== 'string') { Object.assign(c, { world: w }); settle(c, { world: w }); return ''; } return w; };
const sound = (w: World) => { const n = w.cap.length; w.cap.forEach((c, i) => expect(w.own[c]).toBe(i)); expect(new Set(w.own).size).toBe(n); expect(w.team).toHaveLength(n); expect(new Set(teamsOf(w)).size).toBeGreaterThan(1); };

describe('나라 구성', () => {
  for (const shape of CUSTOM.shapes) test(`${shape}: 둘부터 여섯 나라까지 나눠도 끝까지 진행된다`, () => {
    for (let n = 2; n <= 6; n++) for (const mad of [false, true]) {
      const seed = n * 131 + Number(mad), cs = citiesOf(makeMap(seed, shape).provs), M = makeMap(seed, shape, { ...blankWorld(n), ...splitCities(cs, n, mad ? { rng: seed } : undefined), ...(n > 2 && mad ? { ally: 2, team: Array.from({ length: n }, (_, i) => i % 2) } : {}) });
      sound(M.world!); expect(M.world!.cap).toHaveLength(n);
      expect(M.provs.filter((p) => p.capital)).toHaveLength(n);
      const S = newState(M, seed, 'custom');
      for (const p of M.provs) { expect(p.name).toBeTruthy(); if (p.id) expect(findPath(S, M, 0, 0, p.id).length).toBeGreaterThan(0); }
      for (let i = 0; i < n; i++) { expect(S.owner[capitalOf(M, i).id]).toBe(i); expect(S.divs.filter((d) => d.side === i).length).toBe(modeWith('custom', M.world).nations[i].divs); }
      for (const d of S.divs) expect(supplyNet(S, M, S.team[d.side]).has(d.loc)).toBe(true);
      while (S.winner === null) { step(S, M); for (const b of S.battles) for (const a of b.atk) for (const d of b.def) if (!hostile(S, S.divs[a].side, S.divs[d].side)) throw new Error('동맹끼리 교전'); }
    }
  }, 30000);
  test('도시를 누르면 주인이 바뀌고, 한 번 더 누르면 수도가 된다', () => {
    const c = cfg(), cs = citiesOf(map(c).provs), i = c.world!.own.findIndex((o, k) => o === 1 && k !== c.world!.cap[1]);
    go(c, `put=${i}.0`); expect(c.world!.own[i]).toBe(0); expect(map(c).provs[cs[i].id].home).toBe(0); expect(c.world!.cap[0]).not.toBe(i);
    go(c, `put=${i}.0`); expect(c.world!.cap[0]).toBe(i); expect(capitalOf(map(c), 0).id).toBe(cs[i].id);
    // 수도를 빼앗기면 남은 도시로 옮기고, 마지막 도시는 못 빼앗는다.
    for (let k = 0; k < 30; k++) { const q = c.world!.own.findIndex((o) => o === 1); const last = c.world!.own.filter((o) => o === 1).length === 1; expect(!!go(c, `put=${q}.0`)).toBe(last); sound(c.world!); }
    expect(newState(map(c), 4, 'custom').divs.filter((d) => d.side === 1).length).toBeGreaterThanOrEqual(3);
  });
  test('나라를 늘리고 줄이고 동맹을 맺는다', () => {
    const c = cfg();
    expect(go(c, 'ally=1')).toContain('셋 이상');
    for (let n = 3; n <= 6; n++) { go(c, 'n:1'); expect(c.world!.cap).toHaveLength(n); sound(c.world!); }
    expect(go(c, 'n:1')).toContain('6개');
    go(c, 'ally=1'); expect(teamsOf(c.world!)).toEqual([0, 1, 0, 1, 0, 1]);
    go(c, 'add'); go(c, 'join=2.5'); go(c, 'join=2.4'); go(c, 'join=0.2'); expect(teamsOf(c.world!)).toEqual([0, 1, 2, 1, 4, 4]);
    go(c, 'del=1'); expect(teamsOf(c.world!)).toEqual([0, 1, 2, 3, 4, 4]); expect(c.world!.ally).toBe(2);
    for (let n = 5; n >= 2; n--) { go(c, 'n:-1'); expect(c.world!.cap).toHaveLength(n); sound(c.world!); }
    const d = cfg(); go(d, 'n:1'); go(d, 'ally=1'); expect(go(d, 'join=0.1')).toContain('모두 한편'); sound(d.world!);
    go(d, 'random'); sound(d.world!); go(d, 'even'); sound(d.world!);
  });
  test('나라 수가 바뀌면 세부 설정도 따라가고 고친 값은 남는다', () => {
    const c = cfg(); c.rules = baseRules('custom', c.world); c.rules.nations[0].army[0].n = 9; c.rules.nations[0].prod = 200;
    go(c, 'n:1'); expect(c.rules.nations).toHaveLength(3); expect(c.rules.nations[0]).toMatchObject({ prod: 200 }); expect(divCount('custom', c.rules, 0, c.world)).toBe(c.rules.nations[0].army.reduce((a, u) => a + u.n, 0)); expect(c.rules.nations[0].army[0].n).toBe(9);
    Object.assign(c, { shape: 'wild' as ShapeId }); settle(c, { shape: 'wild' }); expect(c.world!.cap).toHaveLength(3); sound(c.world!);
    Object.assign(c, { mode: 'classic' }); settle(c, { mode: 'classic' }); expect(c.world).toBe(null); expect(c.rules).toBe(null);
  });
  test('지도를 바꾸면 본래의 나라 수로 시작하고, 직접 늘린 나라 수는 남는다', () => {
    const c = cfg(), to = (shape: ShapeId) => { c.shape = shape; settle(c, { shape }); return c.world!.cap.length; };
    expect([to('giant'), to('quad'), to('lake')]).toEqual([3, 3, 3]);
    const d = cfg({ shape: 'quad' }); expect(d.world!.cap).toHaveLength(4);
  });
  test('망가진 구성도 쓸 수 있게 다듬는다', () => {
    const P = makeMap(4).provs;
    for (const x of [null, 5, 'x', {}, { cap: Array(99).fill(0) }, { cap: [0, 1, 2], own: [9, -1, 'a'], team: [0, 0, 0], ally: 3 }, { cap: [1, 1], own: Array(8).fill(1), ally: 2, team: [1, 1] }, { cap: ['<b>', null], own: null, team: {}, ally: NaN }]) {
      const w = fitWorld(x, P); sound(w); expect(fitWorld(w, P)).toEqual(w); expect(JSON.stringify(w)).not.toMatch(/<|null/);
    }
  });
  test('무작위 지도는 시드마다 다르고 같은 시드면 같다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) for (const s of ['wild', 'wild3', 'wild4'] as const) {
      const M = makeMap(i * 77, s), n = { wild: 2, wild3: 3, wild4: 4 }[s]; seen.add(JSON.stringify(M.provs.map((p) => [p.c, p.r])));
      expect(M.provs).toEqual(makeMap(i * 77, s).provs); expect(M.provs.length).toBeGreaterThan(40); expect(new Set(M.provs.map((p) => p.home)).size).toBe(n);
      for (let k = 0; k < n; k++) expect(citiesOf(M.provs).filter((p) => p.home === k).length).toBeGreaterThan(1);
    }
    expect(seen.size).toBe(40); // 땅 모양은 시드마다 모두 다르다.
  });
  test('무작위 지도는 크기를 고를 수 있고, 다른 지도는 언제나 보통이다', () => {
    for (let i = 0; i < 12; i++) for (const [s, n] of [['wild', 2], ['wild3', 3], ['wild4', 4]] as const) {
      const all = ([0, 1, 2, 3] as const).map((z) => makeMap(i * 77, s, null, z));
      expect(all[1]).toEqual(makeMap(i * 77, s));
      all.forEach((M, z) => {
        if (z) { expect(M.provs.length).toBeGreaterThan(all[z - 1].provs.length * 1.2); expect(citiesOf(M.provs).length).toBeGreaterThan(citiesOf(all[z - 1].provs).length); }
        expect(new Set(M.provs.map((p) => p.name)).size).toBe(M.provs.length); expect(M.provs.every((p) => p.name && p.adj.length)).toBe(true);
        for (let k = 0; k < n; k++) expect(M.provs.filter((p) => p.capital && p.home === k)).toHaveLength(1);
      });
    }
    expect(makeMap(5, 'island', null, 3)).toEqual(makeMap(5, 'island'));
  });
  test('크기를 바꾸면 손대지 않은 편제와 기간만 따라 바뀐다', () => {
    const c = cfg({ mode: 'classic', shape: 'wild' }); change(c, {}); expect(c.rules).toBeNull();
    const r = baseRules('classic'); r.nations[0].prod = 200; r.nations[1].army = [{ inf: 5, arm: 1, art: 2, n: 3 }];
    change(c, { rules: r }); change(c, { size: 3 });
    expect([c.rules!.nations[0].prod, divCount('classic', c.rules, 0), divCount('classic', c.rules, 1), c.rules!.days]).toEqual([200, 16, 3, 60]);
    const M = makeMap(c.seed, c.shape, null, c.size), S = newState(M, 1, 'classic', 1, c.rules); expect([S.size, S.endHour]).toEqual([3, 1440]);
    change(c, { shape: 'lake' }); expect(c.size).toBe(1); expect([divCount('classic', c.rules, 0), c.rules!.days]).toEqual([8, 40]);
    const q = cfg({ shape: 'wild', size: 2 }); change(q, { shape: 'wild' }); sound(q.world!); expect(q.world!.own.length).toBe(citiesOf(makeMap(q.seed, 'wild', null, 2).provs).length);
  });
});
