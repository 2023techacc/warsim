import { PROMOTE_AT, RANKS, RANK_AT, battleOf, cantShell, clock, divLabel, divsOf, enemiesAt, factories, friendsAt, hostile, ours, playerLevel, seatId, seatOfDiv, short, visibleSet, vpOf } from '../sim/engine';
import { allyBattle, OPS, joinable, kindOf, raidTargets, type Report } from '../sim/bridge';
import { LEVELS, modeOf } from '../sim/modes';
import { allyState, alliesOf, asksFor, cantAsk, pactWork } from '../sim/pact';
import { incoming } from '../sim/raids';
import { OPS_NAME } from '../sim/ops';
import { airMax, capOf, tplOf } from '../sim/rules';
import { TERRAIN_NAME, esc, josa } from '../sim/text';
import type { Battle, BotLevel, Cmd, CorpsNo, Div, Player, State } from '../sim/types';
import { KINDS } from '../tac/types';
import { codexOpen, openCodex } from './codex';
import { MapView, fightNote } from './mapView';
import { roleName } from './setup';
import type { Act, Role, Session } from './session';
import { briefing, goalBox } from './campaign';
import { app, cx, fresh, press, put, typing, type Screen } from './shell';

const bar = (label: string, v: number, c: string, note = '') => `<div class="bar"><span>${label}</span><i><b class="${c}" style="width:${Math.max(0, Math.min(100, v)).toFixed(0)}%"></b></i><em>${note || Math.round(v)}</em></div>`;
const opened = new Set<number>();
export interface WarScreen extends Screen { report(r: Report | null): void; modal(): boolean }

