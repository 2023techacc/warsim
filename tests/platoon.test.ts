import { describe, expect, test } from 'vitest';
import { battleSetup, cleanQuick, quickSetup, withQuick } from '../src/sim/bridge';
import { newPlayer, newState, seatOfDiv, step, takeSeat, upgrade } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { botLevel, cleanPlatoon, platoonLevel, roster, seatLevel, stdPlatoon } from '../src/sim/platoon';
import { baseRules, cleanRules } from '../src/sim/rules';
import type { BotLevel, LevelPick, Rules, State } from '../src/sim/types';
import { Battle } from '../src/tac/sim';
import { editQuick, editRules, settle } from '../src/ui/rulesEdit';
import { newCfg, type Cfg } from '../src/ui/session';

const M = makeMap(3);
const own = (x: Partial<Cfg> = {}): Cfg => ({ ...newCfg(), seed: 3, custom: true, ...x });
/** 두 사단이 맞붙은 전쟁 */
const clash = (r: Rules | null, ally: BotLevel = 1, level: BotLevel = 1) => {
  const S = newState(M, 3, 'classic', level, r, ally); S.players.push(newPlayer('a', 'a', 0));
  while (!S.battles.length && S.hour < 400) step(S, M);
  return { S, b: S.battles[0] };
};

describe('난이도를 물려받는다', () => {
  test('우리 편과 상대의 난이도를 따로 정한다', () => {
    const S = newState(makeMap(3, 'quad'), 3, 'alliance', 2, null, 3); S.players.push(newPlayer('a', 'a', 0));
    expect(S.names.map((_, i) => botLevel(S, i))).toEqual(S.team.map((t) => (t === S.team[0] ? 3 : 2)));
  });
  test('나라, 지휘관, 소대, 분대 차례로 덮어쓴다', () => {
    const r = baseRules('classic'), n = r.nations[1]; n.bot = 2; n.seats[3] = { lv: 0, aggr: 90, loyal: 10, skill: -1 }; n.seats[4] = { lv: 3, aggr: -1, loyal: -1, skill: 100 };
    n.plats[1] = { lv: 1, squads: stdPlatoon().squads }; n.plats[0] = { lv: -1, squads: [{ lv: 3, men: [0, 8, 0, 0], job: 2 }, { lv: -1, men: [1, 0, 0, 0], job: 0 }] };
    const S = newState(M, 3, 'classic', 1, cleanRules(r, 'classic')), ds = S.divs.filter((d) => d.side === 1);
    expect(ds.slice(0, 3).map((d) => [seatLevel(S, seatOfDiv(S, d)), platoonLevel(S, d)])).toEqual([[0, 0], [3, 1], [2, 2]]);
    expect(seatOfDiv(S, ds[0])).toMatchObject({ aggr: 0.9, loyal: 0.1 }); expect(seatOfDiv(S, ds[1]).skill).toBe(1);
    const t = battleSetup(S, M, { ...fake(S), def: [ds[0].id], atk: [0] }).sides[1];
    expect(t.squads).toEqual([{ lv: 3, men: Array(8).fill('mg'), job: 2 }, { lv: 0, men: ['rifle'] }]);
    const b = new Battle(battleSetup(S, M, { ...fake(S), def: [ds[0].id], atk: [0] })), us = b.units.filter((u) => u.side === 1);
    expect(us.map((u) => `${u.squad}${u.cls}${u.lv}`)).toEqual([...Array(8).fill('0mg3'), '1rifle0']);
    for (let i = 0; i < 60 * 30 && !b.over; i++) b.update(1 / 30);
    expect(us.every((u) => u.cls === (u.squad ? 'rifle' : 'mg'))).toBe(true); // 다시 나와도 병과가 그대로다
    const two = battleSetup(S, M, { ...fake(S), def: [ds[0].id, ds[2].id], atk: [0] }).sides[1].squads!;
    expect(two.map((q) => q.lv)).toEqual([3, 2, 0]);
  }, 30000);
  test('아무것도 안 바꾸면 전투 구성이 예전과 같다', () => {
    const { S, b } = clash(null), t = battleSetup(S, M, b);
    for (const s of t.sides) { expect(s.squads).toBe(undefined); expect(s.hp).toBe(undefined); }
    expect(new Battle(t).units).toHaveLength(36);
  });
});
const fake = (S: State) => ({ prov: S.divs.find((d) => d.side === 1)!.loc, atkSide: 0, atk: [] as number[], def: [] as number[], since: 0, ratio: 1 }) as unknown as State['battles'][number];

