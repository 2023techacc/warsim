import { describe, expect, test } from 'vitest';
import { battleSetup, quickSetup } from '../src/sim/bridge';
import { SHELL_GAP, apply, cantShell, divLabel, enemiesAt, newPlayer, newState, seatId, step, takeSeat, upgrade } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { baseRules, kindOfTpl } from '../src/sim/rules';
import type { State } from '../src/sim/types';
import { Mirror, takeSnap } from '../src/tac/snap';
import { Battle, SHELL_WAIT, lobAt } from '../src/tac/sim';
import { GUNS, IDLE, LOB, type Input } from '../src/tac/types';

/** 사단장 한 명이 적과 맞닿은 자리에 있고, 봇은 모두 멈춘 전쟁 */
function front() {
  const M = makeMap(8), S = newState(M, 8), p = newPlayer('a', '나', 0);
  S.players.push(p); takeSeat(S, p, 'D', 0); S.lesson = 'hold';
  const d = S.divs[0], e = S.divs.find((x) => x.side === 1)!;
  const a = M.provs.find((q) => q.home === 0 && q.adj.some((n) => M.provs[n].home === 1 && !q.sea.includes(n)))!, b = a.adj.find((n) => M.provs[n].home === 1 && !a.sea.includes(n))!;
  for (const x of S.divs) if (x !== d) x.loc = M.provs.find((q) => q.capital && q.home === x.side)!.id;
  Object.assign(d, { loc: a.id, guns: 34 }); Object.assign(e, { loc: b, org: 90, dig: 1 });
  return { S, M, p, d, e, to: b, go: (on = true, seat = p.seat, div = d.id, prov = b) => apply(S, M, seat, { t: 'shell', div, prov, on }) };
}
describe('지도 포격', () => {
  test('기본 편제에 포병사단이 있고 이름에 나온다', () => {
    const S = newState(makeMap(1), 1), a = S.divs.filter((d) => d.side === 0 && d.kind === 'art');
    expect(a).toHaveLength(1); expect(divLabel(a[0])).toMatch(/^제\d포병사단$/);
    expect([{ inf: 5, arm: 1, art: 2 }, { inf: 5, arm: 1, art: 3 }, { inf: 5, arm: 3, art: 4 }].map(kindOfTpl)).toEqual(['inf', 'art', 'armor']);
  });
  test('한 번 시키면 12시간마다 쏘아 참호와 조직력을 깎지만, 포격만으로 무너뜨리지는 못한다', () => {
    const { S, M, d, e, go } = front();
    expect(go().ok).toBe(true); step(S, M);
    expect(e.dig).toBeLessThan(0.85); expect(e.org).toBeLessThan(88); expect(S.shells).toHaveLength(1);
    const dig = e.dig; for (let i = 0; i < SHELL_GAP - 1; i++) step(S, M);
    expect(e.dig).toBeGreaterThan(dig); step(S, M); expect(e.dig).toBeLessThan(dig);
    for (let i = 0; i < 24 * 12; i++) { d.guns = 40; e.org = Math.min(e.org, 30); step(S, M); }
    expect(e.alive).toBe(true); expect(e.org).toBeGreaterThan(20); expect(e.dig).toBeLessThan(0.3);
    expect(go(false).ok).toBe(true); expect(d.gun).toBe(null);
  });
  test('권한, 거리, 포, 보급, 이동을 따진다', () => {
    const { S, M, p, d, to, go } = front(), C0 = seatId(S, 0, 'C', 0), C1 = seatId(S, 0, 'C', 1), foe = seatId(S, 1, 'S', 0);
    expect([go(true, C0).ok, go(true, seatId(S, 0, 'S', 0)).ok, go(true, C1).ok, go(true, foe).ok]).toEqual([true, true, false, false]);
    expect(go(true, p.seat, d.id, M.provs.find((q) => q.capital && q.home === 1)!.id).ok).toBe(false);
    for (const bad of [-1, 1.5, NaN, 9999, '0' as unknown as number]) if (!M.provs[bad]) expect(go(true, p.seat, d.id, bad).ok).toBe(false);
    d.guns = 9; expect(cantShell(S, M, d, to)).toMatch('포가 모자랍니다'); d.guns = 20;
    d.supplied = false; expect(go().ok).toBe(false); d.supplied = true;
    expect(go().ok).toBe(true); const at = S.divs.find((x) => x.side === 0 && x !== d)!.loc;
    apply(S, M, p.seat, { t: 'move', div: d.id, target: at }); expect(d.gun).toBe(null); expect(go().ok).toBe(false);
  });
  test('바다 건너는 쏘지 못하고, 적이 떠나면 저절로 멈춘다', () => {
    const { S, M, d, e, to, go } = front();
    M.provs[to].sea.push(d.loc); expect(go().ok).toBe(false); M.provs[to].sea.pop();
    go(); e.loc = M.provs.find((q) => q.capital && q.home === 1)!.id; expect(enemiesAt(S, to, 0)).toHaveLength(0); step(S, M); expect(d.gun).toBe(null);
  });
  test('봇은 스스로 쏘고, 사람이 정한 표적은 바꾸지 않는다', () => {
    const M = makeMap(8), S = newState(M, 8); let n = 0;
    for (let i = 0; i < 24 * 8; i++) { step(S, M); n += S.shells?.filter((x) => x.h === S.hour).length ?? 0; }
    expect(n).toBeGreaterThan(5); expect(JSON.parse(JSON.stringify(S))).toEqual(S);
    const f = front(); delete f.S.lesson; f.S.seats[f.d.seat].human = false; f.S.players = [];
    f.S.seats[seatId(f.S, 0, 'C', 0)].human = true; expect(f.go(true, seatId(f.S, 0, 'C', 0)).ok).toBe(true); step(f.S, f.M);
    expect(f.d.gun).toEqual({ to: f.to, man: true });
  });
  test('포병사단이 따로 없던 때의 저장도 열려 계속 진행된다', () => {
    const M = makeMap(5), r = baseRules('classic'); r.nations[0].army = [{ inf: 5, arm: 0, art: 4, n: 6 }, { inf: 5, arm: 4, art: 1, n: 2 }];
    const raw = JSON.parse(JSON.stringify(newState(M, 5, 'classic', 1, r))) as State; for (const d of raw.divs) if (d.kind === 'art') d.kind = 'inf';
    const S = upgrade(raw)!; expect(S.divs.filter((d) => d.side === 0 && d.kind === 'art')).toHaveLength(6);
    for (let i = 0; i < 48; i++) step(S, M);
  });
  test('사단의 포와 옆에서 쏘는 아군 포병만큼 전투에서 포격을 부른다', () => {
    const { S, M, d, e, to } = front(), x = S.divs.find((q) => q.side === 0 && q !== d)!;
    x.loc = d.loc; const b = { prov: to, atkSide: 0, atk: [d.id], def: [e.id], since: 0, ratio: 1 }, n = () => battleSetup(S, M, b).sides[0].shells;
    d.guns = 12; expect(n()).toBe(1); d.guns = 36; expect(n()).toBe(3);
    x.guns = 36; x.gun = { to, man: false }; expect(n()).toBe(6); d.supplied = false; expect(n()).toBe(3);
  });
});

