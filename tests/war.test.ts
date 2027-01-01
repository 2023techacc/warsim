import { describe, expect, test } from 'vitest';
import { END_HOUR, apply, findPath, newState, seatId, step, takeSeat } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import type { Side, State } from '../src/sim/types';

const game = (seed: number) => { const M = makeMap(seed); return { M, S: newState(M, seed * 7) }; };
const sit = (S: State, side: Side, lv: 'soldier' | 'S' | 'C' | 'D', idx: number) => {
  S.player = { name: '나', side, seat: -1, div: side * 8, merit: 0, trust: 60, rank: 0, kills: 0, deaths: 0, battles: 0, wins: 0, raidAt: 0, battleAt: 0, offer: null, judgedAt: 0 };
  takeSeat(S, lv, idx);
  return S.player;
};

describe('전략', () => {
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
      expect(S.hour).toBeLessThanOrEqual(END_HOUR);
      if (S.winner >= 0) win[S.winner]++;
    }
    expect(Math.min(...win)).toBeGreaterThan(12);
  }, 30000);
  test('자리에 없는 권한은 쓸 수 없다', () => {
    const { M, S } = game(3);
    const d = seatId(0, 'D', 0), c = seatId(0, 'C', 0), s = seatId(0, 'S', 0);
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
    expect(S.seats[seatId(0, 'D', 3)].human).toBe(false);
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
