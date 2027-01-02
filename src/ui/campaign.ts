import { LAST, MISSIONS, PARTS, UPS, UP_MAX, bonusText, cleanCamp, earned, isOpen, missionOf, newCamp, partOf, perksFor, spent, starsOf, stepOf, upCost, type Camp, type Mission, type Score } from '../sim/campaign';
import { clock, upgrade } from '../sim/engine';
import { LEVELS } from '../sim/modes';
import { PLATOONS } from '../sim/platoon';
import { TERRAIN_NAME, esc, josa } from '../sim/text';
import type { State, WorldMap } from '../sim/types';
import { KINDS } from '../tac/types';
import { press, storage } from './shell';

/** 캠페인 진행과, 하다 만 지도 임무. 보통 전쟁의 저장과는 따로 둔다. */
const KEY = 'warsim.camp', SAVE = 'warsim.camp.war';
const parse = (s: string | null): unknown => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
export const loadCamp = (): Camp => cleanCamp(parse(storage.get(KEY)));
export const saveCamp = (c: Camp) => storage.set(KEY, JSON.stringify(c));
export function loadCampWar(): State | null {
  try { const s = upgrade(parse(storage.get(SAVE))), m = missionOf(s?.camp); return s && m?.t === 'war' && s.goal && s.winner === null && s.players.length ? s : null; } catch { return null; }
}
export const saveCampWar = (s: State) => storage.set(SAVE, JSON.stringify(s));
export const dropCampWar = () => storage.drop(SAVE);

/** 첫 화면의 캠페인 탭이 보여 주는 것 */
export interface CampView { c: Camp; sel: string; /** 펼쳐 둔 부 */ part: number; saved: State | null; /** 처음부터 다시 하기를 한 번 눌렀는지 */ wipe: boolean }
export const campView = (): CampView => ({ c: loadCamp(), sel: '', part: -1, saved: loadCampWar(), wipe: false });
/** 고른 임무. 고르지 않았거나 잠겨 있으면 지금 할 차례 */
export function current(v: CampView): Mission {
  const m = missionOf(v.sel);
  return m && isOpen(v.c, m) ? m : MISSIONS.find((x) => x.step === Math.min(LAST, stepOf(v.c)))!;
}
export function editCamp(v: CampView, cmd: string) {
  const [k, a] = cmd.split(':');
  if (k !== 'wipe') v.wipe = false;
  switch (k) {
    case 'sel': v.sel = a; v.part = -1; return;
    case 'part': { const i = Number(a), f = MISSIONS.filter((m) => PARTS.indexOf(partOf(m.step)) === i && isOpen(v.c, m)); if (f.length) { v.part = i; if (!f.includes(current(v))) v.sel = (f.find((m) => !v.c.done[m.id]) ?? f[0]).id; } return; }
    case 'lv': v.c = cleanCamp({ ...v.c, lv: Number(a) }); break;
    case 'plat': v.c = cleanCamp({ ...v.c, plat: a }); break;
    case 'up': { const n = v.c.up[a as 'men']; if (n !== undefined && n < UP_MAX && earned(v.c) - spent(v.c) >= upCost(n)) v.c.up[a as 'men']++; break; }
    case 'free': v.c.up = newCamp().up; break;
    case 'wipe': if (!v.wipe) { v.wipe = true; return; } Object.assign(v, { c: { ...newCamp(), lv: v.c.lv }, sel: '', part: -1, saved: null, wipe: false }); dropCampWar(); break;
  }
  saveCamp(v.c);
}

const stars = (n: number, all = 3) => `<span class="st" role="img" aria-label="별 ${all}개 중 ${n}개">${'★'.repeat(n)}<i>${'★'.repeat(all - n)}</i></span>`;
const goals = (m: Mission) => ['임무 완수', ...m.bonus.map(bonusText)];
const kindOf = (m: Mission) => (m.t === 'battle' ? `전투, ${KINDS[m.kind].name} ${m.atk ? (m.kind === 'control' ? '' : '공격') : '방어'}`.trim() + `, ${TERRAIN_NAME[m.terrain]}` : `지도, ${m.role === 'D' ? '사단장' : m.role === 'C' ? '군단장' : '총사령관'}`);