const field = (kind: 'assault' | 'raid' = 'assault') => { const b = new Battle(quickSetup(kind, 'plain', 0, 5)); return b; };
const act = (b: Battle, i: Partial<Input>) => { b.humans[0].inp = { ...b.humans[0].inp, ...IDLE, ...i }; };
describe('전투 포격과 박격포병', () => {
  test('상병부터 부르고, 쓴 만큼 줄고, 바로 이어 부르지 못한다', () => {
    for (const rank of [1, 2]) {
      const b = field(); b.join('a', '나', 0, rank); act(b, { ax: 700, ay: 400, shell: true }); b.update(1 / 60);
      expect(b.shells[0]).toBe(rank < 2 ? 3 : 2); if (rank < 2) continue;
      expect(b.incoming[0]).toMatchObject({ x: 700, y: 400, gun: true, side: 0 });
      act(b, { ax: 700, ay: 400, shell: true }); b.update(1 / 60); expect(b.shells[0]).toBe(2); expect(b.shellCd[0]).toBeGreaterThan(SHELL_WAIT - 1);
      b.shellCd[0] = 0; act(b, { ax: 700, ay: 400, shell: true }); b.update(1 / 60); expect(b.shells[0]).toBe(1);
    }
    expect(field('raid').shells).toEqual([0, 0]);
  });
  test('박격포는 벽을 넘겨 쏘고 너무 가까운 곳에는 못 쏜다', () => {
    const b = field(); b.join('a', '나', 0, 5, 'mortar'); b.drill = true;
    const u = b.body(0)!; for (const x of b.units) if (x !== u) { x.alive = false; x.respawn = 1e9; }
    Object.assign(u, { x: 300, y: 500 }); b.f.walls = [{ id: 9, x: 500, y: 200, w: 14, h: 600, tall: true, kind: 'wall', hp: 0 }]; b.f.blobs = [];
    const e = b.units.find((x) => x.side === 1)!; Object.assign(e, { alive: true, still: true, x: 620, y: 500, hp: 100, respawn: 0 });
    let t = 0; for (; t < 30 && e.alive; t += 1 / 60) { act(b, { ax: 620, ay: 500, special: true }); b.update(1 / 60); }
    expect(e.alive).toBe(false); expect(u.hp).toBe(100); expect(b.humans[0].kills).toBe(1);
    const n = lobAt(u, u.x + 5, u.y), f = lobAt(u, u.x + 5000, u.y); expect([Math.round(n.x - u.x), Math.round(f.x - u.x)]).toEqual(LOB);
    u.special = 0; for (let i = 0; i < 60 * 10; i++) { act(b, {}); b.update(1 / 60); } expect(u.special).toBe(1);
  });
  test('박격포병 봇이 편마다 하나씩 있고 실제로 쏜다', () => {
    const b = field(); let shot = 0; expect([0, 1].map((s) => b.units.filter((u) => u.side === s && u.cls === 'mortar').length)).toEqual([1, 1]);
    while (!b.over && b.t < 120) { const k = b.nades.length; b.update(1 / 30); if (b.nades.length > k && b.nades.at(-1)!.lob) shot++; }
    expect(shot).toBeGreaterThan(4); expect(field('raid').units.some((u) => u.cls === 'mortar')).toBe(false);
  }, 60000);
  test('포격 횟수와 날아가는 박격포탄이 손님에게도 똑같이 보인다', () => {
    const b = field(), g = new Battle(b.s, structuredClone(b.f)), m = new Mirror(g, () => 0); b.join('a', '나', 0, 5, 'mortar'); b.drain();
    act(b, { ax: 800, ay: 500, shell: true, special: true }); b.body(0)!.spCd = 0; b.update(1 / 60);
    m.apply(JSON.parse(JSON.stringify(takeSnap(b))));
    expect(g.shells).toEqual(b.shells); expect(g.shellCd[0]).toBeGreaterThan(0); expect(g.incoming[0].gun).toBe(true);
    const a = b.nades.find((n) => n.lob)!, c = g.nades.find((n) => n.lob)!; expect(Math.abs(a.tx - c.tx) + Math.abs(a.ty - c.ty)).toBeLessThan(2); expect(g.body(0)!.cls).toBe('mortar'); expect(GUNS[g.body(0)!.cls].name).toBe('박격포병');
  });
});
