import { describe, expect, test } from 'vitest';
import { baseQuick, cleanQuick, quickSetup, withQuick } from '../src/sim/bridge';
import { newPlayer, newState, step, takeSeat, upgrade } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { MODES } from '../src/sim/modes';
import { BASE, PRESETS, baseRules, capOf, cleanRules, divCount, tplCap } from '../src/sim/rules';
import type { ModeId, Rules } from '../src/sim/types';
import { Battle } from '../src/tac/sim';
import type { TacKind, TSide } from '../src/tac/types';
import { editQuick, editRules, settle } from '../src/ui/rulesEdit';
import type { Cfg } from '../src/ui/session';

const cfg = (x: Partial<Cfg> = {}): Cfg => ({ kind: 'war', mode: 'classic', shape: 'continent', seed: 4, tac: 'assault', terrain: 'plain', attacker: 0, level: 1, rules: null, qrules: null, ...x });
const run = (seed: number, mode: ModeId, r: Rules | null, h = 1e9) => { const M = makeMap(seed, MODES.find((m) => m.id === mode)!.shapes[0]), S = newState(M, seed, mode, 1, r); while (S.winner === null && S.hour < h) step(S, M); return { S, M }; };

describe('전쟁 세부 설정', () => {
  test('기본값으로 켜면 끈 것과 똑같이 진행된다', () => {
    for (const m of MODES) {
      const { S: a } = run(7, m.id, null, 300), { S: b } = run(7, m.id, baseRules(m.id), 300);
      delete b.rules; expect(b).toEqual(a);
    }
    expect(BASE.map(tplCap)).toEqual([[100, 10, 24], [100, 45, 14]]);
  });
  test('사단 수, 편제, 생산, 기간이 그대로 반영된다', () => {
    const r = baseRules('classic');
    Object.assign(r.nations[0], { inf: 9, armor: 5, prod: 200, stock: 2, air: 0, staff: 2 }); r.nations[0].tpl[0] = { inf: 8, arm: 0, art: 4 }; r.days = 10;
    Object.assign(r.nations[1], { inf: 2, armor: 0 });
    const M = makeMap(3), S = newState(M, 3, 'classic', 1, r), a = S.divs.filter((d) => d.side === 0), b = S.divs.filter((d) => d.side === 1);
    expect([a.length, a.filter((d) => d.kind === 'armor').length, b.length]).toEqual([14, 5, 2]);
    expect(new Set(S.seats.map((x) => x.name)).size).toBe(S.seats.length);
    expect(a.filter((d) => d.corps === 0 && d.kind === 'armor').length).toBe(3);
    expect(capOf(S, a[0])).toEqual([160, 0, 44]); expect(S.sides[0].air).toBe(0); expect(S.endHour).toBe(240);
    for (let h = 0; h < 200 && S.winner === null; h++) { step(S, M); for (const d of a) { const c = capOf(S, d); expect(d.men).toBeLessThanOrEqual(c[0]); expect(d.tanks).toBeLessThanOrEqual(c[1]); expect(d.guns).toBeLessThanOrEqual(c[2]); } expect(S.sides[0].air).toBe(0); }
    const p = newPlayer('x', '나', 0), T = upgrade(JSON.parse(JSON.stringify(S)))!; T.players.push(p); expect(T.rules).toEqual(r);
    expect(takeSeat(T, p, 'D', 13)).toBe(true); expect(divCount('classic', r, 0)).toBe(14);
  });
  test('생산력과 편제가 승패를 바꾼다', () => {
    const wins = (f: (r: Rules, s: number) => void) => { let w = 0; for (let i = 0; i < 24; i++) { const r = baseRules('classic'); f(r, i % 2); if (run(i * 53 + 1, 'classic', r).S.winner === i % 2) w++; } return w; };
    expect(wins((r, s) => { r.nations[s].prod = 400; r.nations[s].staff = 2; })).toBeGreaterThan(wins((r, s) => { r.nations[s].prod = 25; r.nations[s].staff = 0; }) + 8);
    expect(wins((r, s) => { r.nations[s].inf += 3; })).toBeGreaterThan(18);
  }, 60000);
  test('미리 만든 편제는 어느 것을 골라도 크게 불리하지 않다', () => {
    for (const p of PRESETS.slice(1)) {
      let w = 0; for (let i = 0; i < 64; i++) { const r = baseRules('classic'); r.nations[i % 2].tpl = structuredClone(p.tpl); if (run(i * 53 + 1, 'classic', r).S.winner === i % 2) w++; }
      expect(w / 64, p.name).toBeGreaterThan(0.3); expect(w / 64, p.name).toBeLessThan(0.7);
    }
  }, 60000);
  test('망가진 값은 쓸 수 있는 범위로 다듬는다', () => {
    for (const x of [null, 3, 'a', { days: 'x', nations: 5 }, { days: 1e9, nations: [{ inf: -5, armor: 99, tpl: [null, { inf: '<b>', arm: 1e9 }], prod: NaN, stock: 7, air: '<img>', staff: -2 }] }]) {
      const r = cleanRules(x, 'tri');
      expect(r.nations).toHaveLength(3); expect(JSON.stringify(r)).not.toMatch(/<|null|NaN/); expect(cleanRules(r, 'tri')).toEqual(r);
      for (const n of r.nations) { expect(n.inf + n.armor).toBeGreaterThanOrEqual(2); expect(n.inf + n.armor).toBeLessThanOrEqual(14); }
      run(5, 'tri', r, 60);
    }
  });
  test('화면 단추가 설정을 바꾼다', () => {
    const c = cfg(), go = (v: string) => Object.assign(c, editRules(c, v, null) ?? {});
    go('0.inf:1'); expect(c.rules).toBe(null);
    go('on'); go('0.inf:1'); go('0.t1.arm:1'); go('1.prod:-25'); go('days:2'); go('0.staff=2'); go('1.preset=art');
    expect(c.rules).toMatchObject({ days: 42, nations: [{ inf: 7, staff: 2, tpl: [{}, { arm: 5 }] }, { prod: 75, tpl: PRESETS[3].tpl }] });
    go('0.same'); expect(c.rules!.nations[1]).toEqual(c.rules!.nations[0]);
    c.mode = 'tri'; settle(c, { mode: 'tri' }); expect(c.rules).toEqual(baseRules('tri')); expect(c.shape).toBe('tri');
    go('off'); expect(c.rules).toBe(null);
  });
});
describe('바로 전투 세부 설정', () => {
  const kinds: TacKind[] = ['assault', 'siege', 'landing', 'control', 'ambush', 'raid'];
  test('기본값은 원래 전투와 같고, 바꾼 값이 전장에 나온다', () => {
    for (const k of kinds) for (const a of [0, 1] as TSide[]) {
      const t = quickSetup(k, 'forest', a, 5), { time, ...u } = withQuick(quickSetup(k, 'forest', a, 5), baseQuick(k, a));
      expect(u).toEqual(t); expect(time).toBe(new Battle(t).time);
      const q = cleanQuick({ time: 400, sides: [{ tickets: 90, tanks: 4, strikes: 5, skill: 2 }, { tickets: 0, tanks: 4, strikes: 0, skill: 0 }] }, k, a), b = new Battle(withQuick(quickSetup(k, 'forest', a, 5), q));
      expect(b.time).toBe(400); expect(b.tickets).toEqual([90, 0]); expect(b.strikes).toEqual([5, 0]);
      for (const s of [0, 1]) { const n = b.tanks.filter((x) => x.side === s && !x.truck); expect(n.length).toBe(k === 'raid' || k === 'ambush' || (k === 'landing' && s === a) ? 0 : 4); expect(new Set(n.map((x) => x.y)).size).toBe(n.length); }
      for (let i = 0; i < 120 * 30 && !b.over; i++) b.update(1 / 30);
    }
  }, 60000);
  test('역할을 바꿔도 정한 값은 남고, 전투 종류를 바꾸면 새로 시작한다', () => {
    const c = cfg({ tac: 'landing', attacker: 0 }), go = (v: string) => Object.assign(c, editQuick(c, v));
    go('on'); go('1.tanks:1'); go('0.tickets:5'); go('time:30');
    expect(c.qrules!.sides[1].tanks).toBe(baseQuick('landing', 0).sides[1].tanks + 1);
    c.attacker = 1; settle(c, { attacker: 1 }); expect(c.qrules!.sides[1].tanks).toBe(0); expect(c.qrules!.time).toBe(250);
    c.tac = 'raid'; settle(c, { tac: 'raid' }); expect(c.qrules).toEqual(baseQuick('raid', 1));
  });
});