export function campForm(v: CampView): string {
  const c = v.c, m = current(v), step = stepOf(c), part = v.part >= 0 ? v.part : PARTS.indexOf(partOf(m.step)), have = earned(c) - spent(c), perks = perksFor(c, m);
  const list = MISSIONS.filter((x) => PARTS.indexOf(partOf(x.step)) === part), fork = MISSIONS.filter((x) => x.step === m.step).length > 1, d = c.done[m.id];
  return `${step > LAST ? '<div class="ops"><b>전쟁이 끝났습니다</b><p>이병은 총사령관이 되어 돌아왔습니다. 남은 별을 모으거나 난이도를 올려 다시 싸울 수 있습니다.</p></div>' : ''}
    <div class="parts">${PARTS.map((p, i) => `<button type="button" data-set="camp" data-v="part:${i}" ${press(i === part)}${p.from > step ? ' disabled' : ''}>${p.name.slice(0, 2)}<small>${p.rank}</small></button>`).join('')}</div>
    <div class="missions">${list.map((x) => { const on = isOpen(c, x); return `<button type="button" data-set="camp" data-v="sel:${x.id}" ${press(x === m)}${on ? '' : ' disabled'}><b>${x.step}</b><span>${on ? x.name : '아직 모르는 임무'}</span>${on ? stars(starsOf(c, x.id)) : ''}</button>`; }).join('')}</div>
    <div class="ops brief"><b>${m.name}</b><small>${kindOf(m)}</small><p>${m.brief}</p><p><strong>${m.aim}</strong></p>
      <ul>${goals(m).map((g, i) => `<li class="${d?.[i] ? 'ok' : ''}">${stars(d?.[i] ? 1 : 0, 1)} ${g}</li>`).join('')}</ul>
      ${fork ? '<p class="note">갈림길입니다. 둘 중 하나만 깨도 다음으로 넘어가고, 둘 다 깨면 이점도 둘 다 받습니다.</p>' : ''}${m.perk ? `<p class="note">깨면: ${m.perk}.</p>` : ''}${perks.length ? `<p class="perk">앞선 임무의 이점: ${perks.join('. ')}.</p>` : ''}
      ${(c.lost[m.id] ?? 0) > 1 ? '<p class="note">잘 풀리지 않으면 난이도를 낮추거나 아래에서 별로 부대를 강화해 보십시오.</p>' : ''}</div>
    <fieldset><legend>상대 봇 난이도</legend><div class="chips fit">${LEVELS.map((l) => `<button type="button" data-set="camp" data-v="lv:${l.id}" ${press(l.id === c.lv)}>${l.name}</button>`).join('')}</div><p class="note">우리 편 봇은 늘 보통입니다.${c.lv ? '' : ' 쉬움에서는 지도 임무의 아군이 조금 더 셉니다.'}</p></fieldset>
    <fieldset><legend>우리 소대</legend><div class="chips fit">${PLATOONS.map((p) => `<button type="button" data-set="camp" data-v="plat:${p.id}" ${press(p.id === c.plat)}>${p.name}</button>`).join('')}</div></fieldset>
    <fieldset><legend>부대 강화, 쓸 수 있는 별 ${have}개 (모은 별 ${earned(c)}/${MISSIONS.length * 3})</legend>
      <div class="ups">${UPS.map((u) => { const n = c.up[u.id]; return `<div><b>${u.name} <small>${n}/${UP_MAX}</small></b><span>전투: ${u.battle}<br>지도: ${u.war}</span><button type="button" data-set="camp" data-v="up:${u.id}"${n >= UP_MAX || have < upCost(n) ? ' disabled' : ''}>${n >= UP_MAX ? '끝까지 올림' : `별 ${upCost(n)}개`}</button></div>`; }).join('')}</div>
      <p class="note">강화는 단계마다 쌓이고, 언제든 되돌릴 수 있습니다.</p>${v.saved && m.t === 'war' ? '<p class="note">지도 임무를 새로 시작하면 진행 중이던 지도 임무는 지워집니다.</p>' : ''}
      <div class="row"><button type="button" data-set="camp" data-v="free:"${spent(c) ? '' : ' disabled'}>강화 되돌리기</button><button type="button" data-set="camp" data-v="wipe:"${earned(c) || v.saved ? '' : ' disabled'}>${v.wipe ? '정말 모두 지우기' : '캠페인 처음부터'}</button></div></fieldset>`;
}
export function campFoot(v: CampView): string {
  const m = current(v), s = v.saved, same = s?.camp === m.id;
  return `${s ? `<button${same ? ' class="go"' : ''} type="button" data-go="camp">이어하기${same ? '' : `: ${missionOf(s.camp)!.name}`} (${clock(s.hour).day}일차)</button>` : ''}<button${same ? '' : ' class="go"'} type="submit">${same ? '처음부터' : '임무 시작'}</button>`;
}

