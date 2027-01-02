import { expect, test } from 'vitest';
import { baseQuick, cleanQuick, tankOk } from '../src/sim/bridge';
import { LUCKS, grade, rollQuick, rollRules, tacPower, warPower, type Luck, type Part } from '../src/sim/chance';
import { newState, step } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { MODES } from '../src/sim/modes';
import { armyCount, baseRules, cleanRules } from '../src/sim/rules';
import { KINDS, type TacKind } from '../src/tac/types';
import { editQuick, editRules, mayEdit, onlyView } from '../src/ui/rulesEdit';
import { newCfg, type Cfg, type Person } from '../src/ui/session';

const PARTS: Part[] = ['all', 'army', 'nation', 'seat', 'plat'], own = (x: Partial<Cfg> = {}): Cfg => ({ ...newCfg(), custom: true, ...x });
test('어느 종류로 뽑아도 쓸 수 있는 범위 안이고, 같은 씨앗이면 같다', () => {
  for (const m of MODES) { const b = baseRules(m.id); for (const { id } of LUCKS) for (const part of PARTS) for (let i = 0; i < 3; i++) {
    const r = rollRules({ rng: i * 91 + 7 }, id, part, b, b);
    expect(cleanRules(r, m.id), `${m.id} ${id} ${part}`).toEqual(r); expect(rollRules({ rng: i * 91 + 7 }, id, part, b, b)).toEqual(r);
  } }
}, 30000);
test('고른 묶음과 고른 나라만 바뀐다', () => {
  const b = baseRules('classic'), F = { army: ['army'], seat: ['seats'], plat: ['plats'], nation: ['prod', 'atk', 'speed', 'hp', 'wait', 'org'] } as const;
  for (const { id } of LUCKS) for (const part of ['army', 'nation', 'seat', 'plat'] as const) {
    const n = rollRules({ rng: 5 }, id, part, b, b).nations[0], diff = Object.keys(n).filter((k) => JSON.stringify(n[k as 'prod']) !== JSON.stringify(b.nations[0][k as 'prod']));
    expect(diff.length, `${id} ${part}`).toBeGreaterThan(0); if (part !== 'nation') expect(diff).toEqual(F[part]); else for (const k of ['army', 'seats', 'plats']) expect(diff).not.toContain(k);
    expect(rollRules({ rng: 5 }, id, part, b, b, 1).nations[0]).toEqual(b.nations[0]);
  }
});
test('똑같이 랜덤은 모두 같고, 밸런스 랜덤은 서로 다르지만 힘이 비슷하다', () => {
  for (const mode of ['classic', 'tri'] as const) { const b = baseRules(mode); for (let i = 0; i < 20; i++) {
    const t = rollRules({ rng: i * 17 + 1 }, 'twin', 'all', b, b).nations; for (const n of t) expect(n).toEqual(t[0]);
    const e = rollRules({ rng: i * 17 + 1 }, 'even', 'all', b, b).nations; expect(JSON.stringify(e[0])).not.toBe(JSON.stringify(e[1]));
    e.forEach((n, k) => { expect(Math.abs(warPower(n) - warPower(b.nations[k]))).toBeLessThan(0.35); expect(grade(warPower(n) - warPower(b.nations[k]))).toBe('보통'); expect(Object.values(n.seats).every((s) => s.lv === -1)).toBe(true); });
  } }
});
test('밸런스 랜덤으로 전쟁을 하면 양쪽이 비슷하게 이기고, 완전 랜덤보다 한쪽으로 덜 쏠린다', () => {
  const b = baseRules('classic'), lean = (k: Luck) => { let sum = 0; for (let c = 0; c < 10; c++) { const r = rollRules({ rng: c * 577 + 3 }, k, 'all', b, b); for (const n of r.nations) { n.bot = -1; for (const s of Object.values(n.seats)) s.lv = -1; } let w = 0; for (let i = 0; i < 12; i++) { const M = makeMap(i * 53 + 1), S = newState(M, i * 31 + c, 'classic', 1, r); while (S.winner === null) step(S, M); if (S.winner === 0) w++; } sum += Math.abs(w / 12 - 0.5); } return sum / 10; };
  const even = lean('even'), wild = lean('wild'); expect(even).toBeLessThan(0.3); expect(even).toBeLessThan(wild - 0.1);
}, 90000);
test('바로 전투도 종류마다 뽑고, 전차가 못 가는 전투에는 전차가 없다', () => {
  for (const kind of Object.keys(KINDS) as TacKind[]) for (const at of [0, 1] as const) { const b = baseQuick(kind, at); for (const { id } of LUCKS) for (let i = 0; i < 4; i++) {
    const q = rollQuick({ rng: i * 41 + 9 }, id, b, b, kind, at); expect(cleanQuick(q, kind, at)).toEqual(q); expect([q.time, q.trench, q.night]).toEqual([b.time, b.trench, b.night]);
    q.sides.forEach((s, k) => { if (!tankOk(kind, at, k as 0 | 1)) expect(s.tanks).toBe(0); if (id === 'even') expect(Math.abs(tacPower(s) - tacPower(b.sides[k])), `${kind} ${k}`).toBeLessThan(0.5); });
  } }
});
test('단추로 뽑고, 각자 짤 때는 자기 나라만 뽑을 수 있다', () => {
  const c = own(), q = editRules(c, 'rnd=even.all.5')!.rules!; expect(q.nations.every((n) => armyCount(n) > 0)).toBe(true); expect(editRules(c, 'rnd=even.all.5')!.rules).toEqual(q);
  expect(editRules(c, '1.rnd=wild.army.5')!.rules!.nations[0]).toEqual(baseRules('classic').nations[0]); expect(editQuick(c, '0.rnd=wild.all.5').qrules!.sides[1]).toEqual(baseQuick(c.tac, c.attacker).sides[1]);
  for (const bad of ['rnd=x.all', 'rnd=even.zzz', '9.rnd=even.all', 'rnd=']) expect(editRules(c, bad)).toBe(null);
  const P = (id: string, host: boolean, side: number) => ({ id, name: id, host, pick: { side, role: 'S', idx: 0 } }) as Person, people = [P('h', true, 0), P('g', false, 1)], own2 = own({ share: true });
  expect([mayEdit(c, people, 'h', 'rnd=even.all'), mayEdit(c, people, 'g', 'rnd=even.all'), mayEdit(own2, people, 'h', 'rnd=even.all'), mayEdit(own2, people, 'g', '1.rnd=even.all'), mayEdit(own2, people, 'g', '0.rnd=even.all')]).toEqual([true, false, false, true, false]);
  expect([onlyView('who=one'), onlyView('span=sec'), onlyView('rnd=even.all')]).toEqual([true, true, false]);
});
