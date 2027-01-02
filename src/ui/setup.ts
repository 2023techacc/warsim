import { clock, divLabel, divsOf, newState, step } from '../sim/engine';
import { makeMap } from '../sim/map';
import { CUSTOM, LEVELS, MODES, ODD, SHAPES, SIZES, WILD, modeWith } from '../sim/modes';
import { TERRAIN_NAME, esc } from '../sim/text';
import type { Rules, ShapeId, State, WorldMap } from '../sim/types';
import { KINDS } from '../tac/types';
import { buildWar, type Mission, type Camp } from '../sim/campaign';
import { campFoot, campForm, current, type CampView } from './campaign';
import { Atlas, worldNote } from './atlas';
import { MapView } from './mapView';
import { quickRulesForm, rulesForm, rulesNote, type Who } from './rules';
import { mayNation } from './rulesEdit';
import type { Cfg, Pick, Role } from './session';
import { app, cx, fresh, press, put, typing, type Screen } from './shell';

export const ROLES: { r: Role; n: string; d: string }[] = [
  { r: 'S', n: '총사령관', d: '생산과 폭격을 정하고 두 군단에 목표를 내립니다.' },
  { r: 'C', n: '군단장', d: '예하 사단에 공격과 방어를 명령합니다.' },
  { r: 'D', n: '사단장', d: '사단 하나를 직접 움직입니다. 명령을 어길 수도 있습니다.' },
  { r: 'soldier', n: '병사', d: '총을 들고 전투에 들어갑니다. 공을 세우면 사단장까지 오릅니다.' },
];
const WATCH = { r: 'watch' as Role, n: '관전', d: '싸우지 않고 지켜봅니다. 모든 나라의 전황과 전투가 보입니다.' };
export const roleName = (r: Role) => (r === 'watch' ? WATCH : ROLES.find((x) => x.r === r)!).n;
/** 전투만 할 때 싸울지 볼지 */
const joinOr = (k: Pick) => fs('참가', `<div class="chips fit"><button type="button" data-set="role" data-v="soldier" ${press(k.role !== 'watch')}>싸우기</button><button type="button" data-set="role" data-v="watch" ${press(k.role === 'watch')}>관전</button></div>${k.role === 'watch' ? '<p class="note">싸우지 않고 지켜봅니다. 모두 관전하면 봇끼리 싸웁니다.</p>' : ''}`);
export type Tab = 'camp' | 'war' | 'quick' | 'custom' | 'net' | 'drill';
const pickLv = (k: 'level' | 'ally', cur: number) => chips(k, LEVELS.map((l) => [String(l.id), l.name]), String(cur));
/** 혼자 관전하면 모든 나라가 같은 난이도를 쓴다. */
const level = (c: Cfg, all = false) => all ? fs('봇 난이도', `${pickLv('level', c.level)}<p class="note">${LEVELS[c.level].desc} 나라마다 다르게 하려면 아래 세부 설정에서 정하십시오.</p>`) : `${fs('상대 봇 난이도', `${pickLv('level', c.level)}<p class="note">${LEVELS[c.level].desc}</p>`)}${fs('우리 편 봇 난이도', `${pickLv('ally', c.ally)}${c.ally === c.level ? '' : `<p class="note">${LEVELS[c.ally].desc}</p>`}`)}`;
const levels = (c: Cfg) => `상대 봇 ${LEVELS[c.level].name}, 우리 편 봇 ${LEVELS[c.ally].name}`;
/** 미리보기는 가볍게 돌려야 해서 봇을 모두 보통으로 둔다. */
const calm = (r: Rules | null): Rules | null => r && { ...r, nations: r.nations.map((n) => ({ ...n, bot: 1, seats: {}, plats: {} })) };
const inArtifact = 'claude' in window;
export const PAGES = 'https://2023techacc.github.io/warsim/';

