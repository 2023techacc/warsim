import { apply, atkPower, capitalOf, divsOf, foeDefense, hostile, log, ours, seatId, seatOfDiv, short, skillOf, visibleSet, type Result } from './engine';
import { josa } from './text';
import type { CorpsNo, Pact, Seat, Side, State, WorldMap } from './types';

/**
 * 동맹 사령부끼리 부탁하고 돕는 일. 받아들인 나라는 군단 하나를 약속한 곳에 보내고, 이루거나 기한이 지나면 풀린다.
 * 봇은 형편이 되면 받아들이고, 거절할 때는 까닭을 말한다. 사람이 받은 부탁은 사람이 정한다.
 */
export const LASTS = 96, WAITS = 24, AID = 0.25;
const THANKS = 72, REST = 60;
const no = (msg: string): Result => ({ ok: false, msg }), yes = (msg = ''): Result => ({ ok: true, msg });
export const alliesOf = (S: State, side: Side) => S.names.map((_, i) => i).filter((i) => i !== side && !S.out[i] && !hostile(S, i, side));
/** 이 군단이 동맹을 돕고 있으면 그 약속 */
export const pactWork = (S: State, side: Side, c: CorpsNo) => S.pacts?.find((p) => p.on && p.to === side && p.corps === c);
export const asksFor = (S: State, side: Side) => (S.pacts ?? []).filter((p) => !p.on && p.to === side);
const head = (S: State, side: Side) => S.seats[seatId(S, side, 'S', 0)];
const tell = (S: State, to: Side, by: Side, text: string, prov = -1) => log(S, { kind: 'ally', side: to, from: `${short(S, by)} 총사령관 ${head(S, by).name}`, prov, text });
/** 수도 옆에 우리보다 센 적이 와 있는지 */
function danger(S: State, M: WorldMap, side: Side, prov: number) {
  const near = [prov, ...M.provs[prov].adj];
  let foe = 0, own = 0;
  for (const d of S.divs) if (d.alive && near.includes(d.loc)) { const w = atkPower(d, M.provs[prov], 0.5); if (hostile(S, d.side, side)) foe += w; else own += w; }
  return foe > 0 && foe > own * 1.4;
}
export function cantAsk(S: State, M: WorldMap, side: Side, to: Side, prov: number, kind: Pact['kind']): string {
  if (!alliesOf(S, side).includes(to)) return '동맹이 아닙니다.';
  if (kind !== 'attack' && kind !== 'defend') return '그런 부탁은 할 수 없습니다.';
  if ((kind === 'attack') === ours(S, prov, side)) return kind === 'attack' ? '이미 우리 편 땅입니다.' : '적의 땅입니다.';
  if (S.pacts?.some((p) => p.by === side && p.to === to)) return '이미 부탁해 둔 일이 있습니다.';
  const at = S.sides[side].askAt?.[to] ?? 0;
  return S.hour < at ? `${short(S, to)}에는 ${at - S.hour}시간 뒤 다시 부탁할 수 있습니다.` : '';
}
export function ask(S: State, M: WorldMap, me: Seat, to: Side, prov: number, kind: Pact['kind']): Result {
  const why = cantAsk(S, M, me.side, to, prov, kind);
  if (why) return no(why);
  S.pactId = (S.pactId ?? 0) + 1;
  (S.pacts ??= []).push({ id: S.pactId, by: me.side, to, prov, kind, at: S.hour, until: S.hour + WAITS, on: false, corps: -1 });
  (S.sides[me.side].askAt ??= {})[to] = S.hour + 24;
  tell(S, to, me.side, kind === 'attack' ? `${josa(M.provs[prov].name, '을')} 함께 칩시다. 군단 하나를 보내 주시오.` : `${josa(M.provs[prov].name, '이')} 위태롭소. 군단 하나를 보내 함께 지켜 주시오.`, prov);
  return yes(`${short(S, to)}에 부탁을 보냈습니다.`);
}
export function answer(S: State, M: WorldMap, me: Seat, id: number, corps: CorpsNo | -1, why = ''): Result {
  const p = S.pacts?.find((x) => x.id === id && !x.on && x.to === me.side);
  if (!p) return no('이미 지난 부탁입니다.');
  const at = M.provs[p.prov].name;
  if (corps !== 0 && corps !== 1) { S.pacts = S.pacts!.filter((x) => x !== p); tell(S, p.by, me.side, why || '지금은 도울 형편이 아니오.', p.prov); return yes('부탁을 거절했습니다.'); }
  if (S.pacts!.some((x) => x.on && x.to === me.side && x.corps === corps)) return no('그 군단은 이미 동맹을 돕고 있습니다.');
  const r = apply(S, M, me.id, { t: 'objective', corps, target: p.prov, stance: p.kind });
  if (!r.ok) return r;
  Object.assign(p, { on: true, corps, until: S.hour + LASTS });
  tell(S, p.by, me.side, `${corps + 1}군단을 보내겠소. ${p.kind === 'attack' ? `${at}에서 만납시다.` : `${josa(at, '은')} 함께 지킵시다.`}`, p.prov);
  return yes(`${corps + 1}군단이 ${josa(short(S, p.by), '을')} 도우러 갑니다.`);
}
/** 돕기로 한 군단을 딴 데로 돌리면 약속이 깨지고, 그 동맹은 한동안 부탁을 듣지 않는다. */
export function leavePact(S: State, me: Seat, c: CorpsNo, target: number): string {
  const p = pactWork(S, me.side, c);
  if (!p || p.prov === target) return '';
  S.pacts = S.pacts!.filter((x) => x !== p);
  (S.sides[me.side].askAt ??= {})[p.by] = S.hour + 48; delete S.sides[me.side].thanks?.[p.by]; delete S.sides[p.by].thanks?.[me.side];
  tell(S, me.side, p.by, '군단을 돌렸다고 들었소. 약속과 다르지 않소.', p.prov);
  return ` ${short(S, p.by)}에 한 약속은 깨졌습니다.`;
}
/** 생산의 일부를 동맹에게 계속 보낸다. 받는 나라는 그동안 부탁을 더 잘 들어준다. to가 -1이면 멈춘다. */
export function aid(S: State, me: Seat, to: Side | -1): Result {
  const a = S.sides[me.side], old = a.aid;
  if (to === -1) { if (old === undefined) return no('보내고 있는 물자가 없습니다.'); delete a.aid; tell(S, old, me.side, '물자를 더 보내기 어렵게 됐소.'); return yes('물자 지원을 멈췄습니다.'); }
  if (!alliesOf(S, me.side).includes(to)) return no('동맹이 아닙니다.');
  if (old === to) return yes();
  a.aid = to; tell(S, to, me.side, '우리 공장에서 나오는 물자를 나눠 보내겠소.');
  return yes(`생산의 ${AID * 100}%를 ${short(S, to)}에 보냅니다.`);
}
/** 생산할 때마다 부른다. 내게 남는 몫을 돌려준다. */
export function share(S: State, side: Side, made: number[]): number[] {
  const to = S.sides[side].aid;
  if (to === undefined) return made;
  if (!alliesOf(S, side).includes(to)) { delete S.sides[side].aid; return made; }
  const b = S.sides[to];
  made.forEach((v, i) => { b.stock[i] = Math.min(60, b.stock[i] + v * AID); });
  (b.thanks ??= {})[side] = Math.max(b.thanks[side] ?? 0, S.hour + 12);
  return made.map((v) => v * (1 - AID));
}

