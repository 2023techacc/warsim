import { describe, expect, it } from 'vitest';
import { LAST, MISSIONS, UPS, buildBattle, buildWar, buy, cleanCamp, earned, isOpen, missionOf, newCamp, perksFor, record, scoreBattle, scoreWar, spent, stepOf, type BattleMission, type WarMission } from '../src/sim/campaign';
import { apply, divsOf, newState, ours, playerLevel, step, upgrade } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import type { TacResult } from '../src/tac/types';
import { fight } from './helper';

const battles = MISSIONS.filter((m): m is BattleMission => m.t === 'battle'), wars = MISSIONS.filter((m): m is WarMission => m.t === 'war');
const me = { id: 'me', name: '나' };
const win = [true, false, false] as [boolean, boolean, boolean], lose = [false, false, false] as [boolean, boolean, boolean];

describe('캠페인 진행', () => {
  it('앞 임무를 깨야 다음이 열리고, 갈림길은 하나만 깨도 된다', () => {
    const c = newCamp();
    expect(new Set(MISSIONS.map((m) => m.step)).size).toBe(LAST);
    expect(MISSIONS.filter((m) => isOpen(c, m)).map((m) => m.id)).toEqual(['dawn']);
    record(c, 'dawn', lose); expect(stepOf(c)).toBe(1); expect(c.lost.dawn).toBe(1);
    record(c, 'dawn', win); record(c, 'forest', win); expect(stepOf(c)).toBe(3);
    record(c, 'bridge', win); expect(stepOf(c)).toBe(4);
    for (const m of MISSIONS) record(c, m.id, win);
    expect(stepOf(c)).toBe(LAST + 1);
  });
  it('별은 쌓이기만 하고, 다시 해도 겹쳐 받지 않는다', () => {
    const c = newCamp();
    expect(record(c, 'dawn', [true, true, false]).fresh).toBe(2);
    expect(record(c, 'dawn', [true, false, true]).fresh).toBe(1);
    expect(record(c, 'dawn', [true, true, true]).fresh).toBe(0);
    record(c, 'dawn', lose); expect(c.done.dawn).toEqual([true, true, true]); expect(earned(c)).toBe(3);
  });
  it('별이 모자라면 강화하지 못하고, 망가진 저장은 다듬는다', () => {
    const c = newCamp();
    expect(buy(c, 'men')).toBe(false);
    record(c, 'dawn', [true, true, true]);
    expect([buy(c, 'men'), buy(c, 'men'), buy(c, 'men')]).toEqual([true, true, false]);
    expect(spent(c)).toBe(3);
    expect(cleanCamp(JSON.parse(JSON.stringify(c)))).toEqual(c);
    const bad = cleanCamp({ lv: 99, done: { dawn: 'x', nope: [true, true, true], forest: [true, 1, true] }, up: { men: 3, toString: 2 }, plat: '<b>', lost: { dawn: -4 } });
    expect(bad.done).toEqual({ forest: [true, false, true] }); expect(bad.up.men).toBe(0); expect(bad.plat).toBe('std'); expect(bad.lost).toEqual({});
    for (const x of [null, 3, [], 'a', { done: null, up: 4, lost: [] }]) expect(cleanCamp(x)).toEqual(newCamp());
  });
  it('갈림길의 이점이 다음 임무에만 걸린다', () => {
    const c = newCamp(), grey = missionOf('grey') as BattleMission, base = buildBattle(grey, c, 1);
    expect(base.sides[1].shells).toBeGreaterThan(0);
    record(c, 'depot', win); record(c, 'bridge', win);
    const t = buildBattle(grey, c, 1);
    expect(t.sides[1].shells).toBe(0); expect(t.sides[0].tanks).toBe(base.sides[0].tanks + 2);
    expect(perksFor(c, grey)).toHaveLength(2); expect(perksFor(c, missionOf('city')!)).toEqual([]);
    const pocket = missionOf('pocket') as WarMission, n = (x: typeof c) => divsOf(buildWar(pocket, x).S, 1).length, a = n(c);
    record(c, 'fort', win); expect(n(c)).toBe(a - 1);
    const last = missionOf('final') as WarMission, k = divsOf(buildWar(last, c).S, 2).length;
    record(c, 'street', win); record(c, 'supply', win);
    const S = buildWar(last, c).S;
    expect(divsOf(S, 2).length).toBe(k + 2); expect(S.rules!.nations.map((x) => x.prod)).toEqual([100, 50, 100, 50]);
  });
});
describe('전투 임무', () => {
  it.each(battles.map((m) => [m.name, m] as const))('%s: 끝까지 돌아가고 강화가 들어간다', (_, m) => {
    const c = newCamp(), t = buildBattle(m, c), base = structuredClone(t);
    expect(t.attacker).toBe(m.atk ? 0 : 1);
    const b = fight(t); expect(b.over).not.toBeNull();
    for (const u of UPS) c.up[u.id] = 3;
    const s = buildBattle(m, c);
    expect(s.sides[0].tickets).toBeGreaterThan(base.sides[0].tickets); expect(s.sides[0].hp).toBeCloseTo(1.36); expect(s.sides[1]).toEqual(base.sides[1]);
  }, 30000);
  it('추가 목표는 이겼을 때만 인정한다', () => {
    const m = missionOf('dawn') as BattleMission;
    const r = (winner: 0 | 1, deaths: number, kills: number, quit = false) => ({ winner, quit: false, losses: [3, 9], humans: [{ pid: 'me', side: 0, kills, deaths, captures: 0, quit, won: winner === 0 }] }) as unknown as TacResult;
    expect(scoreBattle(m, r(0, 2, 8), 100)).toEqual([true, true, true]);
    expect(scoreBattle(m, r(0, 3, 7), 100)).toEqual([true, false, false]);
    expect(scoreBattle(m, r(1, 0, 20), 100)).toEqual(lose);
    expect(scoreBattle(m, r(0, 0, 20, true), 100)).toEqual(lose);
  });
});
describe('지도 임무', () => {
  it('할 수 없는 추가 목표가 없다', () => {
    for (const m of MISSIONS) for (const b of m.bonus) {
      // 직접 싸울 수 있는 자리는 사단장뿐이다.
      if (b.k === 'wins') expect(m.t === 'war' && m.role).toBe('D');
      if (b.k === 'fast') { const t = buildBattle(m as BattleMission, newCamp()).time!; expect(b.n).toBeGreaterThanOrEqual(60); expect(b.n).toBeLessThan(t); }
      if (b.k === 'day') expect(b.n).toBeLessThan((m as WarMission).days);
    }
  });
  it.each(wars.map((m) => [m.name, m] as const))('%s: 맡은 자리에서 시작해 기한 안에 끝난다', (_, m) => {
    const c = newCamp(), { S, M } = buildWar(m, c, me), p = S.players[0];
    expect(playerLevel(S, p)).toBe(m.role); expect(S.goal!.provs.length).toBeGreaterThan(0);
    for (const d of S.divs) expect(S.owner[d.loc]).toBe(d.side);
    // 저장했다 불러와도 똑같이 흘러간다.
    for (let i = 0; i < 30 && S.winner === null; i++) step(S, M);
    const S2 = upgrade(JSON.parse(JSON.stringify(S)))!;
    let n = 0; while (S.winner === null && n++ < 24 * 40) { step(S, M); step(S2, M); }
    expect(S.winner).not.toBeNull(); expect(S.hour).toBeLessThanOrEqual(m.days * 24 + 24); expect(S2).toEqual(S);
    // 자리는 임무로 정해져 있어 승진도 해임도 없다.
    if (!S.out[0]) expect(playerLevel(S, p)).toBe(m.role);
    expect(p.offer).toBeNull();
    expect(scoreWar(m, S)[0]).toBe(S.winner === 0);
  }, 30000);
  it('두 도시를 모두 차지하면 이긴다', () => {
    const { S, M } = buildWar(missionOf('advance') as WarMission, newCamp(), me), [a, b] = S.goal!.provs;
    expect(a).not.toBe(b);
    S.owner[a] = 0; step(S, M); expect(S.winner).toBeNull();
    S.owner[a] = S.owner[b] = 0; step(S, M); expect(S.winner).toBe(0);
  });
  it('지킬 도시를 하루 안에 되찾지 못하면 진다', () => {
    const run = (back: number) => {
      const { S, M } = buildWar(missionOf('city') as WarMission, newCamp(), me), q = S.goal!.provs[0];
      for (const d of S.divs) { d.alive = false; d.rebuildAt = 1e9; }
      for (let h = 0; h < 30 && S.winner === null; h++) { S.owner[q] = h < back ? 1 : 0; step(S, M); }
      return S;
    };
    expect(run(99).winner).toBe(1); expect(run(20).winner).toBeNull(); expect(run(20).goal!.lost).toBeUndefined();
  });
  it('갇힌 사단까지 땅이 이어지면 구출된다', () => {
    const { S, M } = buildWar(missionOf('pocket') as WarMission, newCamp(), me), [a, b] = S.goal!.provs;
    step(S, M); expect(S.winner).toBeNull(); expect(S.goal!.divs).toHaveLength(2);
    expect(ours(S, a, 0) && ours(S, b, 0)).toBe(true);
    for (const p of M.provs) if (!p.capital) S.owner[p.id] = 0;
    step(S, M); expect(S.winner).toBe(0);
  });
  it('요새의 보급을 하루 끊으면 이기고, 길이 다시 열리면 처음부터 센다', () => {
    const { S, M } = buildWar(missionOf('supply') as WarMission, newCamp(), me), q = S.goal!.provs[0];
    for (const d of S.divs) Object.assign(d, { alive: d.loc === q && d.side === 1, rebuildAt: 1e9 });
    const ring = (o: number) => { for (const n of M.provs[q].adj) S.owner[n] = o; };
    ring(0); step(S, M); expect(S.goal!.lost).toBe(S.hour); for (let h = 0; h < 10; h++) { ring(0); step(S, M); }
    ring(1); step(S, M); expect(S.goal!.lost).toBeUndefined();
    for (let h = 0; h < 24; h++) { ring(0); step(S, M); } expect(S.winner).toBeNull();
    ring(0); step(S, M); expect(S.winner).toBe(0);
  });
  it('노르센의 부름은 부탁 하나로 시작한다', () => {
    const { S, M } = buildWar(missionOf('street') as WarMission, newCamp(), me), a = S.pacts![0];
    expect(S.owner[a.prov]).toBe(2); expect(S.goal!.provs).toEqual([a.prov]);
    expect(apply(S, M, S.players[0].seat, { t: 'answer', id: a.id, corps: 0 }).ok).toBe(true); step(S, M); expect(S.winner).toBeNull();
  });
  it('갇힌 사단이 모두 무너지면 진다', () => {
    const { S, M } = buildWar(missionOf('pocket') as WarMission, newCamp(), me);
    for (const i of S.goal!.divs!) Object.assign(S.divs[i], { alive: false, rebuildAt: 1e9 });
    step(S, M); expect(S.winner).toBe(1);
  });
  it('보통 전쟁에는 목표가 없다', () => {
    const M = makeMap(1, 'continent'), S = newState(M, 1, 'classic', 1);
    expect(S.goal).toBeUndefined(); expect(S.camp).toBeUndefined();
  });
});
