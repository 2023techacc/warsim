import { AIR_MAX, addMerit, battleOf, divLabel, divsAt, enemiesAt, log, retreat, seatOfDiv } from './engine';
import { rand } from './rng';
import { SIDE_SHORT, josa } from './text';
import type { Battle, Div, Side, State, WorldMap } from './types';
import type { TacResult, TacSetup, TacSideSetup } from '../tac/types';

/** 병사가 지금 들어갈 수 있는 전투 */
export function joinable(S: State): Battle | null {
  const p = S.player;
  if (!p || p.div < 0 || !S.divs[p.div].alive || S.hour < p.battleAt) return null;
  return battleOf(S, p.div) ?? null;
}
export function raidTargets(S: State, M: WorldMap): number[] {
  const p = S.player!;
  const d = S.divs[p.div];
  if (!d?.alive || S.hour < p.raidAt) return [];
  return M.provs[d.loc].adj.filter((n) => enemiesAt(S, n, p.side).length);
}

function sideSetup(S: State, ds: Div[], side: Side, raid: boolean, atk: boolean): TacSideSetup {
  const n = Math.max(1, ds.length);
  const sum = (f: (d: Div) => number) => ds.reduce((a, d) => a + f(d), 0);
  const org = sum((d) => d.org) / n, men = sum((d) => d.men), tanks = sum((d) => d.tanks);
  const cmd = sum((d) => seatOfDiv(S, d).skill) / n;
  return {
    label: ds.map(divLabel).join(', ') || '수비대',
    tickets: raid ? (atk ? 12 : 9) : Math.round(24 + Math.min(200, men) * 0.16 + org * 0.1),
    skill: Math.min(1, 0.2 + org / 190 + cmd * 0.25),
    tanks: raid ? 0 : Math.min(2, Math.round(tanks / 20)),
    strikes: raid ? 0 : Math.min(1, S.sides[side].air),
    ammo: ds.every((d) => d.supplied) ? 1 : 0.5,
  };
}

/** 전략 지도의 상태(사기, 참호, 전차, 보급, 지형)를 그대로 전투 조건으로 옮긴다. */
export function makeSetup(S: State, M: WorldMap, prov: number, raid: boolean): TacSetup {
  const p = S.player!;
  const b = battleOf(S, p.div);
  const atkSide: Side = raid ? p.side : b!.atkSide;
  const atk = raid ? [S.divs[p.div]] : b!.atk.map((i) => S.divs[i]);
  const def = divsAt(S, prov, (1 - atkSide) as Side);
  const sides: [TacSideSetup, TacSideSetup] = [sideSetup(S, atkSide === 0 ? atk : def, 0, raid, atkSide === 0), sideSetup(S, atkSide === 1 ? atk : def, 1, raid, atkSide === 1)];
  return {
    raid, seed: (S.seed * 31 + S.hour * 977 + prov) | 0, terrain: M.provs[prov].terrain, place: M.provs[prov].name, prov,
    playerSide: p.side, attacker: atkSide, sides, trench: Math.max(0, ...def.map((d) => d.dig)),
    rank: p.seat < 0 ? p.rank : 5, night: raid,
  };
}

export interface Report { title: string; lines: string[] }

/** 전투 결과를 전선에 반영한다. 진 쪽은 사기가 크게 꺾이고, 수비 쪽이 무너지면 바로 물러난다. */
export function applyResult(S: State, M: WorldMap, t: TacSetup, r: TacResult): Report {
  const p = S.player!;
  const me = p.side, foe = (1 - me) as Side;
  const lines: string[] = [];
  const b = t.raid ? null : S.battles.find((x) => x.prov === t.prov && x.atkSide === t.attacker) ?? null;
  const ours = t.raid ? [S.divs[p.div]] : (b ? (b.atkSide === me ? b.atk : b.def) : [p.div]).map((i) => S.divs[i]);
  const theirs = t.raid ? enemiesAt(S, t.prov, me) : (b ? (b.atkSide === me ? b.def : b.atk) : []).map((i) => S.divs[i]);
  const hit = (ds: Div[], org: number, lost: number) => ds.forEach((d) => {
    d.org = Math.max(0, d.org - org / Math.sqrt(ds.length)); d.men = Math.max(3, d.men - (lost * 0.16) / ds.length); d.lastFight = S.hour;
  });
  p.kills += r.kills; p.deaths += r.deaths; p.battles++;
  if (r.won) p.wins++;
  const scale = t.raid ? 0.45 : 1;
  const wl = r.quit ? 20 : 30;
  hit(r.won ? theirs : ours, wl * scale, r.losses[r.won ? foe : me]);
  hit(r.won ? ours : theirs, 7 * scale, r.losses[r.won ? me : foe]);
  if (t.raid && r.won) for (const d of theirs) d.dig = Math.max(0, d.dig - 0.4);
  if (t.raid) p.raidAt = S.hour + 18; else p.battleAt = S.hour + 10;

  const who = (won: boolean) => (won ? '적' : '아군');
  lines.push(`${who(r.won)} 사단의 조직력이 ${Math.round(wl * scale / Math.sqrt(Math.max(1, (r.won ? theirs : ours).length)))} 떨어졌습니다.`);
  // 전략 전투에 미치는 직접 효과: 진 쪽이 한계면 즉시 무너진다.
  if (b) {
    for (const d of r.won ? theirs : ours) {
      if (!d.alive || d.org >= 18) continue;
      const defending = b.def.includes(d.id);
      if (defending) { retreat(S, M, d, b); lines.push(d.alive ? `${SIDE_SHORT[d.side]} ${josa(divLabel(d), '이')} ${M.provs[t.prov].name}에서 물러났습니다.` : `${SIDE_SHORT[d.side]} ${josa(divLabel(d), '이')} 항복했습니다.`); }
      else { d.moveTo = -1; d.path = []; d.prog = 0; lines.push(`${SIDE_SHORT[d.side]} ${josa(divLabel(d), '이')} 공격을 포기했습니다.`); }
    }
    S.battles = S.battles.filter((x) => x.atk.some((i) => S.divs[i].alive && S.divs[i].moveTo === x.prov) && x.def.some((i) => S.divs[i].alive && S.divs[i].loc === x.prov));
  }
  const merit = r.kills * 2 + r.captures * 8 + (r.won ? (t.raid ? 12 : 25) : 3) - (r.quit ? 10 : 0);
  addMerit(S, merit);
  lines.push(`공훈 ${merit >= 0 ? '+' : ''}${merit}`);
  if (r.won && t.raid && rand(S) < 0.35 && S.sides[me].air < AIR_MAX) { S.sides[me].air++; lines.push('적 포대 위치를 알아내 폭격 기회를 얻었습니다.'); }
  log(S, { kind: 'career', side: me, prov: t.prov, text: `${p.name}, ${t.place} ${t.raid ? '야간 습격' : '전투'} ${r.won ? '승리' : r.quit ? '이탈' : '패배'}. 사살 ${r.kills}, 공훈 ${merit >= 0 ? '+' : ''}${merit}.` });
  return { title: r.won ? '승리' : r.quit ? '전장 이탈' : '패배', lines };
}