/** 배경 지도. 고른 모드와 지도를 미리 보여 주고, 그 위에서 봇끼리 싸운다. */
class Preview {
  S!: State; key = ''; private a = 0; private still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private make: () => State = () => this.S;
  /** 캠페인 임무의 지도. 전투 임무면 그 일대의 전선을 보여 준다. */
  camp(m: Mission, c: Camp) {
    const key = `${m.id} ${JSON.stringify([c.done, c.up, c.lv === 0])}`;
    if (key === this.key) return;
    this.key = key;
    if (m.t === 'war') { this.make = () => buildWar(m, { ...c, lv: c.lv && 1 }).S; this.show(makeMap(m.seed, m.shape), this.make()); }
    else { const M = makeMap(m.seed, m.shape); let n = m.seed; this.make = () => newState(M, n++, 'classic', 1); this.show(M, this.make()); }
  }
  private show(M: WorldMap, S: State) {
    const old = cx.view;
    this.S = S;
    // 나라만 바뀌었으면 지형 그림은 다시 그리지 않는다.
    if (old && old.M.seed === M.seed && old.M.shape === M.shape && old.M.size === M.size) old.M = M;
    else { old?.destroy(); cx.view = new MapView(app.querySelector<HTMLCanvasElement>('canvas.bg')!, M, false); }
    cx.view!.goals = S.goal?.provs ?? [];
  }
  sync(c: Cfg) {
    const key = `${c.mode} ${c.shape} ${c.size} ${c.seed} ${JSON.stringify([calm(c.rules), c.world])}`;
    if (key === this.key) return;
    this.key = key;
    const M = makeMap(c.seed, c.shape, c.world, c.size), S = newState(M, c.seed, c.mode, 1, calm(c.rules));
    this.make = () => newState(M, (this.S.seed + 1) | 0, this.S.mode, 1, this.S.rules);
    for (let i = 0; i < 24; i++) step(S, M);
    this.show(M, S);
  }
  draw(dt: number) {
    const v = cx.view!;
    this.a += this.still ? 0 : dt;
    if (this.a > 0.5) { this.a = 0; step(this.S, v.M); if (this.S.winner !== null) this.S = this.make(); }
    v.draw(this.S, -1, dt);
  }
}
const chips = (name: string, xs: [string, string][], cur: string) => `<div class="chips">${xs.map(([v, n]) => `<button type="button" data-set="${name}" data-v="${v}" ${press(v === cur)}>${n}</button>`).join('')}</div>`;
const shapes = (xs: ShapeId[], c: Cfg) => chips('shape', xs.map((x) => [x, SHAPES[x].name]), c.shape);
const sizeName = (c: Cfg) => (WILD[c.shape] ? ` ${SIZES[c.size].name}` : '');
const fs = (legend: string, body: string, cls = '') => `<fieldset class="${cls}"><legend>${legend}</legend>${body}</fieldset>`;

/** 지금 이 화면에서 고칠 수 있는 나라 */
function whoCan(c: Cfg, n: number): Who {
  const ses = cx.ses?.multi ? cx.ses : null, all = Array.from({ length: n }, (_, i) => i);
  return ses ? { can: all.filter((i) => mayNation(c, ses.people, ses.me, i)), host: ses.boss, share: c.share } : { can: all, host: true, share: false };
}
/** 각자 짤 때는 방장도 남이 짠 것을 요약으로 본다. */
const others = (c: Cfg, quick: boolean) => (c.share ? rulesNote(c, quick) : '');

