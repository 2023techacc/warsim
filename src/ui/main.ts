import './style.css';
import { RANKS, RANK_AT, PROMOTE_AT, AIR_MAX, apply, clock, divLabel, divsAt, enemiesAt, factories, log, newState, playerLevel, seatId, seatOfDiv, step, takeSeat, visibleSet, vpOf, type Result } from '../sim/engine';
import { applyResult, joinable, makeSetup, raidTargets, type Report } from '../sim/bridge';
import { makeMap } from '../sim/map';
import { SIDE_NAME, SIDE_SHORT, TERRAIN_NAME, esc, josa } from '../sim/text';
import type { Cmd, CorpsNo, Div, Level, Side, State, WorldMap } from '../sim/types';
import { playBattle } from '../tac/game';
import { MapView, fightNote } from './mapView';

type Role = 'soldier' | Level;
const KEY = 'warsim.save.v1';
const app = document.getElementById('app')!;
const ROLES: { r: Role; n: string; d: string }[] = [
  { r: 'S', n: '총사령관', d: '생산과 폭격을 정하고 두 군단에 목표를 내립니다.' },
  { r: 'C', n: '군단장', d: '사단 네 개에 공격과 방어를 명령합니다.' },
  { r: 'D', n: '사단장', d: '사단 하나를 직접 움직입니다. 명령을 어길 수도 있습니다.' },
  { r: 'soldier', n: '병사', d: '총을 들고 전투에 들어갑니다. 공을 세우면 사단장까지 오릅니다.' },
];
let S!: State, M!: WorldMap, view!: MapView;
let speed = 0, acc = 0, last = 0, tab: 'cmd' | 'log' = 'cmd', busy = false, hunt = false, askedBattle = -1, toastT = 0, raf = 0;
let report: Report | null = null, help = false;

// ───────── 저장 ─────────
const store = {
  get(): State | null { try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return s?.v === 1 && s.player ? s : null; } catch { return null; } },
  set() { if (S?.player) try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 저장소가 막힌 환경 */ } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* 저장소가 막힌 환경 */ } },
};
interface Hot { ready?(f: (d: unknown) => void): void; snapshot?(f: () => unknown): void; data?: unknown }
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;

