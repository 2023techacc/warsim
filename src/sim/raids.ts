import { applyResult, raidSetup } from './bridge';
import { battleOf, clock, enemiesAt, radio, seatId, seatOfDiv, skillOf, turnOrder } from './engine';
import { seatLevel } from './platoon';
import { rand, range } from './rng';
import { josa } from './text';
import type { Div, Player, Raid, State, WorldMap } from './types';

/** 사람이 있는 사단에는 이만큼 먼저 알려 막으러 나갈 틈을 준다. */
export const WARN = 5;
/** 같은 사단을 다시 노리기까지, 그리고 한 나라가 다음 작전을 벌이기까지(쉬움부터 최강까지) */
const REST = 48, GAP = [84, 46, 26, 16], OFTEN = [0, 2, 1, 0.5];

/** 이 사람의 사단을 노리고 다가오는 적 */
export const incoming = (S: State, p: Player): Raid | undefined => (p.div < 0 ? undefined : S.raids?.find((x) => x.to === p.div));
const can = (S: State, M: WorldMap, a: Div, e: Div) =>
  a.alive && e.alive && M.provs[a.loc].adj.includes(e.loc) && !M.provs[e.loc].sea.includes(a.loc) && !battleOf(S, a.id) && !battleOf(S, e.id);

/** 봇 사단장의 야간 습격과 보급대 매복. 밤에는 습격, 낮에는 매복을 한다. */
export function runRaids(S: State, M: WorldMap) {
  if (S.lesson || S.rules?.raids === 0) return;
  if (S.raids?.length) {
    const due = S.raids.filter((x) => S.hour >= x.at);
    // 그사이 어느 쪽이든 자리를 떴거나 싸움이 붙었으면 없던 일이 된다.
    S.raids = S.raids.filter((x) => S.hour < x.at && can(S, M, S.divs[x.by], S.divs[x.to]));
    for (const x of due) if (can(S, M, S.divs[x.by], S.divs[x.to])) settle(S, M, x);
  }
  const t = clock(S.hour).hour, op = t >= 19 ? 'raid' : t >= 6 && t <= 16 ? 'ambush' : null;
  if (!op) return;
  for (const side of turnOrder(S)) {
    const sd = S.sides[side], lv = seatLevel(S, S.seats[seatId(S, side, 'S', 0)]), gap = GAP[lv] * OFTEN[S.rules?.raids ?? 2];
    if (S.out[side]) continue;
    sd.nextRaid ??= S.hour + Math.round(range(S, 0.4, 1) * gap);
    if (S.hour < sd.nextRaid) continue;
    const pairs = S.divs.filter((d) => d.alive && d.side === side && !seatOfDiv(S, d).human && d.supplied && d.org > 50 && d.moveTo < 0 && !battleOf(S, d.id))
      .flatMap((d) => M.provs[d.loc].adj.flatMap((q) => enemiesAt(S, q, side)).filter((e) => S.hour >= (e.raidRest ?? 0) && can(S, M, d, e) && (op === 'raid' || e.supplied)).map((e) => {
        // 곧 칠 곳을 먼저 흔든다. 쉬움은 아무 데나 고른다.
        const plan = S.divs.some((f) => f.alive && f.side === side && f.order?.kind === 'attack' && f.order.target === e.loc);
        return { d, e, s: (lv ? (op === 'raid' ? e.dig : e.org / 100) + (plan ? 1 : 0) + d.org / 200 : 0) + (S.players.some((p) => p.div === e.id) ? 0.8 : 0) + rand(S) };
      }));
    const c = pairs.sort((a, b) => b.s - a.s)[0];
    if (!c) continue;
    sd.nextRaid = S.hour + Math.round(range(S, 0.7, 1.3) * gap); c.e.raidRest = S.hour + REST;
    const x: Raid = { op, by: c.d.id, to: c.e.id, at: S.hour };
    if (!S.players.some((p) => p.div === c.e.id)) { settle(S, M, x); continue; }
    x.at += WARN; (S.raids ??= []).push(x);
    radio(S, c.e, op === 'raid' ? `적 습격대가 다가오고 있습니다. ${WARN}시간 안에 들이닥칩니다.` : `적이 보급로에 숨어들었습니다. ${WARN}시간 뒤 보급대가 지나갑니다.`);
  }
}

/** 사람이 막으러 나가지 않은 작전은 두 사단의 상태와 지휘관 능력으로 승패를 정한다. */
function settle(S: State, M: WorldMap, x: Raid) {
  const a = S.divs[x.by], e = S.divs[x.to], sk = (d: Div) => skillOf(S, seatOfDiv(S, d));
  const won = rand(S) < Math.max(0.2, Math.min(0.8, 0.5 + (sk(a) - sk(e)) * 0.35 + (a.org - e.org) / 300)), t = raidSetup(S, M, x), W = won ? t.attacker : 1 - t.attacker;
  applyResult(S, M, t, { winner: W as 0 | 1, quit: false, losses: W ? [16, 9] : [9, 16], humans: [] });
  const at = M.provs[e.loc].name;
  if (x.op === 'raid') {
    radio(S, a, won ? `${josa(at, '을')} 밤에 습격해 적 참호를 무너뜨렸습니다.` : `${at} 야간 습격이 막혔습니다.`, e.loc);
    radio(S, e, won ? '야간 습격을 당해 참호가 무너졌습니다.' : '적의 야간 습격을 물리쳤습니다.');
  } else {
    radio(S, a, won ? `${at}의 적 보급대를 습격했습니다. 적 보급이 잠시 끊깁니다.` : `${at} 보급대 매복이 들켜 물러났습니다.`, e.loc);
    if (!won) radio(S, e, '보급대를 노린 적의 매복을 물리쳤습니다.'); // 당했을 때는 보급 쪽에서 알린다.
  }
}