/** 봇 사령부가 보낼 군단. 못 도우면 까닭 */
function weigh(S: State, M: WorldMap, side: Side, p: Pact): CorpsNo | string {
  const warm = S.hour < (S.sides[side].thanks?.[p.by] ?? 0), cap = capitalOf(M, side).id, at = M.provs[p.prov];
  if (p.prov !== cap && danger(S, M, side, cap)) return '우리 수도가 위험해 병력을 뺄 수 없소.';
  if (S.pacts!.some((x) => x.on && x.to === side)) return '이미 다른 곳을 돕고 있소.';
  const far = hops(M, p.prov);
  const pick = ([0, 1] as CorpsNo[]).map((c) => {
    const ds = divsOf(S, side).filter((d) => d.alive && d.corps === c), n = Math.max(1, ds.length);
    return { c, n: ds.length, org: ds.reduce((a, d) => a + d.org, 0) / n, far: ds.reduce((a, d) => a + far[d.loc], 0) / n, pow: ds.reduce((a, d) => a + atkPower(d, at, skillOf(S, seatOfDiv(S, d))), 0) };
  }).filter((x) => x.n).sort((a, b) => a.far - a.org / 25 - (b.far - b.org / 25));
  const c = pick[0];
  if (!c || c.far > (warm ? 8 : 6)) return '우리 군단이 닿기에는 너무 머오.';
  if (c.org < (warm ? 32 : 48)) return '병사들이 지쳤소. 며칠 쉬게 한 뒤에 다시 말해 주시오.';
  if (p.kind === 'attack' && visibleSet(S, M, side).has(p.prov) && c.pow < foeDefense(S, M, p.prov, side) * (warm ? 0.35 : 0.5)) return '적이 너무 강하오. 포격이나 폭격으로 먼저 흔들어 주시오.';
  return c.c;
}
function hops(M: WorldMap, from: number): number[] {
  const d = M.provs.map(() => 99), q = [from];
  d[from] = 0;
  for (let i = 0; i < q.length; i++) for (const n of M.provs[q[i]].adj) if (d[n] === 99) { d[n] = d[q[i]] + 1; q.push(n); }
  return d;
}
/** 한 시간마다: 약속을 정리하고, 봇이 답하고, 봇이 부탁한다. */
export function runPacts(S: State, M: WorldMap) {
  if (S.lesson || new Set(S.team).size === S.team.length) return;
  for (const p of S.pacts ?? []) {
    const at = M.provs[p.prov].name, mine = ours(S, p.prov, p.by), drop = () => { S.pacts = S.pacts!.filter((x) => x !== p); };
    if (S.out[p.by] || S.out[p.to]) drop();
    else if (mine === (p.kind === 'attack')) {
      if (p.on && mine) { (S.sides[p.by].thanks ??= {})[p.to] = S.hour + THANKS; for (const s of [p.by, p.to]) tell(S, s, s === p.by ? p.to : p.by, `함께 싸워 ${josa(at, '을')} 빼앗았소!`, p.prov); } else if (p.on) tell(S, p.by, p.to, `${josa(at, '을')} 지키지 못했소. 미안하오.`, p.prov);
      drop();
    } else if (S.hour >= p.until) {
      if (!p.on) tell(S, p.by, p.to, '답할 겨를이 없었소.', p.prov); else tell(S, p.by, p.to, p.kind === 'attack' ? `${at} 공격은 여기서 멈추겠소.` : `${josa(at, '은')} 이제 괜찮아 보이오. 군단을 돌리겠소.`, p.prov);
      drop();
    } else if (p.on && !head(S, p.to).human && p.prov !== capitalOf(M, p.to).id && S.hour % 6 === 0 && danger(S, M, p.to, capitalOf(M, p.to).id)) { tell(S, p.by, p.to, '우리 수도가 위험하오. 군단을 불러들이겠소.', p.prov); drop(); }
    else if (!p.on && !head(S, p.to).human && S.hour >= p.at + 2) { const c = weigh(S, M, p.to, p); if (typeof c === 'string') answer(S, M, head(S, p.to), p.id, -1, c); else answer(S, M, head(S, p.to), p.id, c); }
  }
  if (S.hour % 6 !== 3) return;
  for (const side of S.names.keys()) {
    const me = head(S, side), sd = S.sides[side];
    if (S.out[side] || me.human || S.hour < (sd.begAt ?? 24) || S.pacts?.some((p) => p.by === side)) continue;
    const pals = alliesOf(S, side).filter((a) => !S.pacts?.some((p) => p.to === a));
    if (!pals.length) continue;
    const weak = M.provs.filter((p) => p.vp && S.owner[p.id] === side && danger(S, M, side, p.id)).sort((a, b) => b.vp - a.vp || a.id - b.id)[0];
    const seen = visibleSet(S, M, side);
    // 동맹 전선과 맞닿은 공격 목표만 함께 치자고 한다.
    const goal = weak ? null : sd.obj.find((o) => o?.stance === 'attack' && !ours(S, o.target, side) && seen.has(o.target));
    const at = weak?.id ?? goal?.target;
    if (at === undefined) continue;
    const far = hops(M, at), near = (a: Side) => Math.min(99, ...divsOf(S, a).filter((d) => d.alive).map((d) => far[d.loc]));
    const to = pals.filter((a) => !cantAsk(S, M, side, a, at, weak ? 'defend' : 'attack') && near(a) <= (weak ? 5 : 3)).sort((a, b) => near(a) - near(b) || a - b)[0];
    if (to === undefined) continue;
    ask(S, M, me, to, at, weak ? 'defend' : 'attack'); sd.begAt = S.hour + REST;
  }
}
/** 지금 형편을 한 줄로 */
export function allyState(S: State, M: WorldMap, side: Side) {
  const ds = divsOf(S, side).filter((d) => d.alive), cap = capitalOf(M, side);
  return { n: ds.length, org: ds.reduce((a, d) => a + d.org, 0) / Math.max(1, ds.length), danger: danger(S, M, side, cap.id) };
}
