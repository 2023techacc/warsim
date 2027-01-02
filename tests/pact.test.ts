import { describe, expect, it } from 'vitest';
import { allyBattle, applyResult, battleSetup } from '../src/sim/bridge';
import { apply, divsOf, hostile, newPlayer, newState, ours, seatId, step, takeSeat } from '../src/sim/engine';
import { makeMap } from '../src/sim/map';
import { alliesOf, asksFor, pactWork } from '../src/sim/pact';
import type { CorpsNo } from '../src/sim/types';

const game = (seat = true) => {
  const M = makeMap(5, 'quad'), S = newState(M, 5, 'alliance', 1);
  if (seat) { const p = newPlayer('me', '나', 0); S.players.push(p); takeSeat(S, p, 'S', 0); }
  return { S, M, me: seatId(S, 0, 'S', 0), pal: seatId(S, 2, 'S', 0) };
};
/** 동맹 땅과 맞닿은 적 지역 */
const border = ({ S, M }: ReturnType<typeof game>) => M.provs.find((p) => !ours(S, p.id, 0) && p.adj.some((q) => S.owner[q] === 2))!.id;

describe('동맹', () => {
  it('함께 공격하자고 하면 봇이 군단 하나를 보낸다', () => {
    const g = game(), { S, M, me } = g, q = border(g);
    expect(alliesOf(S, 0)).toEqual([2]);
    expect(apply(S, M, me, { t: 'ask', to: 2, prov: q, kind: 'attack' }).ok).toBe(true);
    for (let h = 0; h < 4 && !S.pacts!.some((p) => p.on); h++) step(S, M);
    const p = S.pacts!.find((x) => x.by === 0)!;
    expect(p.on).toBe(true);
    expect(S.sides[2].obj[p.corps as CorpsNo]).toEqual({ target: q, stance: 'attack' });
    for (let h = 0; h < 14 && S.pacts!.includes(p); h++) { step(S, M); if (S.pacts!.includes(p)) expect(S.sides[2].obj[p.corps as CorpsNo]!.target).toBe(q); }
  });
  it('잘못된 부탁은 받지 않는다', () => {
    const g = game(), { S, M, me } = g, q = border(g), own = M.provs.find((p) => S.owner[p.id] === 0)!.id;
    expect(apply(S, M, me, { t: 'ask', to: 1, prov: q, kind: 'attack' }).ok).toBe(false);
    expect(apply(S, M, me, { t: 'ask', to: 0, prov: q, kind: 'attack' }).ok).toBe(false);
    expect(apply(S, M, me, { t: 'ask', to: 2, prov: own, kind: 'attack' }).ok).toBe(false);
    expect(apply(S, M, me, { t: 'ask', to: 2, prov: q, kind: 'defend' }).ok).toBe(false);
    expect(apply(S, M, me, { t: 'ask', to: 2, prov: q, kind: 'x' as never }).ok).toBe(false);
    expect(apply(S, M, seatId(S, 0, 'C', 0), { t: 'ask', to: 2, prov: q, kind: 'attack' }).ok).toBe(false);
    apply(S, M, me, { t: 'ask', to: 2, prov: q, kind: 'attack' });
    expect(apply(S, M, me, { t: 'ask', to: 2, prov: q, kind: 'attack' }).ok).toBe(false);
  });
  it('지친 동맹은 까닭을 말하며 거절하고, 물자를 받고 있으면 너그러워진다', () => {
    const run = (gift: boolean) => {
      const { S, M, me } = game(), tire = () => { for (const d of divsOf(S, 2)) d.org = 42; };
      if (gift) expect(apply(S, M, me, { t: 'aid', to: 2 }).ok).toBe(true);
      for (let h = 0; h < 7; h++) step(S, M);
      const q = M.provs.find((p) => S.owner[p.id] === 2 && p.adj.some((n) => !ours(S, n, 2)))!.id;
      S.pacts = []; expect(apply(S, M, me, { t: 'ask', to: 2, prov: q, kind: 'defend' }).ok).toBe(true); const id = S.pactId!;
      tire(); step(S, M); tire(); step(S, M);
      return { S, on: !!S.pacts!.find((p) => p.id === id)?.on };
    };
    const a = run(false), b = run(true);
    expect(a.on).toBe(false); expect(a.S.log.some((l) => l.kind === 'ally' && l.side === 0 && l.text.includes('지쳤'))).toBe(true);
    expect(b.on).toBe(true);
  });
  it('물자를 지원하면 생산의 4분의 1이 동맹에게 가고, 멈출 수 있다', () => {
    const made = (on: boolean) => {
      const { S, M, me } = game();
      for (const d of S.divs) Object.assign(d, { alive: false, rebuildAt: 1e9 }); // 보충으로 나가는 몫을 없앤다.
      for (const s of S.sides) s.stock = [0, 0, 0];
      if (on) apply(S, M, me, { t: 'aid', to: 2 });
      for (let h = 0; h < 6; h++) step(S, M);
      return S;
    };
    const a = made(false), b = made(true);
    for (const i of [0, 1, 2]) { expect(b.sides[0].stock[i]).toBeCloseTo(a.sides[0].stock[i] * 0.75); expect(b.sides[2].stock[i]).toBeCloseTo(a.sides[2].stock[i] + a.sides[0].stock[i] * 0.25); }
    const { S, M, me } = game();
    expect(apply(S, M, me, { t: 'aid', to: 1 }).ok).toBe(false); expect(apply(S, M, me, { t: 'aid', to: -1 }).ok).toBe(false);
    apply(S, M, me, { t: 'aid', to: 2 }); S.out[2] = true; for (let h = 0; h < 6; h++) step(S, M); expect(S.sides[0].aid).toBeUndefined();
  });
  it('받은 부탁에는 사람이 답하고, 군단을 돌리면 약속이 깨진다', () => {
    const g = game(), { S, M, me, pal } = g, q = border(g);
    apply(S, M, pal, { t: 'ask', to: 0, prov: q, kind: 'attack' });
    for (let h = 0; h < 6; h++) step(S, M);
    const a = asksFor(S, 0)[0]; expect(a).toBeTruthy();
    expect(apply(S, M, me, { t: 'answer', id: a.id, corps: 1 }).ok).toBe(true);
    expect(pactWork(S, 0, 1)).toBe(a); expect(S.sides[0].obj[1]).toEqual({ target: q, stance: 'attack' });
    apply(S, M, me, { t: 'objective', corps: 0, target: q, stance: 'attack' }); expect(pactWork(S, 0, 1)).toBe(a);
    expect(apply(S, M, me, { t: 'objective', corps: 1, target: M.provs.find((p) => p.home === 0)!.id, stance: 'defend' }).msg).toContain('깨졌습니다');
    expect(pactWork(S, 0, 1)).toBeUndefined(); expect(apply(S, M, me, { t: 'ask', to: 2, prov: q, kind: 'attack' }).ok).toBe(false);
    const b = game(); apply(b.S, b.M, b.pal, { t: 'ask', to: 0, prov: border(b), kind: 'attack' });
    for (let h = 0; h < 30; h++) step(b.S, b.M);
    expect(asksFor(b.S, 0).some((x) => x.id === 1)).toBe(false); // 답이 없으면 하루 뒤 사라진다.
  });
  it('봇끼리도 서로 부탁하고, 저장했다 불러와도 똑같이 흘러간다', () => {
    const { S, M } = game(false); let on = 0;
    const T = JSON.parse(JSON.stringify(S));
    for (let h = 0; h < 400 && S.winner === null; h++) { step(S, M); step(T, M); on = Math.max(on, ...(S.pacts ?? []).filter((p) => p.on).map((p) => p.id)); }
    expect(on).toBeGreaterThan(0); expect(T).toEqual(S);
    for (const p of S.pacts ?? []) expect(hostile(S, p.by, p.to)).toBe(false);
  });
  it('곁에서 싸우는 동맹을 도우러 갈 수 있고, 섞여 싸우면 분대마다 나라가 있다', () => {
    const { S, M } = game(false), p = newPlayer('me', '나', 0); S.players.push(p);
    let seen = false, mixed = false;
    for (let h = 0; h < 900 && S.winner === null && !(seen && mixed); h++) {
      step(S, M);
      for (const d of divsOf(S, 0)) {
        p.div = d.id; const b = allyBattle(S, M, p);
        if (!b || seen) continue;
        const t = battleSetup(S, M, b), side = t.sides.findIndex((s) => !hostile(S, s.nation, 0)); seen = true;
        const T = structuredClone(S); applyResult(T, M, t, { winner: side as 0, quit: false, losses: [9, 9], humans: [{ pid: 'me', side: side as 0, kills: 3, deaths: 0, captures: 0, quit: false, won: true }] });
        expect(T.players[0].wins).toBe(1); expect(T.players[0].merit).toBeGreaterThan(20);
      }
      for (const b of S.battles) for (const ids of [b.atk, b.def]) if (new Set(ids.map((i) => S.divs[i].side)).size > 1) {
        const t = battleSetup(S, M, b), s = t.sides.find((x) => x.short.includes('·'))!;
        expect(new Set(s.squads!.map((q) => q.nation)).size).toBe(2); mixed = true;
      }
    }
    expect([seen, mixed]).toEqual([true, true]);
  }, 30000);
  it('동맹이 없는 모드에는 부탁이 생기지 않는다', () => {
    const M = makeMap(3, 'continent'), S = newState(M, 3, 'classic', 1);
    for (let h = 0; h < 200; h++) step(S, M);
    expect(S.pacts).toBeUndefined();
  });
});