function warForm(c: Cfg, k: Pick, S: State, locked: boolean, /** 관전을 고를 수 있는지 */ see: boolean): string {
  const m = modeWith(c.mode, c.world, c.size), custom = m.id === 'custom', t = m.team;
  const mates = m.nations.filter((_, i) => i !== k.side && t[i] === t[k.side]).map((n) => n.short);
  const spy = k.role === 'watch', units = k.role === 'S' ? ['총사령부'] : k.role === 'C' ? ['1군단', '2군단'] : divsOf(S, k.side).map(divLabel);
  const top = locked ? `<div class="ops"><b>${m.name}, ${SHAPES[c.shape].name}${sizeName(c)}</b><p>${levels(c)}</p>${custom ? worldNote(c) : `<p>${m.desc}</p>`}</div>${rulesNote(c, false)}`
    : `${fs('모드', `${chips('mode', (c.custom ? [...MODES, CUSTOM] : MODES).map((x) => [x.id, x.name]), c.mode)}<p class="desc">${m.desc}</p>`)}
    ${fs('지도', `${shapes(m.shapes.filter((x) => !ODD.includes(x)), c)}${custom ? '' : '<p class="sub2">나라마다 조건이 다른 지도</p>'}${shapes(m.shapes.filter((x) => ODD.includes(x)), c)}<p class="note">${SHAPES[c.shape].desc}</p>${WILD[c.shape] ? `<p class="sub2">크기</p>${chips('size', SIZES.map((z, i) => [String(i), z.name]), String(c.size))}<p class="note">크기에 맞춰 도시 수, 기본 사단 수, 전쟁 기간(지금 ${c.rules?.days ?? m.days}일)도 달라집니다.</p>` : ''}<button type="button" data-set="seed" data-v="1">지도 다시 뽑기</button>`)}
    ${custom ? fs('나라 구성', `<button type="button" class="go" data-go="atlas">지도에서 나라 나누기</button>${worldNote(c)}`) : ''}`;
  return `${top}
    ${locked ? '' : level(c, spy && !cx.ses)}
    ${spy ? '' : fs('나라', `<div class="chips fit">${m.nations.map((n, i) => `<button type="button" class="n${i}" data-set="side" data-v="${i}" ${press(i === k.side)}>${m.nations.length > 4 ? n.short : n.name}</button>`).join('')}</div>${mates.length ? `<p class="note">${m.nations[k.side].short}의 동맹은 ${mates.join(', ')}입니다.</p>` : ''}`, 'nat')}
    ${fs('자리', (see ? [...ROLES, WATCH] : ROLES).map((r) => `<button type="button" data-set="role" data-v="${r.r}" ${press(r.r === k.role)}><b>${r.n}</b><span>${r.d}</span></button>`).join(''), 'roles')}
    ${spy ? '' : `<label>부대<select data-set="idx"${units.length < 2 ? ' disabled' : ''}>${units.map((u, i) => `<option value="${i}"${i === k.idx ? ' selected' : ''}>${u}</option>`).join('')}</select></label>`}
    ${locked ? '' : others(c, false)}${c.custom ? rulesForm(c, whoCan(c, m.nations.length)) : ''}`;
}
function quickForm(c: Cfg, k: Pick, locked: boolean): string {
  const atk = c.attacker === k.side, spy = k.role === 'watch', names = ['벨로아', '카르덴'];
  if (locked) return `<div class="ops"><b>${KINDS[c.tac].name}, ${TERRAIN_NAME[c.terrain]}</b><p>${levels(c)}</p><p>${KINDS[c.tac].desc}</p></div>${rulesNote(c, true)}${c.custom ? quickRulesForm(c, whoCan(c, 2)) : ''}`;
  return `${fs('전투 종류', `${chips('tac', Object.entries(KINDS).map(([v, x]) => [v, x.name]), c.tac)}<p class="desc">${KINDS[c.tac].desc}</p>`)}
    ${fs('지형', chips('terrain', Object.entries(TERRAIN_NAME).filter(([t]) => c.tac !== 'ambush' || t !== 'city'), c.terrain))}
    ${level(c, spy && !cx.ses)}
    ${c.tac === 'control' ? '' : spy ? fs('공격하는 쪽', `<div class="chips fit">${names.map((n, i) => `<button type="button" class="n${i}" data-set="atk" data-v="${i === k.side ? 1 : 0}" ${press(c.attacker === i)}>${n}</button>`).join('')}</div>`, 'nat') : fs('역할', `<div class="chips fit"><button type="button" data-set="atk" data-v="1" ${press(atk)}>공격</button><button type="button" data-set="atk" data-v="0" ${press(!atk)}>방어</button></div>`)}
    ${others(c, true)}${c.custom ? quickRulesForm(c, whoCan(c, 2)) : ''}`;
}