describe('커스텀 화면 단추', () => {
  test('지휘관, 소대, 분대를 바꾼다', () => {
    const c = own(), go = (v: string) => Object.assign(c, editRules(c, v) ?? {});
    go('1.bot=3'); go('1.s.3.aggr:10'); go('1.s.3.lv=0'); go('1.sall.3'); go('0.p.2.q.0.men.0:-1'); go('0.p.2.q.0.men.3:1'); go('0.p.2.q.1.lv=2'); go('0.p.2.q.1.job=3'); go('0.p.2.add'); go('0.p.2.lv=1');
    const [a, b] = c.rules!.nations;
    expect(b.bot).toBe(3); expect(Object.values(b.seats)).toEqual(Array(8).fill({ lv: 0, aggr: 50, loyal: -1, skill: -1 }));
    expect(a.plats[2]).toEqual({ lv: 1, squads: [{ lv: -1, men: [3, 1, 1, 1], job: 0 }, { lv: 2, men: [2, 1, 2, 1], job: 3 }, { lv: -1, men: [4, 1, 1, 0], job: 0 }, { lv: -1, men: [4, 1, 1, 0], job: 0 }] });
    for (let i = 0; i < 12; i++) go('0.p.2.q.0.men.1:1'); expect(c.rules!.nations[0].plats[2].squads[0].men.reduce((x, y) => x + y)).toBe(8);
    go('0.pall.2'); expect(Object.keys(c.rules!.nations[0].plats)).toHaveLength(8);
    go('0.u.0.n:-1'); expect(Object.keys(c.rules!.nations[0].plats)).toHaveLength(7);
    for (let i = 0; i < 9; i++) go('0.p.2.del.0'); expect(c.rules!.nations[0].plats[2].squads).toHaveLength(1);
    go('raids=0'); go('men:25'); go('1.atk:25'); go('1.speed:-25'); expect(c.rules).toMatchObject({ raids: 0, men: 125, nations: [{}, { atk: 125, speed: 75 }] });
    c.custom = false; settle(c, { custom: false }); expect(c.rules).toBe(null);
  });
  test('직접 구성과 세부 설정은 커스텀을 끄면 사라진다', () => {
    const c = own({ mode: 'custom' }); settle(c, { mode: 'custom' }); expect(c.world).not.toBe(null);
    c.custom = false; settle(c, { custom: false }); expect([c.mode, c.world]).toEqual(['classic', null]);
  });
  test('바로 전투도 분대까지 바꾼다', () => {
    const c = own(), go = (v: string) => Object.assign(c, editQuick(c, v));
    go('1.p.preset=at'); go('1.bot=3'); go('0.hp:100'); go('0.wait:-100'); go('night=1'); go('trench:30');
    const t = withQuick(quickSetup('assault', 'plain', 0, 5), c.qrules), b = new Battle(t);
    expect(t).toMatchObject({ night: true, sides: [{ hp: 2, wait: 0 }, { bot: 3 }] });
    expect(b.units.filter((u) => u.side === 1 && u.cls === 'at')).toHaveLength(8); expect(b.units.filter((u) => u.side === 1).every((u) => u.lv === 3)).toBe(true);
    for (let i = 0; i < 30 * 30 && !b.over; i++) b.update(1 / 30);
    go('1.same'); expect(c.qrules!.sides[0]).toEqual(c.qrules!.sides[1]); go('off'); expect(c.qrules).toBe(null);
  });
  test('망가진 값을 다듬는다', () => {
    for (const x of [{ lv: 99, squads: 'x' }, { squads: [null, { men: [1e9, -4, 'a', null], job: 77, lv: '<b>' }] }, { squads: Array(99).fill({ men: [0, 0, 0, 0] }) }, 5, null]) {
      const p = cleanPlatoon(x); if (!p) continue;
      expect(cleanPlatoon(p)).toEqual(p); expect(p.squads.length).toBeLessThanOrEqual(4); expect(p.lv).toBeLessThanOrEqual(3);
      for (const q of p.squads) { const n = q.men.reduce((a, b) => a + b, 0); expect(n).toBeGreaterThan(0); expect(n).toBeLessThanOrEqual(8); expect(q.job).toBeLessThanOrEqual(3); }
    }
    const r = cleanRules({ raids: 9, nations: [{ bot: 7, seats: { __proto__: 1, 3: { aggr: 1e9, lv: '<' }, 999: { aggr: 1 } }, plats: 'x', hp: -5, atk: NaN }] }, 'classic');
    expect(r).toMatchObject({ raids: 3, nations: [{ bot: 3, seats: { 3: { aggr: 100, lv: -1 } }, hp: 25, atk: 100 }, {}] }); expect(Object.keys(r.nations[0].seats)).toEqual(['3']);
    expect(cleanQuick({ sides: [{ bot: 9, plat: { lv: 2 } }] }, 'assault', 0).sides[0]).toMatchObject({ bot: 3, plat: { lv: 2 } });
  });
  test('roster는 병과를 번갈아 세운다', () => expect(roster([4, 1, 1, 0])).toEqual(['rifle', 'mg', 'at', 'rifle', 'rifle', 'rifle']));
});
describe('나라 능력치', () => {
  test('습격 없음, 이동 속도, 체력이 그대로 쓰인다', () => {
    const r = baseRules('classic'); r.raids = 0; r.nations[0].hp = 200; r.men = 200;
    const { S, b } = clash(r), t = battleSetup(S, M, b), base = clash(null), u = battleSetup(base.S, M, base.b);
    expect(S.raids ?? []).toEqual([]); expect(t.sides[0].hp).toBe(2);
    expect(u.sides[0].tickets).toBeGreaterThan(20); expect(t.sides[0].tickets).toBeGreaterThan(40);
  });
  test('공격력과 방어력이 승패를 바꾼다', () => {
    let w = 0;
    for (let i = 0; i < 10; i++) { const r = baseRules('classic'); r.nations[i % 2].atk = r.nations[i % 2].def = 150; const m = makeMap(i * 53 + 1), S = newState(m, i, 'classic', 1, r); while (S.winner === null) step(S, m); if (S.winner === i % 2) w++; }
    expect(w).toBeGreaterThanOrEqual(9);
  }, 60000);
});
describe('최강', () => {
  const war = (lv: LevelPick, seed: number, hours = 1e9) => { const s = seed % 2, r = baseRules('classic'); r.nations[s].bot = lv; r.nations[1 - s].bot = 2; const m = makeMap(seed * 53 + 1), S = newState(m, seed * 53 + 1, 'classic', 1, r); while (S.winner === null && S.hour < hours) step(S, m); return { S, won: S.winner === s }; };
  test('전쟁에서 어려움을 크게 이긴다', () => { let w = 0; for (let i = 0; i < 5; i++) if (war(3, i + 700).won) w++; expect(w).toBeGreaterThanOrEqual(3); }, 180000);
  test('같은 시드면 똑같이 진행되고, 저장했다 이어도 같다', () => {
    const a = war(3, 4, 90).S, b = war(3, 4, 50).S, m = makeMap(4 * 53 + 1), c = upgrade(JSON.parse(JSON.stringify(b)))!;
    while (c.hour < 90) step(c, m); expect(c).toEqual(a);
  }, 60000);
  test('사람이 지휘하는 사단은 제멋대로 움직이지 않는다', () => {
    const S = newState(M, 3, 'classic', 1, null, 3), p = newPlayer('a', 'a', 0); S.players.push(p); takeSeat(S, p, 'C', 0);
    for (let h = 0; h < 120; h++) step(S, M);
    expect(S.divs.some((d) => d.side === 0 && d.corps === 0 && d.lock)).toBe(false);
    expect(S.divs.some((d) => d.side === 0 && d.corps === 1 && d.lock)).toBe(true);
  }, 60000);
});