export function warScreen(ses: Session, exit: (to?: string) => void, intro: boolean): WarScreen {
  cx.view?.destroy(); fresh();
  let tab: 'cmd' | 'log' = 'cmd', report: Report | null = null, menu = false, help = intro, toastT = 0, lastSpeed = 1, seen = '', readIntel = -1, /** 관전할 때 보는 나라. -1이면 전체 */ eye = -1, tour = 0;
  const multi = ses.multi, lesson = ses.lesson;
  app.innerHTML = `<main class="war">
    <header class="top"><div class="date"></div><div class="speed" role="group" aria-label="시간 속도"></div><div class="score"></div><button data-k="menu">메뉴</button></header>
    <section class="map"><canvas aria-label="전선 지도"></canvas><div class="${ses.lesson ? 'coach' : 'live'}"></div><div class="zoom"><button data-k="in" aria-label="확대">+</button><button data-k="out" aria-label="축소">−</button><button class="home" data-k="home">내 부대</button></div><p class="toast" role="status"></p><div class="act"></div></section>
    <aside><nav><button data-tab="cmd">지휘</button><button data-tab="log">무전</button></nav><div class="panel"></div>${multi ? '<form class="talk"><input name="talk" maxlength="120" placeholder="할 말" aria-label="할 말" autocomplete="off"><button>보내기</button></form>' : ''}</aside>
    <div class="modal" hidden></div></main>`;
  const view = cx.view = new MapView(app.querySelector('canvas')!, ses.M!, true), M = ses.M!;
  const st = () => ses.S!, me = (): Player | undefined => { const p = ses.meP; return p && (p.seat >= 0 || p.div >= 0) ? p : undefined; };
  const spy = () => !!ses.meP?.watch;
  const homeProv = (p: Player) => {
    const S = st(), d = p.div >= 0 ? S.divs[p.div] : S.divs.find((x) => x.side === p.side && x.alive && (playerLevel(S, p) !== 'C' || x.corps === S.seats[p.seat].idx));
    return d?.loc ?? 0;
  };
  if (innerWidth < 900 && me()) view.focus(homeProv(me()!));
  const toast = (m: string) => { const el = app.querySelector('.toast'); if (el) { el.textContent = m; toastT = 4; } };
  const act = (a: Act) => ses.act(a);

  view.onTap = (prov, div) => {
    const S = st(), p = me(), d = S.divs[div];
    if (p && playerLevel(S, p) === 'C' && d && d.side === p.side && d.corps === S.seats[p.seat].idx) {
      if (view.picked.has(d.id)) view.picked.delete(d.id); else view.picked.add(d.id);
      view.sel = -1;
    } else view.sel = prov === view.sel ? -1 : prov;
    refresh();
  };

  // ───────── 조각 ─────────
  const who = (S: State, d: Div) => {
    const s = seatOfDiv(S, d);
    if (s.human) return `${esc(s.name)} (${me()?.seat === s.id ? '나' : '사람'})`;
    const t = [s.aggr > 0.68 ? '저돌적' : s.aggr < 0.32 ? '신중함' : '', s.loyal < 0.45 ? '독단적' : s.loyal > 0.78 ? '충직함' : '', s.skill > 0.75 ? '유능함' : s.skill < 0.35 ? '서투름' : ''].filter(Boolean);
    return `${esc(s.name)}${t.length ? `, ${t.join(', ')}` : ''}`;
  };
  const divCard = (S: State, d: Div, extra = '') => {
    if (!d.alive) return `<article class="div off"><h3>${divLabel(d)}</h3><p>재편성 중. ${Math.ceil((d.rebuildAt - S.hour) / 24)}일 뒤 복귀합니다.</p></article>`;
    return `<article class="div${view.picked.has(d.id) ? ' on' : ''}"><h3>${divLabel(d)} <small>${M.provs[d.loc].name}, ${fightNote(S, d)}</small></h3>
      <p class="who">${who(S, d)}</p>${bar('조직력', d.org, 'org')}${bar('병력', (d.men / capOf(S, d)[0]) * 100, 'men')}
      <p class="kit">${S.rules ? `보병 ${tplOf(S, d).inf}, 전차 ${tplOf(S, d).arm}, 포병 ${tplOf(S, d).art}대대 · ` : ''}전차 ${Math.round(d.tanks)} · 포 ${Math.round(d.guns)} · 참호 ${Math.round(d.dig * 100)}%${d.supplied ? '' : ' · <strong class="bad">보급 끊김</strong>'}</p>
      <p class="ord">${d.order ? `명령: ${M.provs[d.order.target].name} ${d.order.kind === 'attack' ? '공격' : '방어'}` : '받은 명령 없음'}</p>${d.excuse ? `<q>${d.excuse}</q>` : ''}${extra}</article>`;
  };
  const battleBox = (S: State, p: Player) => {
    const b = joinable(S, p), pal = b ? null : allyBattle(S, M, p);
    if (pal && !ses.live) return `<div class="call"><h3>${M.provs[pal.prov].name}, 동맹이 ${!hostile(S, pal.atkSide, p.side) ? '공격' : '방어'} 중</h3><p>바로 곁에서 동맹이 싸우고 있습니다. 도우러 가서 이기면 적의 조직력을 크게 깎습니다.</p><button class="go" data-k="fight">동맹 도우러 가기</button></div>`;
    if (!b || ses.live) return '';
    return `<div class="call"><h3>${M.provs[b.prov].name} ${KINDS[kindOf(S, M, b)].name}, ${!hostile(S, b.atkSide, p.side) ? '공격' : '방어'} 중</h3><p>직접 이기면 적 사단의 조직력을 크게 깎습니다.</p><button class="go" data-k="fight">전투 참가</button></div>`;
  };
  /** 동맹이 총사령관에게 보낸 부탁. 놓치지 않게 맨 위에 둔다. */
  const asked = (S: State, side: number) => {
    const busy = (c: CorpsNo) => !!pactWork(S, side, c);
    return asksFor(S, side).map((a) => `<div class="call"><h3>${short(S, a.by)}의 부탁</h3><p>${josa(M.provs[a.prov].name, '을')} ${a.kind === 'attack' ? '함께 공격하자고' : '함께 지켜 달라고'} 합니다. ${a.until - S.hour}시간 안에 답해야 합니다.</p><div class="row">${([0, 1] as CorpsNo[]).map((c) => `<button class="go" data-answer="${a.id},${c}"${busy(c) ? ' disabled' : ''}>${c + 1}군단 보내기</button>`).join('')}<button data-go="${a.prov}">위치 보기</button><button data-answer="${a.id},-1">거절</button></div></div>`).join('');
  };
  /** 총사령관이 보는 동맹의 형편과 약속 */
  const pals = (S: State, side: number) => {
    const ids = alliesOf(S, side);
    if (!ids.length) return '';
    return `<h3 class="sec">동맹</h3>${ids.map((i) => {
      const st = allyState(S, M, i), q = (S.pacts ?? []).filter((x) => (x.by === side && x.to === i) || (x.on && x.to === side && x.by === i));
      return `<article class="div"><h3><span class="n${i}">${S.names[i].short}</span> <small>사단 ${st.n}개, 조직력 ${Math.round(st.org)}${st.danger ? ', <strong class="bad">수도 위험</strong>' : ''}</small></h3>${q.map((x) => `<p class="ord">${M.provs[x.prov].name} ${x.kind === 'attack' ? '공동 공격' : '공동 방어'}: ${!x.on ? '답을 기다리는 중' : `${x.to === side ? '우리' : short(S, x.to)} ${(x.corps as number) + 1}군단이 가는 중, ${x.until - S.hour}시간 남음`}</p>`).join('') || '<p class="ord">함께 하는 작전 없음</p>'}<div class="row"><button data-aid="${S.sides[side].aid === i ? -1 : i}">${S.sides[side].aid === i ? '물자 지원 멈추기' : '물자 지원하기'}</button></div></article>`;
    }).join('')}<p class="note">지도에서 지역을 누르면 동맹에게 함께 치거나 지켜 달라고 부탁할 수 있습니다. 물자를 지원하면 생산의 25%가 그 동맹에게 가고, 받는 동안 부탁을 더 잘 들어줍니다.</p>`;
  };
  const promo = (p: Player) => {
    if (!p.offer) return '';
    const n = roleName(p.offer);
    return `<div class="call"><h3>${n} 승진 제안</h3><p>그동안의 공훈을 인정받았습니다. 받아들이면 봇이 맡던 자리를 넘겨받습니다.</p><div class="row"><button class="go" data-k="promote">${n} 맡기</button><button data-k="stay">지금 자리에 남기</button></div></div>`;
  };
  const opsBox = (S: State, p: Player) => {
    const to = raidTargets(S, M, p), off = ses.live ? ' disabled' : '';
    if (!to.length) return `<p class="note">${battleOf(S, p.div) ? '사단이 교전 중이라 작전에 자원할 수 없습니다.' : p.raidAt > S.hour ? `작전은 ${p.raidAt - S.hour}시간 뒤 다시 자원할 수 있습니다.` : '맞닿은 적이 없어 자원할 작전이 없습니다.'}</p>`;
    return `<h3 class="sec">자원 작전</h3><div class="stack">${to.map((r) => `<div class="ops"><b>${M.provs[r].name}</b><div class="chips fit"><button data-op="raid" data-prov="${r}"${off}>${OPS.raid.name}</button><button data-op="ambush" data-prov="${r}"${off}>${OPS.ambush.name}</button></div></div>`).join('')}</div>
      <p class="note">${OPS.raid.name}: ${OPS.raid.gain} 매복: ${OPS.ambush.gain}</p>`;
  };
  /** 앉을 수 있는 자리 전부 */
  const seatList = (S: State, sides: number[]) => `<select data-sel="seat" aria-label="자리">${sides.map((i) => {
    const ds = divsOf(S, i), human = (lv: 'S' | 'C' | 'D', n: number) => S.seats[seatId(S, i, lv, n)]?.human;
    const o = (r: Role, n: number, t: string, off = false) => `<option value="${i},${r},${n}"${off ? ' disabled' : ''}>${t}${off ? ' (사람이 맡음)' : ''}</option>`;
    return `<optgroup label="${S.names[i].name}">${o('S', 0, '총사령관', human('S', 0))}${[0, 1].map((n) => o('C', n, `${n + 1}군단장`, human('C', n))).join('')}${ds.map((d, n) => o('D', n, `${divLabel(d)}장`, human('D', n))).join('')}${ds.map((d, n) => o('soldier', n, `${divLabel(d)} 병사`)).join('')}</optgroup>`;
  }).join('')}</select>`;

  // ───────── 관전 ─────────
  const foeNames = (S: State, b: Battle) => [...new Set(b.def.map((i) => short(S, S.divs[i].side)))].join(', ');
  const edge = (b: Battle) => (b.ratio > 1.12 ? '공격 쪽이 우세' : b.ratio < 0.88 ? '방어 쪽이 우세' : '팽팽함');
  /** 직접 보기 단추. 싸우는 사람이 있는 판에서는 그 사람이 들어간 전투만 볼 수 있다. */
  const seeBtn = (b: Battle) => (ses.idle && !ses.live ? `<button class="go" data-see="${b.prov},${b.atkSide}">직접 보기</button>` : '');
  const watchPanel = (S: State): string => {
    const live = S.names.map((_, i) => i).filter((i) => !S.out[i]);
    if (eye >= 0 && S.out[eye]) eye = -1;
    const vis = eye < 0 ? null : visibleSet(S, M, eye), fights = S.battles.filter((b) => !vis || vis.has(b.prov));
    return `<h2>관전 중</h2><div class="chips fit">${[-1, ...live].map((i) => `<button${i < 0 ? '' : ` class="n${i}"`} data-eye="${i}" ${press(eye === i)}>${i < 0 ? '전체' : S.names[i].short}</button>`).join('')}</div>
      <p class="note">${eye < 0 ? '모든 나라가 보입니다.' : `${S.names[eye].short}에게 보이는 만큼만 보입니다.`}</p>
      <h3 class="sec">벌어지는 전투 <small>${fights.length}곳</small></h3>${fights.map((b) => `<article class="div"><h3>${M.provs[b.prov].name} <small>${edge(b)}</small></h3><p class="ord"><span class="n${b.atkSide}">${short(S, b.atkSide)}</span>의 공격, ${foeNames(S, b)}의 방어</p><div class="row">${seeBtn(b)}<button data-go="${b.prov}">위치 보기</button></div></article>`).join('') || '<p class="note">지금은 전투가 없습니다.</p>'}
      ${fights.length ? `<p class="note">${ses.idle ? '직접 보면 봇들이 전장에서 싸우고, 그 결과가 전쟁에 반영됩니다.' : '자리에 앉은 사람이 있으면 그 사람이 들어간 전투만 볼 수 있습니다.'}</p>` : ''}
      <h3 class="sec">나라</h3>${live.filter((i) => eye < 0 || i === eye).map((i) => {
        const sd = S.sides[i], ds = divsOf(S, i), up = ds.filter((d) => d.alive), key = -1 - i;
        return `<details class="mini" data-d="${key}"${opened.has(key) ? ' open' : ''}><summary><span class="n${i}">${S.names[i].short}</span> <small>사단 ${up.length}개, 공장 ${factories(S, M, i)}곳</small><i><b style="width:${Math.round(up.reduce((a, d) => a + d.org, 0) / Math.max(1, up.length))}%"></b></i></summary>
          <p class="kit">생산: 보병 ${sd.prod[0]}%, 전차 ${sd.prod[1]}%, 포 ${sd.prod[2]}% · 폭격기 ${sd.air}/${airMax(S, i)}</p><p class="kit">재고: 보병 장비 ${Math.round(sd.stock[0])} · 전차 ${Math.round(sd.stock[1])} · 포 ${Math.round(sd.stock[2])}</p>
          ${([0, 1] as CorpsNo[]).map((c) => { const o = sd.obj[c], cs = S.seats[seatId(S, i, 'C', c)]; return `<h3 class="sec">${c + 1}군단 <small>${esc(cs.name)}${cs.human ? ' (사람)' : ''}</small></h3><p class="ord">${o ? `${M.provs[o.target].name} ${o.stance === 'attack' ? '점령' : '사수'}` : '목표 없음'}</p>${ds.filter((d) => d.corps === c).map((d) => divCard(S, d)).join('')}`; }).join('')}</details>`;
      }).join('')}
      <h3 class="sec">자리 맡기</h3><p class="note">보고 있다가 봇이 맡은 자리를 넘겨받을 수 있습니다.</p><div class="stack">${seatList(S, live)}<button data-k="sit">이 자리 맡기</button></div>`;
  };
  /** 관전하다 누른 지역의 형편 */
  const watchBar = (S: State, q: number): string => {
    const a = M.provs[q], b = S.battles.find((x) => x.prov === q), ds = S.divs.filter((d) => d.alive && d.loc === q);
    if (eye >= 0 && !visibleSet(S, M, eye).has(q)) return `<div><p><strong>${a.name}</strong> ${S.names[eye].short}에게는 보이지 않는 곳입니다.</p><div class="row"><button data-k="close">닫기</button></div></div>`;
    return `<div><p><strong>${a.name}</strong> ${S.owner[q] < 0 ? '' : `${short(S, S.owner[q])} 땅, `}${TERRAIN_NAME[a.terrain]}. ${ds.length ? ds.map((d) => `${short(S, d.side)} ${divLabel(d)} 조직력 ${Math.round(d.org)}`).join(', ') : '사단 없음'}</p>${b ? `<p>${short(S, b.atkSide)}의 공격을 받고 있습니다. ${edge(b)}.</p>` : ''}<div class="row">${b ? seeBtn(b) : ''}<button data-k="close">닫기</button></div></div>`;
  };
  const panel = (S: State): string => {
    const p = me();
    if (spy()) return watchPanel(S);
    if (!p) {
      const live = S.names.map((_, i) => i).filter((i) => !S.out[i]);
      return `<h2>자리 고르기</h2><p class="sub">${ses.meP ? '맡은 나라가 항복했습니다. 다른 나라로 전쟁을 이어 갈 수 있습니다.' : '전쟁이 진행 중입니다. 봇이 맡은 자리를 넘겨받으십시오.'}</p><div class="stack">${seatList(S, live)}<button class="go" data-k="sit">이 자리 맡기</button>${ses.canWatch ? '<button data-k="watch">관전하기</button>' : ''}</div>`;
    }
    const lv = playerLevel(S, p), sd = S.sides[p.side], mine = divsOf(S, p.side);
    const career = (goal: number) => goal === Infinity || S.camp ? '' : bar('공훈', (p.merit / goal) * 100, 'merit', `${p.merit}/${goal}`);
    if (lv === 'soldier') {
      const d = S.divs[p.div], next = RANK_AT[p.rank + 1], b = joinable(S, p);
      return `<h2>${RANKS[p.rank]} ${esc(p.name)}</h2><p class="sub">${short(S, p.side)} ${divLabel(d)} 소속. 사살 ${p.kills}, 전투 ${p.battles}회 중 ${p.wins}승</p>
        ${promo(p)}${battleBox(S, p)}
        ${next ? bar('진급까지', ((p.merit - RANK_AT[p.rank]) / (next - RANK_AT[p.rank])) * 100, 'merit', `${p.merit}/${next}`) : ''}${career(PROMOTE_AT.soldier)}
        <p class="note">공훈 ${PROMOTE_AT.soldier}이면 사단장으로 발탁됩니다. 하사부터 분대를 지휘합니다.</p>
        ${b || multi ? '' : `<div class="stack"><button class="go" data-k="hunt">${ses.hunt ? '빨리감기 멈추기' : '다음 전투까지 빨리감기'}</button></div>`}
        ${opsBox(S, p)}
        <h3 class="sec">우리 사단</h3>${divCard(S, d)}
        <label class="move">전출 <select data-sel="transfer">${mine.map((x) => `<option value="${x.id}"${x.id === d.id ? ' selected' : ''}>${divLabel(x)}${x.alive ? ` (${fightNote(S, x)})` : ' (재편성)'}</option>`).join('')}</select></label>`;
    }
    const seat = S.seats[p.seat], trust = S.camp ? '' : bar('신임', p.trust, p.trust < 30 ? 'low' : 'org');
    if (lv === 'D') {
      const d = S.divs[p.div], cs = S.seats[seatId(S, p.side, 'C', d.corps)];
      return `<h2>${divLabel(d)}장 ${esc(p.name)}</h2><p class="sub">${short(S, p.side)}. 상관은 ${d.corps + 1}군단장 ${esc(cs.name)}</p>${promo(p)}${battleBox(S, p)}
        ${d.order ? `<div class="order"><h3>상부 명령</h3><p>${M.provs[d.order.target].name} ${d.order.kind === 'attack' ? '방면으로 공격하라.' : '지역을 지켜라.'}</p><div class="row"><button data-k="obey">명령대로 이동</button><button data-k="seeorder">위치 보기</button></div></div>` : '<p class="note">아직 내려온 명령이 없습니다.</p>'}
        ${trust}${career(PROMOTE_AT.D)}${S.camp ? '' : '<p class="note">명령을 계속 어기면 신임이 떨어지고, 0이 되면 병사로 강등됩니다.</p>'}${divCard(S, d)}
        <p class="note">지도에서 지역을 누르면 이동이나 공격을 지시합니다.</p>${opsBox(S, p)}`;
    }
    if (lv === 'C') {
      const o = sd.obj[seat.idx as CorpsNo];
      return `<h2>${seat.idx + 1}군단장 ${esc(p.name)}</h2><p class="sub">${S.names[p.side].name}</p>${promo(p)}
        ${o ? `<div class="order"><h3>총사령부 명령</h3><p>${o.stance === 'attack' ? `${josa(M.provs[o.target].name, '을')} 점령하라.` : `${M.provs[o.target].name} 일대를 지켜라.`}</p></div>` : '<p class="note">아직 내려온 목표가 없습니다.</p>'}
        ${trust}${career(PROMOTE_AT.C)}
        <h3 class="sec">예하 사단 <small>눌러서 고른 뒤 지도에서 지역을 누르십시오</small></h3>
        ${mine.filter((d) => d.corps === seat.idx).map((d) => divCard(S, d, d.alive ? `<div class="row"><button data-pick="${d.id}" ${press(view.picked.has(d.id))}>${view.picked.has(d.id) ? '선택됨' : '선택'}</button>${d.excuse ? `<button data-press="${d.id}">재촉하기</button>` : ''}</div>` : '')).join('')}`;
    }
    const PRE: [string, [number, number, number]][] = [['보병', [70, 15, 15]], ['균형', [40, 32, 28]], ['전차', [25, 60, 15]], ['포병', [25, 15, 60]]];
    return `<h2>총사령관 ${esc(p.name)}</h2><p class="sub">${S.names[p.side].name}. 공장 ${factories(S, M, p.side)}곳${S.rules ? `, 생산력 ${S.rules.nations[p.side].prod}%` : ''}, 폭격기 ${sd.air}/${airMax(S, p.side)}</p>
      ${pals(S, p.side)}<h3 class="sec">생산</h3><div class="mix">${['보병', '전차', '포'].map((n, i) => `<span class="m${i}" style="flex:${sd.prod[i]}">${n} ${sd.prod[i]}%</span>`).join('')}</div>
      <div class="row seg">${PRE.map(([n, v]) => `<button data-prod="${v.join()}" ${press(v.every((x, i) => Math.abs(x - sd.prod[i]) < 2))}>${n}</button>`).join('')}</div>
      <p class="kit">재고: 보병 장비 ${Math.round(sd.stock[0])} · 전차 ${Math.round(sd.stock[1])} · 포 ${Math.round(sd.stock[2])}</p>
      <h3 class="sec">보충 우선</h3><div class="row seg">${[['고르게', ''], ['1군단', '0'], ['2군단', '1']].map(([n, v]) => `<button data-prio="${v}" ${press(String(sd.prio ?? '') === v)}>${n}</button>`).join('')}</div>
      ${([0, 1] as CorpsNo[]).map((c) => {
        const o = sd.obj[c], cs = S.seats[seatId(S, p.side, 'C', c)];
        return `<h3 class="sec">${c + 1}군단 <small>${esc(cs.name)}${cs.human ? ' (사람)' : ''}</small></h3><p class="ord">${o ? `${M.provs[o.target].name} ${o.stance === 'attack' ? '점령' : '사수'}` : '목표 없음. 지도에서 지역을 눌러 정하십시오.'}</p>
        ${mine.filter((d) => d.corps === c).map((d) => `<details class="mini" data-d="${d.id}"${opened.has(d.id) ? ' open' : ''}><summary>${divLabel(d)} <small>${d.alive ? `${M.provs[d.loc].name}, ${fightNote(S, d)}` : '재편성'}</small>${d.alive ? `<i><b style="width:${Math.round(d.org)}%"></b></i>` : ''}</summary>${divCard(S, d, d.alive ? `<div class="row"><button data-press="${d.id}">재촉하기</button><button data-fire="${d.id}">사단장 해임</button></div>` : '')}</details>`).join('')}`;
      }).join('')}`;
  };
  const logs = (S: State): string => {
    const p = me(), lv = p ? playerLevel(S, p) : 'S', c = !p || lv === 'S' ? -1 : lv === 'C' ? S.seats[p.seat].idx : S.divs[p.div].corps;
    const xs = S.log.filter((l) => (!l.to || l.to === ses.me) && (l.side === -1 || (!p && spy() && (eye < 0 || l.side === eye)) || (p && l.side === p.side && (c < 0 || l.corps === -1 || l.corps === c)))).slice(-60).reverse();
    const talk = multi && ses.chat.length ? `<ul class="lines">${ses.chat.slice(-8).map((x) => `<li><b>${esc(x.from)}</b>${esc(x.text)}</li>`).join('')}</ul>` : '';
    return `${talk}<ol class="log">${xs.map((l) => { const k = clock(l.h); return `<li class="${l.kind}"><button data-go="${l.prov}"${l.prov < 0 ? ' disabled' : ''}><small>${k.day}일 ${k.hour}시${!p && l.side >= 0 ? ` · ${short(S, l.side)}` : ''}${l.from ? ` · ${esc(l.from)}` : ''}</small>${esc(l.text)}</button></li>`; }).join('')}</ol>`;
  };
  const actBar = (S: State): string => {
    const q = view.sel, p = me(), lv = p && playerLevel(S, p);
    if (lv === 'C' && q < 0 && view.picked.size) return `<div><p>${[...view.picked].map((i) => divLabel(S.divs[i])).join(', ')} 선택. 보낼 지역을 누르십시오.</p></div>`;
    if (q >= 0 && spy()) return watchBar(S, q);
    if (q < 0 || !p) return '';
    const a = M.provs[q], see = visibleSet(S, M, p.side).has(q);
    const foes = see ? enemiesAt(S, q, p.side) : [], pals = friendsAt(S, q, p.side), enemy = !ours(S, q, p.side);
    const est = foes.reduce((x, d) => x + (d.men + d.tanks * 2 + d.guns) * (0.4 + d.org / 166), 0);
    const sea = p.div >= 0 && S.divs[p.div].alive && a.sea.includes(S.divs[p.div].loc);
    const info = `<p><b>${a.name}</b> ${short(S, S.owner[q])} 땅, ${TERRAIN_NAME[a.terrain]}${a.vp ? `, 도시 점수 ${a.vp}` : ''}. ${!see ? '시야 밖입니다.' : foes.length ? `적 사단 ${foes.length}개, ${est < 90 * foes.length ? '약해 보입니다.' : est < 145 * foes.length ? '보통입니다.' : '강해 보입니다.'}` : pals.length ? `아군 사단 ${pals.length}개.` : enemy ? '비어 있는 적 지역입니다.' : '아군 지역입니다.'}${sea ? ' 바다를 건너야 해서 느리고 불리합니다.' : ''}</p>`;
    const btn: string[] = [];
    // 이 지역을 쏠 수 있는 사단. 군단장과 총사령관은 한꺼번에 시킨다.
    const reach = S.divs.filter((d) => d.alive && d.side === p.side && M.provs[d.loc].adj.includes(q) && (lv === 'S' || (lv === 'C' ? d.corps === S.seats[p.seat].idx : d.id === p.div)));
    const ready = reach.filter((d) => !cantShell(S, M, d, q) && !(d.gun?.to === q && d.gun.man)), firing = reach.filter((d) => d.gun?.to === q && d.gun.man);
    const guns = (one: boolean) => {
      if (!foes.length || !reach.length) return '';
      if (!ready.length && firing.length) return '<button data-k="cease">포격 중지</button>';
      if (ready.length) return `<button data-k="shell">포격${one ? '' : ` (사단 ${ready.length}개)`}</button>`;
      return one ? `<button disabled>포격</button><span class="note">${cantShell(S, M, reach[0], q)}</span>` : '';
    };
    if (lv === 'S') {
      for (const c of [0, 1]) btn.push(`<button class="go" data-obj="${c}">${c + 1}군단 ${enemy ? '점령 목표로' : '사수 지점으로'}</button>`);
      const whys: string[] = [];
      for (const i of alliesOf(S, p.side)) { const why = cantAsk(S, M, p.side, i, q, enemy ? 'attack' : 'defend'); if (why) whys.push(why); btn.push(`<button data-ask="${i}"${why ? ' disabled' : ''}>${short(S, i)}에 ${enemy ? '함께 공격' : '방어'} 부탁</button>`); }
      if (whys.length) btn.push(`<span class="note">${[...new Set(whys)].join(' ')}</span>`);
      if (foes.length) btn.push(`<button data-k="air"${S.sides[p.side].air ? '' : ' disabled'}>폭격 (${S.sides[p.side].air})</button>`);
      btn.push(guns(false));
    } else if (lv === 'C') {
      if (view.picked.size) btn.push(`<button class="go" data-k="order">${enemy ? '공격 명령' : '방어 명령'}</button>`);
      else btn.push('<span class="note">먼저 사단을 고르십시오.</span>');
      btn.push(guns(false));
      if (foes.length) btn.push('<button data-k="askair">폭격 요청</button>');
    } else if (lv === 'D') {
      const d = S.divs[p.div];
      if (d.alive) btn.push(d.loc === q ? '<button class="go" data-k="halt">정지, 참호 파기</button>' : `<button class="go" data-k="move">${foes.length ? '공격' : '이동'}</button>`);
      btn.push(guns(true));
      if (foes.length) btn.push('<button data-k="askair">폭격 요청</button>');
    }
    return `<div>${info}<div class="row">${btn.join('')}<button data-k="close">닫기</button></div></div>`;
  };
  const book = '<button data-k="codex">도감</button>';
  const modal = (S: State): string => {
    const p = me() ?? (spy() ? undefined : ses.meP);
    if (report) return `<h2>${report.title}</h2><ul>${report.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><button class="go" data-k="ok">확인</button>`;
    if (lesson?.finished) return `<h2>지휘 훈련 완료</h2><p>이제 전쟁을 시작해 보십시오. 처음에는 난이도 쉬움에서 사단장이나 병사로 시작하는 편이 좋습니다.</p><div class="row"><button class="go" data-k="title" data-to="war">전쟁 하러 가기</button><button data-k="title">첫 화면으로</button></div>`;
    if (lesson && menu) return `<h2>메뉴</h2><p>지휘 훈련 중입니다. 저장해 둔 전쟁은 그대로 있습니다.</p><div class="row"><button class="go" data-k="closemenu">계속하기</button>${book}<button data-k="title">훈련 그만두기</button></div>`;
    if (S.camp && S.winner !== null) return ses.result;
    if (S.winner !== null) {
      const won = p && S.winner === S.team[p.side];
      return `<h2>${S.winner < 0 ? '휴전' : !p ? `${S.names.filter((_, i) => S.team[i] === S.winner).map((n) => n.short).join(', ')} 승리` : won ? '전쟁 승리' : '전쟁 패배'}</h2><p>${S.endReason}</p>${p ? `<p>${clock(S.hour).day}일 동안 싸웠습니다. 사살 ${p.kills}, 직접 싸운 전투 ${p.battles}회 중 ${p.wins}승.</p>
        <h3>지휘관들의 본모습</h3><ul class="reveal">${divsOf(S, p.side).map((d) => `<li><b>${divLabel(d)}</b> ${who(S, d)}</li>`).join('')}</ul>${plans(S, p.side)}` : `<ul class="reveal">${S.names.map((n, i) => `<li><b class="n${i}">${n.short}</b> ${S.out[i] ? '항복' : `도시 점수 ${vpOf(S, M, i)}, 남은 사단 ${divsOf(S, i).filter((d) => d.alive).length}개`}</li>`).join('')}</ul>`}
        ${ses.role === 'guest' ? '<p class="note">방장이 새 판을 열면 대기실로 돌아갑니다.</p><button data-k="title">방 나가기</button>' : `<button class="go" data-k="title">${multi ? '대기실로' : '새 전쟁'}</button>`}`;
    }
    if (help && spy()) return `<h2>${modeOf(S.mode).name}, 관전</h2><p>봇과 사람이 벌이는 전쟁을 지켜봅니다. 전황 칸에서 한 나라를 고르면 그 나라에 보이는 만큼만 볼 수 있습니다.</p><p>${ses.idle ? '벌어지는 전투에서 직접 보기를 누르면 전장을 볼 수 있습니다.' : '누군가 전투에 들어가면 지도 위 안내판에서 그 전투를 볼 수 있습니다.'} 작은 깃발은 군단의 목표입니다.</p><div class="row"><button class="go" data-k="start">${multi ? '확인' : '시작하기'}</button>${book}</div>`;
    if (help && p) {
      const lv = playerLevel(S, p), m = modeOf(S.mode), days = Math.round(S.endHour / 24), hold = m.holdout !== undefined;
      const who = (ally: boolean) => S.names.filter((_, i) => i !== p.side && hostile(S, i, p.side) !== ally).map((x) => x.short).join(', ');
      const desc = m.id === 'custom' ? `적은 ${who(false)}입니다.${who(true) ? ` 동맹은 ${who(true)}입니다.` : ''}` : m.desc.replace('14일', `${days}일`);
      const t: Record<Exclude<Role, 'watch'>, string> = {
        soldier: `소속 사단이 교전하면 전투에 들어갈 수 있습니다. ${multi ? '' : '기다리기 지루하면 빨리감기를 쓰거나 '}야간 습격, 보급대 매복 같은 작전에 자원해도 됩니다. 적이 우리 사단을 습격하러 오면 알려 드리니 막으러 나가십시오.`,
        D: '지도에서 지역을 누르면 사단을 움직입니다. 적이 있는 곳으로 가면 공격합니다. 포가 10문 넘으면 이웃한 적을 포격해 참호를 먼저 부술 수 있습니다. 교전 중에는 직접 최전선에 나갈 수도 있습니다.',
        C: '카드나 지도에서 사단을 고르고, 보낼 지역을 누르십시오. 사단장마다 성격이 달라 명령을 미루거나 거부할 수 있습니다.',
        S: `지도에서 지역을 눌러 군단에 목표를 주십시오. 실제 작전은 군단장이 짭니다. 생산과 폭격도 총사령관의 몫입니다. 포병사단은 가까운 적을 알아서 포격하고, 표적을 직접 정해 줄 수도 있습니다.${alliesOf(S, p.side).length ? ' 동맹에게 함께 치거나 지켜 달라고 부탁하고 물자도 보낼 수 있습니다.' : ''}`,
      };
      const quest = ses.mission;
      if (quest) return `${briefing(quest)}<p>${t[lv]}</p><p>보급은 수도와 이어진 땅에만 닿습니다. 금색 점선이 목표입니다.</p>${lv === 'S' && alliesOf(S, p.side).length ? '<p>동맹의 부탁은 지휘 칸 위에 뜹니다. 지도에서 지역을 눌러 함께 치거나 지켜 달라고 부탁할 수도 있습니다.</p>' : ''}<div class="row"><button class="go" data-k="start">${S.hour ? '확인' : '임무 시작'}</button>${book}</div>`;
      return `<h2>${m.name}, ${roleName(lv)}</h2><p>${desc}</p><p>${t[lv]}</p>
        <p>${hold ? `공격 쪽은 ${days}일 안에 수도를 빼앗아야 합니다.` : S.names.length === 2 ? `적 수도를 점령하거나 적의 도시 대부분을 빼앗으면 이깁니다. ${days}일이 지나면 도시 점수로 승패를 가립니다.` : `수도를 잃은 나라는 항복하고 땅은 점령국이 가져갑니다. ${days}일이 지나면 도시 점수로 승패를 가립니다.`}</p>
        <p>보급은 수도${m.cityBase || M.split ? '나 도시' : ''}와 이어진 땅에만 닿습니다. 길이 끊긴 사단은 빠르게 약해지고, 물러날 곳이 없으면 항복합니다.</p>
        ${multi ? '<p>누군가 전투에 들어가면 전쟁의 시간은 멈추고, 같은 편이나 상대편도 그 전장에 들어올 수 있습니다.</p>' : ''}<div class="row"><button class="go" data-k="start">${multi ? '확인' : '시작하기'}</button>${book}</div>`;
    }
    if (menu && S.camp) return `<h2>${ses.mission?.name ?? '메뉴'}</h2><p>진행 상황은 이 브라우저에 자동 저장됩니다. 나중에 캠페인 탭에서 이어 할 수 있습니다.</p><div class="row"><button class="go" data-k="closemenu">돌아가기</button><button data-k="help">임무 설명</button>${book}<button data-k="title" data-to="retry">처음부터</button><button data-k="title">임무 목록으로</button></div>`;
    if (menu) return `<h2>메뉴</h2>${multi ? `<p>방 코드 <b>${ses.code}</b>. 중간에 들어온 친구도 봇의 자리를 맡을 수 있습니다.</p><ul class="people">${ses.people.map((q) => `<li><b>${esc(q.name)}</b><span>${seatName(S, q.id)}</span></li>`).join('')}</ul>` : '<p>진행 상황은 이 브라우저에 자동 저장됩니다.</p>'}
        ${p ? `<h3>자리 바꾸기</h3><p>비운 자리는 봇이 이어받습니다. 공훈은 처음부터 쌓습니다.</p><div class="joinrow">${seatList(S, [p.side])}<button data-k="sit">바꾸기</button></div>${ses.canWatch ? '<div class="row"><button data-k="watch">관전하기</button></div>' : ''}` : ''}
        ${ses.boss ? (ses.idle ? ['level'] as const : ['level', 'ally'] as const).map((k) => `<h3>${ses.idle ? '봇' : k === 'level' ? '상대 봇' : '우리 편 봇'} 난이도</h3><div class="chips fit">${LEVELS.map((l) => `<button data-${k}="${l.id}" ${press((S[k] ?? 1) === l.id)}>${l.name}</button>`).join('')}</div>`).join('') + (S.rules ? '<p class="note">커스텀에서 따로 정한 나라, 지휘관, 소대는 그대로입니다.</p>' : '') : ''}
        <div class="row"><button class="go" data-k="closemenu">돌아가기</button><button data-k="help">도움말</button>${book}${multi ? '<button data-k="copy">초대 링크 복사</button>' : ''}<button data-k="title">${ses.role === 'guest' ? '방 나가기' : multi ? '전쟁 끝내기' : spy() ? '관전 끝내기' : '전쟁 포기'}</button></div>`;
    return '';
  };
  const seatName = (S: State, id: string) => {
    const p = S.players.find((x) => x.id === id);
    if (p?.watch) return '관전';
    if (!p || (p.seat < 0 && p.div < 0)) return '자리 고르는 중';
    const lv = playerLevel(S, p);
    return `${short(S, p.side)} ${lv === 'S' ? '총사령관' : lv === 'C' ? `${S.seats[p.seat].idx + 1}군단장` : `${divLabel(S.divs[p.div])}${lv === 'D' ? '장' : ' 병사'}`}`;
  };
  const isModal = () => codexOpen() || !app.querySelector<HTMLElement>('.modal')?.hidden;
  /** 상대가 쓴 작전을 끝난 뒤에 밝힌다. */
  const plans = (S: State, side: number) => {
    const n = new Map<string, number>();
    S.sides.forEach((sd, i) => { if (S.team[i] !== S.team[side]) for (const k of sd.ops ?? []) n.set(OPS_NAME[k], (n.get(OPS_NAME[k]) ?? 0) + 1); });
    return n.size ? `<h3>상대가 벌인 작전</h3><p>${[...n].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}회`).join(', ')}</p>` : '';
  };
  /** 하루 안에 들어온 정찰 보고 가운데 아직 안 닫은 것 */
  const intel = (S: State, side: number) => { const l = S.log.filter((x) => x.from === '정찰대' && x.side === side).at(-1); return l && l.id > readIntel && S.hour - l.h < 24 && S.winner === null ? l : null; };
  let painted = 0;
  function refresh() {
    const S = ses.S;
    if (!S || !app.querySelector('.war')) return;
    painted = performance.now();
    lesson?.check(view);
    const p = me(), k = clock(S.hour), key = p ? `${p.side} ${p.seat}` : spy() ? 'watch' : '';
    view.spy = spy(); put('.home', spy() ? '다음 전투' : '내 부대'); put('[data-tab=cmd]', spy() ? '전황' : '지휘');
    if (key !== seen) { if (seen && p) { help = !report && !lesson; menu = false; view.focus(homeProv(p)); } seen = key; view.picked.clear(); view.sel = -1; }
    if (lesson) {
      const q = lesson.step;
      view.mark = lesson.mark;
      put('.coach', q ? `<b>${lesson.i + 1}/${lesson.total} ${q.title}</b><span>${q.text()}</span>${q.done ? '' : '<button data-k="next">다음</button>'}` : '');
    }
    view.goals = S.goal?.provs ?? []; view.mine = p?.div ?? -1; view.live = ses.live?.prov ?? -1;
    if (ses.speed) lastSpeed = ses.speed;
    put('.date', `<b>${k.day}일차</b> ${String(k.hour).padStart(2, '0')}시`);
    put('.speed', ses.boss ? ['정지', '보통', '빠름', '최고'].map((n, i) => `<button data-speed="${i}" ${press(ses.speed === i && !ses.hunt)}>${n}</button>`).join('') : `<span class="note">${ses.live ? '전투 중이라 시간이 멈췄습니다' : ses.speed ? `방장이 정한 속도: ${['', '보통', '빠름', '최고'][ses.speed]}` : '방장이 시간을 멈췄습니다'}</span>`);
    const mine = p ? S.team[p.side] : -1;
    app.querySelector('.top')!.classList.toggle('many', S.names.length > 2);
    put('.score', S.names.map((n, i) => i).sort((a, b) => Number(S.team[b] === mine) - Number(S.team[a] === mine) || a - b).map((i) => `<span class="n${i} ${S.team[i] === mine ? 'ally' : 'foe'}${S.out[i] ? ' out' : ''}">${S.names[i].short} <b>${vpOf(S, M, i)}</b></span>`).join(''));
    const scout = p && !ses.live ? intel(S, p.side) : null;
    const raid = p && !ses.live && S.winner === null ? incoming(S, p) : null;
    put('.live', raid ? `<b>${raid.op === 'raid' ? '적 야간 습격' : '적 매복'}, ${Math.max(1, raid.at - S.hour)}시간 남음</b><br>${raid.op === 'raid' ? `습격대가 ${josa(divLabel(S.divs[raid.to]), '을')} 노립니다. 막으면 적 조직력이 깎이고, 뚫리면 우리 참호가 무너지고 조직력이 깎입니다.` : `${divLabel(S.divs[raid.to])}의 보급대를 노립니다. 직접 호위해 이기면 조직력과 병력이 회복되고, 뚫리면 보급이 끊깁니다.`} 나서지 않으면 부대가 알아서 맞섭니다.<br><button data-k="defend">${raid.op === 'raid' ? '진지 지키러 가기' : '보급대 호위하기'}</button>` : scout ? `<b>정찰 보고</b><br>${esc(scout.text)}<br><button data-go="${scout.prov}">위치 보기</button> <button data-k="read">확인</button>` : ses.live && !cx.game ? `<b>${esc(ses.live.place)} ${KINDS[ses.live.kind].name} 진행 중</b><br>${ses.live.names.length ? `${esc(ses.live.names.join(', '))} 참전. ` : ''}전쟁의 시간은 멈춰 있습니다.${ses.canJoinLive() ? '<br><button data-k="join">함께 싸우기</button>' : spy() ? '<br><button data-k="see">전투 보기</button>' : ''}` : '');
    if (!typing()) put('.panel', (tab === 'cmd' && p && playerLevel(S, p) === 'S' ? asked(S, p.side) : '') + goalBox(S, M) + (tab === 'cmd' ? panel(S) : logs(S)));
    app.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
    put('.act', actBar(S));
    const box = app.querySelector<HTMLElement>('.modal')!;
    if (!(typing() && box.contains(document.activeElement))) { const m = modal(S); put('.modal', m ? `<div>${m}</div>` : ''); box.hidden = !m; }
  }
  const sit = (root: Element | null) => {
    const v = root?.querySelector<HTMLSelectElement>('[data-sel=seat]')?.value.split(',');
    if (v) act({ t: 'seat', side: Number(v[0]), role: v[1] as Role, idx: Number(v[2]) });
    menu = false;
  };
  const root = app.querySelector<HTMLElement>('.war')!;
  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const d = b.dataset, S = st(), p = me(), q = view.sel, cmd = (c: Cmd) => act(c);
    if (d.level) ses.setLevel('level', Number(d.level) as BotLevel);
    if (d.ally) ses.setLevel('ally', Number(d.ally) as BotLevel);
    else if (d.speed) ses.setSpeed(Number(d.speed));
    else if (d.eye) eye = Number(d.eye);
    else if (d.see) { const [prov, side] = d.see.split(',').map(Number); act({ t: 'watch', prov, side }); }
    else if (d.tab) { tab = d.tab as typeof tab; app.querySelector('.panel')!.scrollTop = 0; }
    else if (d.go) { const n = Number(d.go); if (n >= 0) { view.sel = n; view.focus(n); } }
    else if (d.pick) { const i = Number(d.pick); if (view.picked.has(i)) view.picked.delete(i); else view.picked.add(i); }
    else if (d.ask) { cmd({ t: 'ask', to: Number(d.ask), prov: q, kind: ours(S, q, p!.side) ? 'defend' : 'attack' }); view.sel = -1; }
    else if (d.answer) { const [id, c] = d.answer.split(',').map(Number); cmd({ t: 'answer', id, corps: c as CorpsNo | -1 }); }
    else if (d.aid) cmd({ t: 'aid', to: Number(d.aid) });
    else if (d.op) act({ t: 'op', op: d.op as 'raid', prov: Number(d.prov) });
    else if (d.press) cmd({ t: 'press', div: Number(d.press) });
    else if (d.fire) cmd({ t: 'fire', div: Number(d.fire) });
    else if (d.prod) cmd({ t: 'prod', prod: d.prod.split(',').map(Number) as [number, number, number] });
    else if (d.prio !== undefined) cmd({ t: 'prio', corps: d.prio === '' ? null : Number(d.prio) as CorpsNo });
    else if (d.obj && p) { cmd({ t: 'objective', corps: Number(d.obj) as CorpsNo, target: q, stance: ours(S, q, p.side) ? 'defend' : 'attack' }); view.sel = -1; }
    else switch (d.k) {
      case 'in': view.zoom(1.35); break;
      case 'out': view.zoom(0.74); break;
      case 'home': if (p) view.focus(homeProv(p)); else if (S.battles.length) { const x = S.battles[tour++ % S.battles.length]; view.sel = x.prov; view.focus(x.prov); } else toast('지금은 전투가 없습니다.'); break;
      case 'watch': act({ t: 'seat', side: 0, role: 'watch', idx: 0 }); menu = false; break;
      case 'see': act({ t: 'watch' }); break;
      case 'menu': menu = true; break;
      case 'codex': openCodex('map'); return;
      case 'closemenu': menu = false; break;
      case 'help': menu = false; help = true; break;
      case 'start': help = false; if (S.hour === 0 && !multi) ses.setSpeed(1); break;
      case 'title': return exit(d.to);
      case 'next': lesson?.next(); break;
      case 'read': readIntel = S.logId; break;
      case 'copy': void copyLink(ses.code).then(toast); break;
      case 'ok': report = null; break;
      case 'close': view.sel = -1; break;
      case 'sit': sit(b.parentElement); break;
      case 'hunt': ses.setHunt(); break;
      case 'join': act({ t: 'join' }); break;
      case 'fight': act({ t: 'fight' }); break;
      case 'defend': act({ t: 'defend' }); break;
      case 'promote': act({ t: 'promote' }); break;
      case 'stay': act({ t: 'stay' }); break;
      case 'obey': { const o = S.divs[p!.div].order; if (o) cmd({ t: 'move', div: p!.div, target: o.target }); break; }
      case 'seeorder': { const o = S.divs[p!.div].order; if (o) { view.sel = o.target; view.focus(o.target); } break; }
      case 'move': cmd({ t: 'move', div: p!.div, target: q }); view.sel = -1; break;
      case 'halt': cmd({ t: 'halt', div: p!.div }); view.sel = -1; break;
      case 'air': cmd({ t: 'air', prov: q }); break;
      case 'shell': case 'cease': {
        const on = d.k === 'shell', lv = playerLevel(S, p!);
        const ds = S.divs.filter((x) => x.alive && x.side === p!.side && (lv === 'S' || (lv === 'C' ? x.corps === S.seats[p!.seat].idx : x.id === p!.div)) && (on ? !cantShell(S, M, x, q) && !(x.gun?.to === q && x.gun.man) : x.gun?.to === q));
        for (const x of ds) cmd({ t: 'shell', div: x.id, prov: q, on });
        if (ds.length > 1) toast(on ? `사단 ${ds.length}개가 ${josa(M.provs[q].name, '을')} 포격합니다.` : '포격을 멈췄습니다.');
        break;
      }
      case 'askair': cmd({ t: 'askAir', prov: q }); break;
      case 'order': {
        const n = view.picked.size;
        for (const i of view.picked) cmd({ t: 'order', div: i, kind: ours(S, q, p!.side) ? 'hold' : 'attack', target: q });
        if (n > 1) toast(`사단 ${n}개에 명령을 보냈습니다.`);
        view.picked.clear(); view.sel = -1; break;
      }
    }
    refresh();
  });
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLSelectElement;
    if (t.dataset.sel !== 'transfer') return;
    t.blur(); act({ t: 'transfer', div: Number(t.value) });
    view.focus(st().divs[Number(t.value)].loc);
  });
  root.addEventListener('submit', (e) => { e.preventDefault(); const i = root.querySelector<HTMLInputElement>('[name=talk]')!; if (i.value.trim()) act({ t: 'chat', text: i.value }); i.value = ''; });
  root.addEventListener('toggle', (e) => { const t = e.target as HTMLDetailsElement; if (t.dataset?.d) { if (t.open) opened.add(Number(t.dataset.d)); else opened.delete(Number(t.dataset.d)); } }, true);
  refresh();
  return {
    refresh, toast, modal: isModal, report(r) { report = r; refresh(); },
    draw(dt) {
      const S = ses.S;
      if (!S) return;
      if (toastT > 0 && (toastT -= dt) <= 0) app.querySelector('.toast')!.textContent = '';
      const p = me();
      view.draw(S, p ? p.side : spy() ? eye : -1, dt);
      if (performance.now() - painted > 400) refresh();
    },
    /** 스페이스바: 멈추기 전 속도로 되돌아간다. */
    key(code: string) {
      if (code === 'Space') ses.setSpeed(ses.speed ? 0 : lastSpeed);
      else ses.setSpeed(Number(code.slice(5)));
    },
  } as WarScreen & { key(c: string): void };
}
export const linkOf = (code: string) => `${location.origin}${location.pathname}${location.search}#room-${code}`;
export async function copyLink(code: string): Promise<string> {
  try { await navigator.clipboard.writeText(linkOf(code)); return '초대 링크를 복사했습니다.'; } catch { return `복사하지 못했습니다. 방 코드는 ${code}입니다.`; }
}