export interface SetupHost {
  cfg(): Cfg; pick(): Pick; name(): string; tab(): Tab; saved(): State | null; camp(): CampView; lobby(): boolean; error(): string; busy(): string; code(): string; /** 마친 훈련 */ trained(k: 'drill' | 'lesson'): boolean; /** 처음 온 사람인지 */ newbie(): boolean; /** 초대 링크로 들어왔는지 */ invited(): boolean;
  set(k: string, v: string): string | void; go(what: string, arg?: string): void;
}
export function setupScreen(h: SetupHost): Screen {
  cx.view?.destroy(); cx.view = null; fresh();
  const pv = new Preview(), lobby = h.lobby();
  let atlas: Atlas | null = null;
  app.innerHTML = `<main class="title"><canvas class="bg" aria-hidden="true"></canvas><form class="start">
    ${lobby ? '<div class="topline"><h1>대기실</h1><button type="button" data-go="codex">도감</button></div><div class="code"></div><ul class="people"></ul>' : `<div class="topline"><h1>장군과 병사</h1><button type="button" data-go="codex">도감</button></div><p class="lead">한 자리는 당신이, 나머지는 성격이 다른 봇이 맡습니다.</p><nav class="tabs"></nav><div class="tip"></div>`}
    <div class="stack opt"></div>
    ${lobby ? '<ul class="lines"></ul><div class="talk"><input name="talk" maxlength="120" placeholder="할 말" aria-label="할 말" autocomplete="off"><button type="button" data-go="talk">보내기</button></div>'
      : `<label>이름<input name="who" maxlength="12" placeholder="무명" autocomplete="off" value="${esc(h.name())}"></label>`}
    <div class="stack net"></div>
    <p class="toast" role="status"></p><p class="err" role="alert" hidden></p>
    <div class="row foot"></div></form></main>`;
  const form = app.querySelector('form')!;
  const drills = () => ([['drill', '전투 훈련', '병사가 되어 이동, 사격, 엄폐, 수류탄, 폭격, 분대 지휘를 차례로 익힙니다.'], ['lesson', '지휘 훈련', '사단장과 군단장이 되어 지도에서 부대를 움직이고 공격합니다.']] as const)
    .map(([k, n, d]) => `<div class="ops"><b>${n}${h.trained(k) ? ' <small>마침</small>' : ''}</b><p>${d}</p><button type="button" class="${h.trained(k) ? '' : 'go'}" data-go="${k}">${h.trained(k) ? '다시 하기' : '시작하기'}</button></div>`).join('');
  const refresh = () => {
    const c = h.cfg(), k = h.pick(), ses = cx.ses, tab = h.tab(), guest = ses?.role === 'guest', busy = h.busy();
    if (atlas) { atlas.refresh(); if (atlas) return; }
    const camp = !lobby && tab === 'camp';
    if (camp) pv.camp(current(h.camp()), h.camp().c); else pv.sync(c);
    const quick = lobby || tab === 'custom' ? c.kind === 'quick' : tab === 'quick';
    const head = (lobby && !guest) || tab === 'custom' && !lobby ? `${tab === 'custom' && !lobby ? '<p class="desc">나라, 지휘관, 소대, 분대까지 원하는 대로 바꿔 봅니다.</p>' : ''}${fs('무엇을 할까요', chips('kind', [['war', '전쟁'], ['quick', '바로 전투']], c.kind))}${lobby ? fs('규칙', `${chips('custom', [['0', '기본'], ['1', '커스텀']], c.custom ? '1' : '0')}<p class="note">${c.custom ? '아래에서 세부 설정과 직접 구성을 쓸 수 있습니다.' : '커스텀을 고르면 나라, 지휘관, 분대까지 바꿀 수 있습니다.'}</p>`) : ''}${lobby && c.custom ? fs('세부 설정은 누가 짤까요', `${chips('share', [['0', '방장만'], ['1', '각자 자기 나라']], c.share ? '1' : '0')}<p class="note">${c.share ? '사람이 있는 나라는 그 나라 사람이 짭니다. 빈 나라와 공통 규칙은 방장이 정합니다.' : '손님은 바뀐 것의 요약만 봅니다.'}</p>`) : ''}` : '';
    const join = (lobby || tab === 'custom') && quick ? joinOr(k) : '', side = join && k.role !== 'watch' ? fs('편', `<div class="chips fit">${['벨로아', '카르덴'].map((n, i) => `<button type="button" class="n${i}" data-set="side" data-v="${i}" ${press(i === k.side)}>${n}</button>`).join('')}</div>`, 'nat') : '';
    if (!typing() || !document.activeElement?.closest('.opt')) put('.opt', camp ? campForm(h.camp()) : !lobby && tab === 'net' ? '' : !lobby && tab === 'drill' ? drills() : head + join + side + (quick ? quickForm(c, k, guest) : warForm(c, k, pv.S, guest, lobby || tab === 'custom')));
    const err = app.querySelector<HTMLElement>('.err')!;
    err.textContent = h.error(); err.hidden = !h.error();
    if (!lobby) {
      put('.tabs', ([['camp', '캠페인'], ['war', '전쟁'], ['quick', '바로 전투'], ['custom', '커스텀'], ['net', '친구와 하기'], ['drill', '훈련']] as const).map(([v, n]) => `<button type="button" data-set="tab" data-v="${v}" ${press(v === tab)}>${n}</button>`).join(''));
      const s = h.saved(), hostBtn = `<button type="button"${h.invited() ? '' : ' class="go"'} data-go="host"${busy ? ' disabled' : ''}>${busy === 'host' ? '방을 만드는 중' : h.invited() ? '내 방 만들기' : '방 만들기'}</button>`;
      if (!typing()) put('.net', tab !== 'net' ? '' : inArtifact
        ? `<p>친구와 하기는 브라우저끼리 직접 연결하는 방식이라 이 화면에서는 막혀 있습니다. 깃허브 페이지에서 여십시오.</p><p class="note">${PAGES}</p>`
        : `<p class="desc">방을 만든 사람의 브라우저가 게임을 돌리고, 친구들은 코드나 링크로 들어옵니다. 함께 지휘하거나 같은 전장에서 싸울 수 있습니다.</p>
          ${h.invited() ? '' : hostBtn}
          <div class="joinrow"><input name="room" maxlength="6" placeholder="방 코드 6자리" aria-label="방 코드" autocomplete="off" value="${esc(h.code())}"><button type="button"${h.invited() ? ' class="go"' : ''} data-go="join"${busy ? ' disabled' : ''}>${busy === 'join' ? '연결하는 중' : '들어가기'}</button></div>${h.invited() ? hostBtn : ''}`);
      put('.tip', h.newbie() && tab !== 'drill' ? '<button type="button" data-set="tab" data-v="drill">처음이면 훈련부터 해 보십시오</button>' : '');
      put('.foot', camp ? campFoot(h.camp()) : tab === 'net' || tab === 'drill' ? '' : `<button class="go" type="submit">${quick ? '전투 시작' : '전선으로'}</button>${tab === 'war' && s ? `<button type="button" data-go="load">이어하기 (${clock(s.hour).day}일차)</button>` : ''}`);
      return;
    }
    put('.code', `<span>방 코드</span><b>${ses!.code}</b><button type="button" data-go="copy">링크 복사</button>`);
    const m = modeWith(c.mode, c.world, c.size);
    put('.people', ses!.people.map((p) => `<li><b class="${p.pick.role === 'watch' ? '' : `n${p.pick.side}`}">${esc(p.name)}${p.id === ses!.me ? ' (나)' : p.host ? ' (방장)' : ''}</b><span>${p.pick.role === 'watch' ? '관전' : quick ? (p.pick.side ? '카르덴' : '벨로아') : `${m.nations[p.pick.side]?.short ?? ''} ${p.pick.role === 'C' ? `${p.pick.idx + 1}군단장` : p.pick.role === 'S' ? '총사령관' : `제${p.pick.idx + 1}사단 ${p.pick.role === 'D' ? '사단장' : '병사'}`}`}</span></li>`).join(''));
    put('.lines', ses!.chat.slice(-20).map((x) => `<li><b>${esc(x.from)}</b>${esc(x.text)}</li>`).join(''));
    put('.foot', `${ses!.started && ses!.live ? '<button type="button" class="go" data-go="watch">진행 중인 전투 관전하기</button>' : guest ? '<p class="note">방장이 시작하기를 기다리고 있습니다.</p>' : `<button class="go" type="submit">${quick ? '전투 시작' : '전쟁 시작'}</button>`}<button type="button" data-go="leave">나가기</button>`);
  };
  form.onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.go === 'atlas') {
      const close = () => { atlas?.destroy(); atlas = null; refresh(); form.querySelector<HTMLElement>('[data-go=atlas]')?.focus({ preventScroll: true }); };
      atlas ??= new Atlas(app.querySelector('main')!, h.cfg, (v) => h.set('world', v) ?? '', close);
      return;
    }
    if (b?.dataset.set) h.set(b.dataset.set, b.dataset.v!);
    if (b?.dataset.go) h.go(b.dataset.go, b.dataset.go === 'talk' ? talk() : b.dataset.go === 'join' ? form.querySelector<HTMLInputElement>('[name=room]')!.value : undefined);
  };
  const talk = () => { const i = form.querySelector<HTMLInputElement>('[name=talk]')!, v = i.value; i.value = ''; return v; };
  form.onchange = (e) => { const t = e.target as HTMLSelectElement; if (t.dataset.set) { t.blur(); h.set(t.dataset.set, t.value); } };
  form.oninput = (e) => { const t = e.target as HTMLInputElement; if (t.name === 'who') h.set('name', t.value); if (t.name === 'room') h.set('room', t.value); };
  form.onkeydown = (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key !== 'Enter' || e.isComposing || !t.name) return;
    if (t.name === 'talk') { e.preventDefault(); h.go('talk', talk()); }
    if (t.name === 'room') { e.preventDefault(); h.go('join', t.value); }
  };
  form.onsubmit = (e) => { e.preventDefault(); h.go('start'); };
  let tt = 0;
  const toast = (m: string) => { app.querySelector('.toast')!.textContent = m; tt = 4; };
  refresh();
  return { refresh, toast, draw(dt) { if (tt > 0 && (tt -= dt) <= 0) app.querySelector('.toast')!.textContent = ''; if (atlas) atlas.draw(dt); else pv.draw(dt); } };
}
