import { describe, expect, test } from 'vitest';
import { apply, capitalOf, findPath, hostile, newPlayer, newState, seatId, step, takeSeat, upgrade } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { MODES, ODD } from '../src/sim/modes';
import type { ModeId, ShapeId, Side, State } from '../src/sim/types';

const game = (seed: number, mode: ModeId = 'classic', shape: ShapeId = 'continent') => { const M = makeMap(seed, shape); return { M, S: newState(M, seed * 7, mode) }; };
const sit = (S: State, side: Side, lv: 'soldier' | 'S' | 'C' | 'D', idx: number) => {
  const p = newPlayer('me', '나', side);
  S.players.push(p);
  takeSeat(S, p, lv, idx);
  return p;
};

describe('모드', () => {
  for (const mode of MODES) for (const shape of mode.shapes) test(`${mode.name}, ${shape}: 시작 조건이 바르고 끝까지 진행된다`, () => {
    const wins = new Map<number, number>();
    for (let s = 1; s <= 8; s++) {
      const { M, S } = game(s * 6101, mode.id, shape);
      for (const p of M.provs) if (p.id) expect(findPath(S, M, 0, 0, p.id).length, p.name).toBeGreaterThan(0);
      expect(S.divs.length).toBe(mode.nations.reduce((a, n) => a + n.divs, 0));
      for (const d of S.divs) { expect(S.owner[d.loc]).toBe(d.side); expect(S.seats[d.seat]).toMatchObject({ side: d.side, level: 'D', idx: d.num - 1 }); }
      for (const i of mode.nations.keys()) expect(S.owner[capitalOf(M, i).id]).toBe(i);
      if (mode.id !== 'invasion' && !ODD.includes(shape)) { const n = mode.nations.map((_, i) => S.owner.filter((o) => o === i).length); expect(Math.max(...n)).toBe(Math.min(...n)); }
      while (S.winner === null) {
        step(S, M);
        for (const p of M.provs) { const t = new Set(S.divs.filter((d) => d.alive && d.loc === p.id).map((d) => S.team[d.side])); if (t.size > 1) throw new Error('적과 아군이 같은 지역에 있음'); }
        for (const b of S.battles) for (const a of b.atk) for (const d of b.def) if (!hostile(S, S.divs[a].side, S.divs[d].side)) throw new Error('동맹끼리 교전');
      }
      wins.set(S.winner, (wins.get(S.winner) ?? 0) + 1);
    }
    if (!ODD.includes(shape)) expect(Math.max(...wins.values())).toBeLessThan(8);
  }, 30000);
});