// ───────── 첫 화면 ─────────
const pickd = { side: 0 as Side, role: 'soldier' as Role, idx: 0, name: '' };
function title() {
  cancelAnimationFrame(raf);
  view?.destroy();
  const seed = (Math.random() * 1e9) | 0;
  M = makeMap(seed); S = newState(M, seed);
  const saved = store.get();
  app.innerHTML = `<main class="title"><canvas class="bg" aria-hidden="true"></canvas>
    <form class="start">
      <h1>장군과 병사</h1>
      <p class="lead">두 나라, 사단 열여섯 개, 지휘관 스물두 명. 한 자리는 당신이, 나머지는 성격이 다른 봇이 맡습니다.</p>
      <fieldset class="sides"><legend>나라</legend>${[0, 1].map((i) => `<button type="button" class="s${i}" data-side="${i}">${SIDE_NAME[i]}</button>`).join('')}</fieldset>
      <fieldset class="roles"><legend>자리</legend>${ROLES.map((r) => `<button type="button" data-role="${r.r}"><b>${r.n}</b><span>${r.d}</span></button>`).join('')}</fieldset>
      <div class="row2"><label>부대<select id="unit-pick"></select></label><label>이름<input id="player-name" maxlength="12" placeholder="무명" autocomplete="off"></label></div>
      <div class="row"><button class="go" type="submit">전선으로</button>${saved ? `<button type="button" data-k="load">이어하기 (${clock(saved.hour).day}일차)</button>` : ''}</div>
    </form></main>`;
  const form = app.querySelector('form')!, unit = form.querySelector<HTMLSelectElement>('#unit-pick')!, nm = form.querySelector<HTMLInputElement>('#player-name')!;
  nm.value = pickd.name;
  const sync = () => {
    form.querySelectorAll<HTMLElement>('[data-side]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.side) === pickd.side)));
    form.querySelectorAll<HTMLElement>('[data-role]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.role === pickd.role)));
    const opts = pickd.role === 'S' ? ['총사령부'] : pickd.role === 'C' ? ['1군단 (북부)', '2군단 (남부)'] : S.divs.slice(0, 8).map((d) => `${divLabel(d)} (${d.corps ? '남부' : '북부'})`);
    unit.innerHTML = opts.map((o, i) => `<option value="${i}">${o}</option>`).join('');
    pickd.idx = Math.min(pickd.idx, opts.length - 1); unit.value = String(pickd.idx); unit.disabled = opts.length < 2;
  };
  sync();
  unit.onchange = () => { pickd.idx = Number(unit.value); };
  nm.oninput = () => { pickd.name = nm.value; };
  form.onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.side) { pickd.side = Number(b.dataset.side) as Side; sync(); }
    if (b?.dataset.role) { pickd.role = b.dataset.role as Role; sync(); }
    if (b?.dataset.k === 'load') { const s = store.get(); if (s) resumeWar(s); }
  };
  form.onsubmit = (e) => { e.preventDefault(); begin(); };
  // 배경에서는 봇끼리 벌이는 전쟁이 흘러간다.
  view = new MapView(app.querySelector('canvas')!, M, false);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (let i = 0; i < 70; i++) step(S, M);
  let a = 0; last = performance.now();
  const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.1, (t - last) / 1000); last = t; a += still ? 0 : dt;
    if (a > 0.5) { a = 0; step(S, M); if (S.winner !== null) S = newState(M, (S.seed + 1) | 0); }
    view.draw(S, -1, dt);
  };
  raf = requestAnimationFrame(loop);
}
function begin() {
  const seed = (Math.random() * 1e9) | 0;
  M = makeMap(seed);
  const s = newState(M, seed);
  s.player = { name: pickd.name.trim() || '무명', side: pickd.side, seat: -1, div: pickd.side * 8, merit: 0, trust: 60, rank: 0, kills: 0, deaths: 0, battles: 0, wins: 0, raidAt: 0, battleAt: 0, offer: null, judgedAt: 0 };
  const tmp = S; S = s; takeSeat(S, pickd.role, pickd.idx); S = tmp;
  help = true;
  resumeWar(s);
}
function resumeWar(s: State) { S = s; M = makeMap(S.seed); war(); }

// ───────── 전선 화면 ─────────
function war() {
  cancelAnimationFrame(raf); view?.destroy();
  speed = 0; tab = 'cmd'; busy = false; hunt = false; report = null; askedBattle = -1; shown.clear();
  app.innerHTML = `<main class="war">
    <header class="top"><div class="date"></div><div class="speed" role="group" aria-label="시간 속도"></div><div class="score"></div><button data-k="menu">메뉴</button></header>
    <section class="map"><canvas aria-label="전선 지도"></canvas><div class="zoom"><button data-k="in" aria-label="확대">+</button><button data-k="out" aria-label="축소">−</button><button data-k="home">내 부대</button></div><p class="toast" role="status"></p><div class="act"></div></section>
    <aside><nav><button data-tab="cmd">지휘</button><button data-tab="log">무전</button></nav><div class="panel"></div></aside>
    <div class="modal" hidden></div></main>`;
  view = new MapView(app.querySelector('canvas')!, M, true);
  view.onTap = tap;
  const h = homeProv();
  if (innerWidth < 900) view.focus(h);
  last = performance.now();
  raf = requestAnimationFrame(loop);
  refresh();
}
const homeProv = () => {
  const p = S.player!;
  const d = p.div >= 0 ? S.divs[p.div] : S.divs.find((x) => x.side === p.side && x.alive && (playerLevel(S) !== 'C' || x.corps === S.seats[p.seat].idx));
  return d?.loc ?? 0;
};
const RATE = [0, 0.8, 2.5, 7];
function loop(t: number) {
  raf = requestAnimationFrame(loop);
  const dt = Math.min(0.1, (t - last) / 1000); last = t;
  if (busy) return;
  const r = hunt ? 30 : RATE[speed];
  if (r && !modalOpen()) {
    acc += dt * r;
    while (acc >= 1 && !busy) { acc -= 1; tick(); if (!speed && !hunt) { acc = 0; break; } }
  }
  if (toastT > 0 && (toastT -= dt) <= 0) app.querySelector('.toast')!.textContent = '';
  view.draw(S, S.player!.side, dt);
  if (t - painted > 250) refresh();
}
function tick() {
  const before = S.player!.offer, seat = S.player!.seat;
  step(S, M);
  const p = S.player!, b = joinable(S);
  if (S.hour % 12 === 0) store.set();
  if (S.winner !== null || (p.offer && !before) || p.seat !== seat) { speed = 0; hunt = false; refresh(); }
  const key = b ? b.prov * 1000 + b.since : -1;
  if (playerLevel(S) === 'soldier' && b && askedBattle !== key) { askedBattle = key; speed = 0; hunt = false; toast(`${M.provs[b.prov].name}에서 전투가 시작됐습니다.`); view.focus(b.prov); refresh(); }
}
const toast = (m: string) => { const el = app.querySelector('.toast'); if (el) { el.textContent = m; toastT = 4; } };
const say = (r: Result) => { if (r.msg) toast(r.msg); refresh(); };
const cmd = (c: Cmd) => apply(S, M, S.player!.seat, c);

