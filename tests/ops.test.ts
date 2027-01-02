import { expect, test } from 'vitest';
import { newPlayer, newState, ours, step, supplyNet, takeSeat, upgrade, vpOf } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import type { BotLevel, ModeId, ShapeId, State, WorldMap } from '../src/sim/types';

const start = (seed: number, lv: BotLevel, mode: ModeId = 'classic', shape: ShapeId = 'continent', side = 0): [State, WorldMap] => {
  const M = makeMap(seed, shape), S = newState(M, seed, mode, lv), p = newPlayer('me', '나', side);
  S.players.push(p); takeSeat(S, p, 'soldier', 0);
  return [S, M];
};
test('어려움의 상대만 작전을 짜고, 여러 종류를 섞어 쓴다', () => {
  const used = new Set<string>(); let n = 0, same = 0;
  for (let i = 0; i < 10; i++) {
    const [S, M] = start(i * 37 + 5, 2, 'classic', i % 2 ? 'isles' : 'continent', i % 2);
    while (S.winner === null) step(S, M);
    expect(S.sides[i % 2].ops).toBeUndefined();
    const ops = S.sides[1 - (i % 2)].ops!;
    for (const k of ops) used.add(k);
    for (let k = 1; k < ops.length; k++) { n++; if (ops[k] === ops[k - 1] && ops[k] !== 'counter') same++; }
  }
  expect(same / n).toBeLessThan(0.05); // 전멸 직전이라 쉬기만 하는 경우(counter)는 뺀다.
  expect([...used].sort()).toEqual(['break', 'capital', 'counter', 'feint', 'landing', 'pincer']);
  const [S, M] = start(5, 1); for (let h = 0; h < 200; h++) step(S, M);
  expect(S.sides.every((x) => !x.ops && !x.op)).toBe(true);
}, 60000);
test('작전 부대는 모인 뒤에 함께 치고, 양동은 미끼가 먼저 친다', () => {
  let feint = 0, all = 0;
  for (let i = 0; i < 6; i++) {
    const [S, M] = start(i * 91 + 3, 2);
    while (S.winner === null && S.hour < 400) {
      step(S, M);
      const op = S.sides[1].op;
      if (!op || S.hour % 3 !== 1 || op.k === 'counter') continue;
      all++;
      const main = op.wings.filter((w) => !w.bait).flatMap((w) => w.divs).map((x) => S.divs[x]).filter((d) => d.alive);
      if (!op.on) expect(main.every((d) => d.order?.kind !== 'attack')).toBe(true);
      const bait = op.wings.find((w) => w.bait);
      if (bait && !op.on && bait.divs.some((x) => S.divs[x].order?.kind === 'attack' && S.divs[x].order!.target === op.fake)) feint++;
      expect(op.wings.flatMap((w) => w.divs).length).toBe(new Set(op.wings.flatMap((w) => w.divs)).size);
    }
  }
  expect(all).toBeGreaterThan(50); expect(feint).toBeGreaterThan(0);
});
test('포위 작전이 노린 길목을 다 차지하면 안의 적은 정말 보급이 끊긴다', () => {
  let n = 0;
  for (let i = 0; i < 12; i++) {
    const [S, M] = start(i * 37 + 5, 2); let last: unknown = null;
    while (S.winner === null) {
      step(S, M);
      const op = S.sides[1].op;
      if (!op || op === last) continue;
      last = op; if (op.k !== 'pincer') continue;
      n++;
      const owner = S.owner.slice(); for (const w of op.wings) for (const q of w.path) owner[q] = 1;
      const net = supplyNet(S, M, 0, owner);
      expect(op.bag.length).toBeGreaterThan(0);
      for (const q of op.bag) { expect(net.has(q)).toBe(false); expect(ours(S, q, 1)).toBe(false); }
    }
  }
  expect(n).toBeGreaterThan(5);
});
test('정찰 보고는 우리 편에게만 오고, 저장했다 열어도 똑같이 이어진다', () => {
  const [S, M] = start(42, 2); for (let h = 0; h < 260; h++) step(S, M);
  const r = S.log.filter((l) => l.from === '정찰대');
  expect(r.length).toBeGreaterThan(0); expect(r.every((l) => l.side === 0 && l.prov >= 0 && !/undefined/.test(l.text))).toBe(true);
  const T = upgrade(JSON.parse(JSON.stringify(S)))!;
  for (let h = 0; h < 120; h++) { step(S, M); step(T, M); }
  expect(T).toEqual(JSON.parse(JSON.stringify(S)));
});
test('전쟁 도중 난이도를 낮추면 작전을 접는다', () => {
  const [S, M] = start(42, 2); for (let h = 0; h < 60; h++) step(S, M);
  expect(S.sides[1].op).toBeTruthy();
  S.level = 1; step(S, M); expect(S.sides[1].op).toBe(null);
  const n = S.sides[1].ops!.length; for (let h = 0; h < 100; h++) step(S, M);
  expect(S.sides[1].ops!.length).toBe(n); expect(vpOf(S, M, 1)).toBeGreaterThan(0);
});