describe('전략', () => {
  test('예전 저장 파일을 불러와 이어갈 수 있다', () => {
    const { M, S } = game(9);
    const { players, mode, shape, team, names, out, endHour, ...rest } = JSON.parse(JSON.stringify(S));
    void [players, mode, shape, team, names, out, endHour];
    for (const d of rest.divs) { delete d.seat; delete d.cutUntil; }
    const old = { ...rest, v: 1, player: { ...newPlayer('x', '나', 0), div: 2 } };
    const up = upgrade(JSON.parse(JSON.stringify(old)))!;
    expect(up.divs.map((d) => d.seat)).toEqual(S.divs.map((d) => d.seat));
    S.players.push({ ...newPlayer('me', '나', 0), div: 2 }); // 봇은 사람이 있는 사단을 더 노리므로 양쪽에 똑같이 둔다.
    for (let i = 0; i < 300; i++) { step(up, M); step(S, M); }
    expect(up.owner).toEqual(S.owner);
    expect(upgrade({ v: 7 })).toBe(null);
  });
  test('어떤 시드든 모든 지역이 이어져 있고 양쪽 도시 점수가 같다', () => {
    for (let s = 1; s <= 80; s++) {
      const { M, S } = game(s * 991);
      expect(M.provs.length).toBeGreaterThanOrEqual(54);
      for (const p of M.provs) if (p.id) expect(findPath(S, M, 0, 0, p.id).length, `seed ${s} ${p.name}`).toBeGreaterThan(0);
      const vp = (h: number) => M.provs.filter((p) => p.home === h).reduce((a, p) => a + p.vp, 0);
      expect(vp(0)).toBe(vp(1));
    }
  });
  test('같은 시드면 결과가 같고, 저장했다 이어도 같다', () => {
    const a = game(5), b = game(5);
    for (let i = 0; i < 200; i++) step(a.S, a.M);
    for (let i = 0; i < 100; i++) step(b.S, b.M);
    const c = JSON.parse(JSON.stringify(b.S)) as State;
    for (let i = 0; i < 100; i++) step(c, b.M);
    expect(c).toEqual(a.S);
  });
  test('전쟁은 기한 안에 끝나고 한쪽으로 기울지 않는다', () => {
    const win = [0, 0];
    for (let s = 1; s <= 50; s++) {
      const { M, S } = game(s * 7919);
      while (S.winner === null) { step(S, M); for (const d of S.divs) if (d.alive && !(d.org >= 0 && d.org <= 100 && d.men > 0)) throw new Error(`사단 상태 이상: ${JSON.stringify(d)}`); }
      expect(S.hour).toBeLessThanOrEqual(S.endHour);
      if (S.winner >= 0) win[S.winner]++;
    }
    expect(Math.min(...win)).toBeGreaterThan(12);
  }, 30000);
  test('자리에 없는 권한은 쓸 수 없다', () => {
    const { M, S } = game(3);
    const d = seatId(S, 0, 'D', 0), c = seatId(S, 0, 'C', 0), s = seatId(S, 0, 'S', 0);
    expect(apply(S, M, d, { t: 'prod', prod: [1, 1, 1] }).ok).toBe(false);
    expect(apply(S, M, d, { t: 'move', div: 1, target: S.divs[0].loc }).ok).toBe(false);
    expect(apply(S, M, c, { t: 'order', div: 4, kind: 'hold', target: 0 }).ok).toBe(false);
    expect(apply(S, M, c, { t: 'order', div: 0, kind: 'hold', target: 0 }).ok).toBe(true);
    expect(apply(S, M, c, { t: 'move', div: 0, target: 0 }).ok).toBe(false);
    expect(apply(S, M, s, { t: 'order', div: 8, kind: 'hold', target: 0 }).ok).toBe(false);
  });
  test('사람이 앉은 사단은 봇이 움직이지 않고, 명령을 계속 어기면 강등된다', () => {
    const { M, S } = game(11);
    const p = sit(S, 0, 'D', 3);
    const d = S.divs[3], home = d.loc;
    while (S.winner === null && p.seat >= 0) {
      if (d.alive && d.loc === home) expect(d.moveTo).toBe(-1);
      d.order = { kind: 'attack', target: M.provs.find((q) => q.capital && q.home === 1)!.id, since: 0 };
      step(S, M);
    }
    expect(S.winner).toBe(null);
    expect(S.seats[seatId(S, 0, 'D', 3)].human).toBe(false);
    expect(p.seat).toBe(-1);
  });
  test('물러날 곳이 없는 사단은 항복했다가 수도에서 재편성된다', () => {
    const { M, S } = game(21);
    for (const s of S.seats) s.human = true; // 봇을 모두 멈춘다
    const d = S.divs[8], n = M.provs[d.loc].adj;
    for (const q of n) S.owner[q] = 0;
    d.org = 13;
    S.divs.filter((x) => x.side === 0).slice(0, 3).forEach((x, i) => { x.loc = n[i % n.length]; x.moveTo = d.loc; });
    for (const x of S.divs) if (x.side === 1 && x !== d) x.loc = M.provs.find((q) => q.capital && q.home === 1)!.id;
    for (let i = 0; i < 12 && d.alive; i++) step(S, M);
    expect(d.alive).toBe(false);
    for (const x of S.divs) x.moveTo = -1;
    for (let i = 0; i < 100; i++) step(S, M);
    expect(d.alive).toBe(true);
  });
});