function tap(prov: number, div: number) {
  const p = S.player!, lv = playerLevel(S), d = S.divs[div];
  if (lv === 'C' && d && d.side === p.side && d.corps === S.seats[p.seat].idx) {
    if (view.picked.has(d.id)) view.picked.delete(d.id); else view.picked.add(d.id);
    view.sel = -1;
  } else view.sel = prov === view.sel ? -1 : prov;
  refresh();
}

// ───────── 그리기 ─────────
let painted = 0;
const shown = new Map<Element, string>();
/** 내용이 바뀐 곳만 다시 그려서 누르던 버튼이 사라지지 않게 한다. */
function put(q: string, html: string) {
  const el = app.querySelector(q);
  if (!el || shown.get(el) === html) return;
  shown.set(el, html); el.innerHTML = html;
}
const bar = (label: string, v: number, c: string, note = '') => `<div class="bar"><span>${label}</span><i><b class="${c}" style="width:${Math.max(0, Math.min(100, v)).toFixed(0)}%"></b></i><em>${note || Math.round(v)}</em></div>`;
const who = (d: Div) => {
  const s = seatOfDiv(S, d);
  if (s.human) return `${esc(s.name)} (나)`;
  const t = [s.aggr > 0.68 ? '저돌적' : s.aggr < 0.32 ? '신중함' : '', s.loyal < 0.45 ? '독단적' : s.loyal > 0.78 ? '충직함' : '', s.skill > 0.75 ? '유능함' : s.skill < 0.35 ? '서투름' : ''].filter(Boolean);
  return `${esc(s.name)}${t.length ? `, ${t.join(', ')}` : ''}`;
};
const ordText = (d: Div) => d.order ? `${M.provs[d.order.target].name} ${d.order.kind === 'attack' ? '공격' : '방어'}` : '';
function divCard(d: Div, extra = '') {
  if (!d.alive) return `<article class="div off"><h3>${divLabel(d)}</h3><p>재편성 중. ${Math.ceil((d.rebuildAt - S.hour) / 24)}일 뒤 복귀합니다.</p></article>`;
  return `<article class="div${view.picked.has(d.id) ? ' on' : ''}"><h3>${divLabel(d)} <small>${M.provs[d.loc].name}, ${fightNote(S, d)}</small></h3>
    <p class="who">${who(d)}</p>${bar('조직력', d.org, 'org')}${bar('병력', d.men, 'men')}
    <p class="kit">전차 ${Math.round(d.tanks)} · 포 ${Math.round(d.guns)} · 참호 ${Math.round(d.dig * 100)}%${d.supplied ? '' : ' · <strong class="bad">보급 끊김</strong>'}</p>
    <p class="ord">${d.order ? `명령: ${ordText(d)}` : '받은 명령 없음'}</p>${d.excuse ? `<q>${d.excuse}</q>` : ''}${extra}</article>`;
}
function battleBox() {
  const b = joinable(S), p = S.player!;
  if (!b) return '';
  const atk = b.atkSide === p.side;
  return `<div class="call"><h3>${M.provs[b.prov].name}에서 ${atk ? '공격' : '방어'} 전투 중</h3><p>직접 이기면 적 사단의 조직력을 크게 깎습니다.</p><button class="go" data-k="fight">전투 참가</button></div>`;
}
function promo() {
  const p = S.player!;
  if (!p.offer) return '';
  const n = { D: '사단장', C: '군단장', S: '총사령관' }[p.offer];
  return `<div class="call"><h3>${n} 승진 제안</h3><p>그동안의 공훈을 인정받았습니다. 받아들이면 봇이 맡던 자리를 넘겨받습니다.</p><div class="row"><button class="go" data-k="promote">${n} 맡기</button><button data-k="stay">지금 자리에 남기</button></div></div>`;
}
function panel(): string {
  const p = S.player!, lv = playerLevel(S), sd = S.sides[p.side];
  const mine = S.divs.filter((d) => d.side === p.side);
  const career = (goal: number) => goal === Infinity ? '' : bar('공훈', (p.merit / goal) * 100, 'merit', `${p.merit}/${goal}`);
  if (lv === 'soldier') {
    const d = S.divs[p.div], next = RANK_AT[p.rank + 1], raids = raidTargets(S, M), b = joinable(S);
    return `<h2>${RANKS[p.rank]} ${esc(p.name)}</h2><p class="sub">${divLabel(d)} 소속. 사살 ${p.kills}, 전투 ${p.battles}회 중 ${p.wins}승</p>
      ${promo()}${battleBox()}
      ${next ? bar('진급까지', ((p.merit - RANK_AT[p.rank]) / (next - RANK_AT[p.rank])) * 100, 'merit', `${p.merit}/${next}`) : ''}${career(PROMOTE_AT.soldier)}
      <p class="note">공훈 ${PROMOTE_AT.soldier}이면 사단장으로 발탁됩니다. 하사부터 분대를 지휘합니다.</p>
      <div class="stack">${b ? '' : `<button class="go" data-k="hunt">${hunt ? '빨리감기 멈추기' : '다음 전투까지 빨리감기'}</button>`}
      ${raids.length ? raids.map((r) => `<button data-raid="${r}">${M.provs[r].name} 야간 습격 자원</button>`).join('') : `<p class="note">${p.raidAt > S.hour ? `습격은 ${p.raidAt - S.hour}시간 뒤 다시 자원할 수 있습니다.` : '맞닿은 적이 없어 습격할 곳이 없습니다.'}</p>`}</div>
      <h3 class="sec">우리 사단</h3>${divCard(d)}
      <label class="move">전출 <select id="transfer">${mine.map((x) => `<option value="${x.id}"${x.id === d.id ? ' selected' : ''}>${divLabel(x)}${x.alive ? ` (${fightNote(S, x)})` : ' (재편성)'}</option>`).join('')}</select></label>`;
  }
  const st = S.seats[p.seat];
  const trust = bar('신임', p.trust, p.trust < 30 ? 'low' : 'org');
  if (lv === 'D') {
    const d = S.divs[p.div], cs = S.seats[seatId(p.side, 'C', d.corps)];
    return `<h2>${divLabel(d)}장 ${esc(p.name)}</h2><p class="sub">상관은 ${d.corps + 1}군단장 ${esc(cs.name)}</p>${promo()}${battleBox()}
      ${d.order ? `<div class="order"><h3>상부 명령</h3><p>${M.provs[d.order.target].name} ${d.order.kind === 'attack' ? '방면으로 공격하라.' : '지역을 지켜라.'}</p><div class="row"><button data-k="obey">명령대로 이동</button><button data-k="seeorder">위치 보기</button></div></div>` : '<p class="note">아직 내려온 명령이 없습니다.</p>'}
      ${trust}${career(PROMOTE_AT.D)}<p class="note">명령을 계속 어기면 신임이 떨어지고, 0이 되면 병사로 강등됩니다.</p>${divCard(d)}
      <p class="note">지도에서 지역을 누르면 이동이나 공격을 지시합니다.</p>`;
  }
  if (lv === 'C') {
    const o = sd.obj[st.idx as CorpsNo];
    return `<h2>${st.idx + 1}군단장 ${esc(p.name)}</h2>${promo()}
      ${o ? `<div class="order"><h3>총사령부 명령</h3><p>${o.stance === 'attack' ? `${josa(M.provs[o.target].name, '을')} 점령하라.` : `${M.provs[o.target].name} 일대를 지켜라.`}</p></div>` : '<p class="note">아직 내려온 목표가 없습니다.</p>'}
      ${trust}${career(PROMOTE_AT.C)}
      <h3 class="sec">예하 사단 <small>눌러서 고른 뒤 지도에서 지역을 누르십시오</small></h3>
      ${mine.filter((d) => d.corps === st.idx).map((d) => divCard(d, d.alive ? `<div class="row"><button data-pick="${d.id}" aria-pressed="${view.picked.has(d.id)}">${view.picked.has(d.id) ? '선택됨' : '선택'}</button>${d.excuse ? `<button data-press="${d.id}">재촉하기</button>` : ''}</div>` : '')).join('')}`;
  }
  const PRE: [string, [number, number, number]][] = [['보병', [70, 15, 15]], ['균형', [40, 32, 28]], ['전차', [25, 60, 15]], ['포병', [25, 15, 60]]];
  return `<h2>총사령관 ${esc(p.name)}</h2><p class="sub">공장 ${factories(S, M, p.side)}곳, 폭격기 ${sd.air}/${AIR_MAX}</p>
    <h3 class="sec">생산</h3><div class="mix">${['보병', '전차', '포'].map((n, i) => `<span class="m${i}" style="flex:${sd.prod[i]}">${n} ${sd.prod[i]}%</span>`).join('')}</div>
    <div class="row seg">${PRE.map(([n, v]) => `<button data-prod="${v.join()}" aria-pressed="${v.every((x, i) => Math.abs(x - sd.prod[i]) < 2)}">${n}</button>`).join('')}</div>
    <p class="kit">재고: 보병 장비 ${Math.round(sd.stock[0])} · 전차 ${Math.round(sd.stock[1])} · 포 ${Math.round(sd.stock[2])}</p>
    <h3 class="sec">보충 우선</h3><div class="row seg">${[['고르게', ''], ['1군단', '0'], ['2군단', '1']].map(([n, v]) => `<button data-prio="${v}" aria-pressed="${String(sd.prio ?? '') === v}">${n}</button>`).join('')}</div>
    ${([0, 1] as CorpsNo[]).map((c) => {
      const o = sd.obj[c], cs = S.seats[seatId(p.side, 'C', c)];
      return `<h3 class="sec">${c + 1}군단 <small>${esc(cs.name)}</small></h3><p class="ord">${o ? `${M.provs[o.target].name} ${o.stance === 'attack' ? '점령' : '사수'}` : '목표 없음. 지도에서 지역을 눌러 정하십시오.'}</p>
      ${mine.filter((d) => d.corps === c).map((d) => `<details class="mini" data-d="${d.id}"${opened.has(d.id) ? ' open' : ''}><summary>${divLabel(d)} <small>${d.alive ? `${M.provs[d.loc].name}, ${fightNote(S, d)}` : '재편성'}</small>${d.alive ? `<i><b style="width:${Math.round(d.org)}%"></b></i>` : ''}</summary>${divCard(d, d.alive ? `<div class="row"><button data-press="${d.id}">재촉하기</button><button data-fire="${d.id}">사단장 해임</button></div>` : '')}</details>`).join('')}`;
    }).join('')}`;
}
const opened = new Set<number>();
function logs(): string {
  const p = S.player!, lv = playerLevel(S), c = lv === 'S' ? -1 : lv === 'C' ? S.seats[p.seat].idx : S.divs[p.div].corps;
  const xs = S.log.filter((l) => l.side === -1 || (l.side === p.side && (c < 0 || l.corps === -1 || l.corps === c))).slice(-60).reverse();
  return `<ol class="log">${xs.map((l) => { const k = clock(l.h); return `<li class="${l.kind}"><button data-go="${l.prov}"${l.prov < 0 ? ' disabled' : ''}><small>${k.day}일 ${k.hour}시${l.from ? ` · ${esc(l.from)}` : ''}</small>${esc(l.text)}</button></li>`; }).join('')}</ol>`;
}
function actBar(): string {
  const q = view.sel, p = S.player!, lv = playerLevel(S);
  if (lv === 'C' && q < 0 && view.picked.size) return `<div><p>${[...view.picked].map((i) => divLabel(S.divs[i])).join(', ')} 선택. 보낼 지역을 누르십시오.</p></div>`;
  if (q < 0) return '';
  const a = M.provs[q], see = visibleSet(S, M, p.side).has(q);
  const foes = see ? enemiesAt(S, q, p.side) : [], ours = divsAt(S, q, p.side);
  const est = foes.reduce((x, d) => x + (d.men + d.tanks * 2 + d.guns) * (0.4 + d.org / 166), 0);
  const info = `<p><b>${a.name}</b> ${TERRAIN_NAME[a.terrain]}${a.vp ? `, 도시 점수 ${a.vp}` : ''}. ${!see ? '시야 밖입니다.' : foes.length ? `적 사단 ${foes.length}개, ${est < 90 * foes.length ? '약해 보입니다.' : est < 145 * foes.length ? '보통입니다.' : '강해 보입니다.'}` : ours.length ? `아군 사단 ${ours.length}개.` : S.owner[q] === p.side ? '아군 지역입니다.' : '비어 있는 적 지역입니다.'}</p>`;
  const btn: string[] = [], enemy = S.owner[q] !== p.side;
  if (lv === 'S') {
    for (const c of [0, 1]) btn.push(`<button class="go" data-obj="${c}">${c + 1}군단 ${enemy ? '점령 목표로' : '사수 지점으로'}</button>`);
    if (foes.length) btn.push(`<button data-k="air"${S.sides[p.side].air ? '' : ' disabled'}>폭격 (${S.sides[p.side].air})</button>`);
  } else if (lv === 'C') {
    if (view.picked.size) btn.push(`<button class="go" data-k="order">${enemy ? '공격 명령' : '방어 명령'}</button>`);
    else btn.push('<span class="note">먼저 사단을 고르십시오.</span>');
    if (foes.length) btn.push('<button data-k="askair">폭격 요청</button>');
  } else if (lv === 'D') {
    const d = S.divs[p.div];
    if (d.alive) btn.push(d.loc === q ? '<button class="go" data-k="halt">정지, 참호 파기</button>' : `<button class="go" data-k="move">${foes.length ? '공격' : '이동'}</button>`);
    if (foes.length) btn.push('<button data-k="askair">폭격 요청</button>');
  }
  return `<div>${info}<div class="row">${btn.join('')}<button data-k="close">닫기</button></div></div>`;
}
const modalOpen = () => !app.querySelector<HTMLElement>('.modal')?.hidden;
function modal(): string {
  const p = S.player!;
  if (report) return `<h2>${report.title}</h2><ul>${report.lines.map((l) => `<li>${l}</li>`).join('')}</ul><button class="go" data-k="ok">확인</button>`;
  if (S.winner !== null) {
    const won = S.winner === p.side;
    return `<h2>${S.winner < 0 ? '휴전' : won ? '전쟁 승리' : '전쟁 패배'}</h2><p>${S.endReason}</p><p>${clock(S.hour).day}일 동안 싸웠습니다. 사살 ${p.kills}, 직접 싸운 전투 ${p.battles}회 중 ${p.wins}승.</p>
      <h3>지휘관들의 본모습</h3><ul class="reveal">${S.divs.filter((d) => d.side === p.side).map((d) => `<li><b>${divLabel(d)}</b> ${who(d)}</li>`).join('')}</ul>
      <button class="go" data-k="title">새 전쟁</button>`;
  }
  if (help) {
    const t: Record<Role, string> = {
      soldier: '소속 사단이 교전하면 시간이 멈추고 전투에 들어갈 수 있습니다. 기다리기 지루하면 빨리감기를 쓰거나 야간 습격에 자원하십시오.',
      D: '지도에서 지역을 누르면 사단을 움직입니다. 적이 있는 곳으로 가면 공격합니다. 교전 중에는 직접 최전선에 나갈 수도 있습니다.',
      C: '오른쪽 카드나 지도에서 사단을 고르고, 보낼 지역을 누르십시오. 사단장마다 성격이 달라 명령을 미루거나 거부할 수 있습니다.',
      S: '지도에서 지역을 눌러 군단에 목표를 주십시오. 실제 작전은 군단장이 짭니다. 생산과 폭격도 총사령관의 몫입니다.',
    };
    return `<h2>${ROLES.find((r) => r.r === playerLevel(S))!.n} 임무</h2><p>${t[playerLevel(S)]}</p><p>적 수도를 점령하거나 적의 도시 대부분을 빼앗으면 이깁니다. 40일이 지나면 도시 점수로 승패를 가립니다.</p>
      <p>보급은 수도와 이어진 땅에만 닿습니다. 길이 끊긴 사단은 빠르게 약해지고, 물러날 곳이 없으면 항복합니다.</p><button class="go" data-k="start">시작하기</button>`;
  }
  if (menu) return `<h2>메뉴</h2><p>진행 상황은 이 브라우저에 자동 저장됩니다.</p><h3>자리 바꾸기</h3><p>비운 자리는 봇이 이어받습니다. 공훈은 처음부터 쌓습니다.</p>
      <div class="stack">${ROLES.map((r) => `<button data-seat="${r.r}"${r.r === playerLevel(S) ? ' disabled' : ''}>${r.n}</button>`).join('')}</div>
      <div class="row"><button class="go" data-k="closemenu">돌아가기</button><button data-k="help">도움말</button><button data-k="title">전쟁 포기</button></div>`;
  return '';
}
let menu = false;
function refresh() {
  painted = performance.now();
  if (!S.player || !app.querySelector('.war')) return;
  const p = S.player, k = clock(S.hour);
  put('.date', `<b>${k.day}일차</b> ${String(k.hour).padStart(2, '0')}시`);
  put('.speed', ['정지', '보통', '빠름', '최고'].map((n, i) => `<button data-speed="${i}" aria-pressed="${speed === i && !hunt}">${n}</button>`).join(''));
  put('.score', `<span class="s0">${SIDE_SHORT[0]} <b>${vpOf(S, M, 0)}</b></span><span class="s1">${SIDE_SHORT[1]} <b>${vpOf(S, M, 1)}</b></span>`);
  const el = document.activeElement;
  if (!(el instanceof HTMLSelectElement && app.contains(el))) put('.panel', tab === 'cmd' ? panel() : logs());
  app.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  put('.act', actBar());
  const m = modal(), box = app.querySelector<HTMLElement>('.modal')!;
  put('.modal', m ? `<div>${m}</div>` : ''); box.hidden = !m;
  app.querySelector('.war')!.className = `war side${p.side}`;
}