/** 임무 시작 전 설명 */
export const briefing = (m: Mission) => `<h2>${m.name}</h2><p>${m.brief}</p><p><strong>${m.aim}</strong></p><ul class="aims">${m.bonus.map((b) => `<li>추가 목표: ${bonusText(b)}</li>`).join('')}</ul>`;
/** 임무가 끝난 뒤. key는 그 화면이 단추를 알아보는 이름 */
export function resultCard(s: Score, c: Camp, key: string, why: string, /** 전투 기록 */ stats = ''): string {
  const m = missionOf(s.id)!, last = m.step === LAST;
  return `<h2>${s.won ? (last ? '전쟁이 끝났습니다' : '임무 완수') : '임무 실패'}</h2>${why ? `<p>${esc(why)}</p>` : ''}${s.won ? `<p>${m.after}</p>` : ''}
    <ul class="aims">${goals(m).map((g, i) => `<li class="${s.stars[i] ? 'ok' : ''}">${stars(s.stars[i] ? 1 : 0, 1)} ${g}</li>`).join('')}</ul>${stats}
    ${s.won ? `<p>${s.fresh ? `별 ${s.fresh}개를 새로 얻었습니다.` : '이미 얻은 별입니다.'} 쓸 수 있는 별은 ${earned(c) - spent(c)}개입니다.</p>${m.perk && !last ? `<p class="perk">이점: ${m.perk}.</p>` : ''}` : (c.lost[m.id] ?? 0) > 1 ? '<p class="note">난이도를 낮추거나, 모은 별로 부대를 강화해 보십시오.</p>' : ''}
    <div class="row">${s.won ? `<button class="go" data-k="${key}">${last ? '처음 화면으로' : '다음 임무로'}</button><button data-k="${key}" data-to="retry">다시 하기</button>` : `<button class="go" data-k="${key}" data-to="retry">다시 하기</button><button data-k="${key}">임무 목록으로</button>`}</div>`;
}

const left = (S: State, until: number) => { const h = Math.max(0, until - S.hour); return h > 48 ? `${Math.ceil(h / 24)}일` : `${h}시간`; };
/** 지도 임무 중에 늘 보이는 목표 */
export function goalBox(S: State, M: WorldMap): string {
  const g = S.goal, m = missionOf(S.camp);
  if (!g || !m) return '';
  const names = g.provs.map((q) => `<button data-go="${q}">${M.provs[q].name}${g.t === 'take' ? (S.team[S.owner[q]] === S.team[0] ? ' 점령함' : '') : ''}</button>`).join('');
  const t = g.t === 'hold' ? (g.lost === undefined ? '이곳을 지키십시오.' : `<strong>${josa(M.provs[g.provs[0]].name, '을')} 빼앗겼습니다. ${left(S, g.lost + 24)} 안에 되찾으십시오.</strong>`) : g.t === 'take' ? g.provs.length > 1 ? '이곳을 모두 점령하십시오.' : '이곳을 점령하십시오.' : g.t === 'cut' ? (g.lost === undefined ? '요새를 에워싸 보급을 끊으십시오. 적 수도로 이어진 땅이 없어야 합니다.' : `<strong>보급이 끊겼습니다. ${left(S, g.lost + 24)}만 버티십시오.</strong>`) : '갇힌 사단까지 우리 땅을 이으십시오.';
  return `<div class="order goal"><h3>${m.name} <small>${left(S, g.by)} 남음</small></h3><p>${t}</p><div class="row">${names}</div></div>`;
}