// ───────── 입력 ─────────
function enter(prov: number, raid: boolean) {
  const setup = makeSetup(S, M, prov, raid);
  busy = true; speed = 0; hunt = false;
  playBattle(app, setup, (r) => {
    report = applyResult(S, M, setup, r);
    busy = false; last = performance.now(); store.set(); refresh();
  });
}
app.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b || !app.querySelector('.war') || b.closest('.tac')) return;
  const d = b.dataset, p = S.player!, q = view.sel;
  if (d.speed) { speed = Number(d.speed); hunt = false; }
  else if (d.tab) { tab = d.tab as typeof tab; app.querySelector('.panel')!.scrollTop = 0; }
  else if (d.go) { const n = Number(d.go); if (n >= 0) { view.sel = n; view.focus(n); } }
  else if (d.raid) return enter(Number(d.raid), true);
  else if (d.pick) { const i = Number(d.pick); if (view.picked.has(i)) view.picked.delete(i); else view.picked.add(i); }
  else if (d.press) return say(cmd({ t: 'press', div: Number(d.press) }));
  else if (d.fire) return say(cmd({ t: 'fire', div: Number(d.fire) }));
  else if (d.prod) return say(cmd({ t: 'prod', prod: d.prod.split(',').map(Number) as [number, number, number] }));
  else if (d.prio !== undefined) return say(cmd({ t: 'prio', corps: d.prio === '' ? null : Number(d.prio) as CorpsNo }));
  else if (d.obj) { const r = cmd({ t: 'objective', corps: Number(d.obj) as CorpsNo, target: q, stance: S.owner[q] === p.side ? 'defend' : 'attack' }); return say(r); }
  else if (d.seat) {
    const r = d.seat as Role, home = p.div >= 0 ? p.div % 8 : p.seat >= 0 && S.seats[p.seat].level === 'C' ? S.seats[p.seat].idx * 4 : 0;
    takeSeat(S, r, r === 'S' ? 0 : r === 'C' ? S.divs[home].corps : home);
    if (r === 'soldier') { p.merit = RANK_AT[p.rank]; }
    menu = false; help = true; view.picked.clear(); view.sel = -1;
  } else switch (d.k) {
    case 'in': view.zoom(1.35); break;
    case 'out': view.zoom(0.74); break;
    case 'home': view.focus(homeProv()); break;
    case 'menu': menu = true; break;
    case 'closemenu': menu = false; break;
    case 'help': menu = false; help = true; break;
    case 'start': help = false; if (S.hour === 0) speed = 1; break;
    case 'title': menu = false; help = false; report = null; store.clear(); return title();
    case 'ok': report = null; break;
    case 'close': view.sel = -1; break;
    case 'hunt': hunt = !hunt; speed = 0; break;
    case 'fight': { const x = joinable(S); if (x) return enter(x.prov, false); break; }
    case 'promote': {
      const o = p.offer!, home = p.div >= 0 ? p.div % 8 : 0;
      takeSeat(S, o, o === 'D' ? home : o === 'C' ? S.divs[p.div].corps : 0);
      log(S, { kind: 'career', side: p.side, text: `${josa(p.name, '이')} ${ROLES.find((r) => r.r === o)!.n}에 취임했습니다.` });
      view.picked.clear(); help = true; break;
    }
    case 'stay': p.offer = null; p.merit = Math.round(p.merit * 0.7); break;
    case 'obey': { const o = S.divs[p.div].order; if (o) return say(cmd({ t: 'move', div: p.div, target: o.target })); break; }
    case 'seeorder': { const o = S.divs[p.div].order; if (o) { view.sel = o.target; view.focus(o.target); } break; }
    case 'move': { const r = cmd({ t: 'move', div: p.div, target: q }); if (r.ok) view.sel = -1; return say(r); }
    case 'halt': { const r = cmd({ t: 'halt', div: p.div }); view.sel = -1; return say(r); }
    case 'air': return say(cmd({ t: 'air', prov: q }));
    case 'askair': return say(cmd({ t: 'askAir', prov: q }));
    case 'order': {
      let r: Result = { ok: true, msg: '' };
      for (const i of view.picked) r = cmd({ t: 'order', div: i, kind: S.owner[q] === p.side ? 'hold' : 'attack', target: q });
      if (view.picked.size > 1 && r.ok) r = { ok: true, msg: `사단 ${view.picked.size}개에 명령을 보냈습니다.` };
      view.picked.clear(); view.sel = -1; return say(r);
    }
  }
  refresh();
});
app.addEventListener('change', (e) => {
  const t = e.target as HTMLSelectElement;
  if (t.id !== 'transfer') return;
  S.player!.div = Number(t.value); askedBattle = -1; t.blur();
  view.focus(homeProv()); toast(`${josa(divLabel(S.divs[S.player!.div]), '으로')} 옮겼습니다.`); refresh();
});
app.addEventListener('toggle', (e) => { const t = e.target as HTMLDetailsElement; if (t.dataset?.d) { if (t.open) opened.add(Number(t.dataset.d)); else opened.delete(Number(t.dataset.d)); } }, true);
addEventListener('keydown', (e) => {
  if (busy || !app.querySelector('.war') || modalOpen() || e.target instanceof HTMLSelectElement) return;
  if (e.code === 'Space') { e.preventDefault(); speed = speed ? 0 : 1; hunt = false; refresh(); }
  if (/^Digit[1-3]$/.test(e.code)) { speed = Number(e.code.slice(5)); hunt = false; refresh(); }
});
addEventListener('pagehide', () => { if (app.querySelector('.war') && S.winner === null) store.set(); });

const start = (d: unknown) => { const s = d as State | null; if (s && s.v === 1 && s.player) resumeWar(s); else title(); };
hot?.snapshot?.(() => (S?.player ? S : {}));
if (hot?.ready) hot.ready(start); else start(hot?.data ?? null);
(window as unknown as { warsim: unknown }).warsim = { get state() { return S; }, get map() { return M; }, get view() { return view; } };
