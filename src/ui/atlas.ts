import { newState } from '../sim/engine';
import { makeMap } from '../sim/map';
import { SHAPES, modeWith } from '../sim/modes';
import { divCount } from '../sim/rules';
import { josa } from '../sim/text';
import { MAX_NATIONS, citiesOf, teamsOf } from '../sim/world';
import { MapView } from './mapView';
import type { Cfg } from './session';
import { press } from './shell';

const ALLY = ['가', '나', '다', '라', '마', '바'];
/** 나라 구성 요약. 첫 화면과 손님 화면에서 쓴다. */
export function worldNote(c: Cfg): string {
  const w = c.world;
  if (!w) return '';
  const m = modeWith('custom', w, c.size), cs = citiesOf(makeMap(c.seed, c.shape, w, c.size).provs), t = teamsOf(w);
  return `<p>${w.ally ? '동맹전' : '난전. 서로 모두 적입니다.'}</p><ul class="realm">${m.nations.map((n, i) => {
    const mates = m.nations.filter((_, j) => j !== i && t[j] === t[i]).map((x) => x.short);
    return `<li><b class="n${i}">${n.short}</b><span>수도 ${cs[w.cap[i]].name}, 도시 ${w.own.filter((o) => o === i).length}곳, 사단 ${divCount('custom', c.rules, i, w, c.size)}개${w.ally ? `, ${mates.length ? `${josa(mates.join('·'), '과')} 동맹` : '동맹 없음'}` : ''}</span></li>`;
  }).join('')}</ul>`;
}

/** 지도 위에서 도시를 나누고 수도와 동맹을 정하는 화면 */
export class Atlas {
  private el = document.createElement('div'); private view: MapView; private brush = 0; private html = ''; private msg = ''; private S;
  constructor(root: Element, private cfg: () => Cfg, private set: (v: string) => string, private done: () => void) {
    const c = cfg(), M = makeMap(c.seed, c.shape, c.world, c.size);
    this.el.className = 'atlas'; this.el.setAttribute('role', 'dialog'); this.el.setAttribute('aria-modal', 'true'); this.el.setAttribute('aria-label', '나라 구성');
    this.el.innerHTML = '<canvas aria-hidden="true"></canvas><div class="side"><div class="body"></div><p class="toast" role="status"></p><div class="row"><button type="button" class="go" data-a="done">구성 마치기</button></div></div>';
    root.append(this.el);
    this.view = new MapView(this.el.querySelector('canvas')!, M, true); this.view.zoom(0.01);
    this.S = this.bare();
    this.view.onTap = (p) => {
      if (p < 0) return;
      // 도시가 아닌 땅을 누르면 그 땅이 따라가는 도시를 고른 것으로 친다.
      const cs = citiesOf(this.view.M.provs), q = this.view.M.provs[p], i = cs.indexOf(q);
      const near = i >= 0 ? i : cs.map((x, k) => ({ k, d: x.home === q.home ? Math.hypot(x.x - q.x, x.y - q.y) : Infinity })).sort((a, b) => a.d - b.d)[0].k;
      this.send(`put=${near}.${this.brush}`);
    };
    this.el.onclick = (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.dataset.a === 'done') return this.done();
      if (b?.dataset.a) { this.brush = Number(b.dataset.a); this.msg = ''; this.refresh(); }
      if (b?.dataset.v) this.send(b.dataset.v);
    };
    this.el.onkeydown = (e) => { if (e.key === 'Escape') this.done(); };
    this.refresh(); this.el.querySelector('button')?.focus();
  }
  private bare() { const c = this.cfg(), S = newState(this.view.M, c.seed, 'custom'); S.divs = []; return S; }
  private send(v: string) { this.msg = this.set(v); this.refresh(); }
  destroy() { this.view.destroy(); this.el.remove(); }
  draw(dt: number) { this.view.draw(this.S, -1, dt); }
  refresh() {
    const c = this.cfg(), w = c.world;
    if (!w) return this.done();
    if (c.shape !== this.view.M.shape || c.seed !== this.view.M.seed || c.size !== (this.view.M.size ?? 1)) return this.done();
    const n = w.cap.length, m = modeWith('custom', w, c.size), t = teamsOf(w);
    if (this.brush >= n) this.brush = n - 1;
    this.view.M = makeMap(c.seed, c.shape, w, c.size); this.S = this.bare();
    const cs = citiesOf(this.view.M.provs), b = this.brush;
    this.view.sel = cs[w.cap[b]].id;
    const html = `<h2>나라 구성</h2><p class="note">${SHAPES[c.shape].name}, 도시 ${cs.length}곳</p>
      <div class="step"><span>나라 수</span><button type="button" data-v="n:-1" aria-label="나라 줄이기"${n <= 2 ? ' disabled' : ''}>−</button><b>${n}</b><button type="button" data-v="n:1" aria-label="나라 늘리기"${n >= Math.min(MAX_NATIONS, cs.length) ? ' disabled' : ''}>+</button></div>
      <div class="chips nat">${m.nations.map((x, i) => `<button type="button" class="n${i}" data-a="${i}" ${press(i === b)}>${x.short} ${w.own.filter((o) => o === i).length}</button>`).join('')}</div>
      <p class="how">지도에서 도시를 누르면 <b class="n${b}">${m.nations[b].short}</b> 땅이 됩니다. 이미 ${m.nations[b].short} 도시면 수도가 됩니다.</p>
      <fieldset><legend>${m.nations[b].short}의 수도</legend><div class="chips">${cs.map((p, i) => (w.own[i] === b ? `<button type="button" data-v="put=${i}.${b}" ${press(w.cap[b] === i)}>${p.name}</button>` : '')).join('')}</div></fieldset>
      <div class="chips fit"><button type="button" data-v="even">고르게 나누기</button><button type="button" data-v="random">무작위로 나누기</button></div>
      <fieldset><legend>싸우는 방식</legend><div class="chips fit"><button type="button" data-v="ally=0" ${press(!w.ally)}>난전</button><button type="button" data-v="ally=1" ${press(!!w.ally)}${n < 3 ? ' disabled' : ''}>동맹전</button></div>
      <p class="note">${w.ally ? '동맹마다 들어갈 나라를 누르십시오. 어디에도 안 든 나라는 혼자 싸웁니다.' : n < 3 ? '서로 모두 적입니다. 나라가 셋 이상이면 동맹전을 고를 수 있습니다.' : '서로 모두 적입니다.'}</p></fieldset>
      ${Array.from({ length: w.ally }, (_, k) => `<div class="tpl"><h4>${ALLY[k]} 동맹${w.ally > 2 ? `<button type="button" data-v="del=${k}">없애기</button>` : ''}</h4><div class="chips nat">${m.nations.map((x, i) => `<button type="button" class="n${i}" data-v="join=${k}.${i}" ${press(w.team[i] === k)}>${x.short}</button>`).join('')}</div></div>`).join('')}
      ${w.ally && w.ally < n ? '<button type="button" data-v="add">동맹 추가</button>' : ''}${w.ally && t.some((x, i) => x === i && w.team[i] < 0) ? `<p class="note">혼자: ${m.nations.filter((_, i) => w.team[i] < 0).map((x) => x.short).join(', ')}</p>` : ''}`;
    if (html !== this.html) {
      // 누르던 단추의 초점을 지킨다.
      const f = document.activeElement as HTMLElement | null, key = f && this.el.contains(f) ? f.dataset.v ? `[data-v="${f.dataset.v}"]` : f.dataset.a ? `[data-a="${f.dataset.a}"]` : '' : '';
      this.html = html; this.el.querySelector('.body')!.innerHTML = html;
      if (key) this.el.querySelector<HTMLElement>(key)?.focus({ preventScroll: true });
    }
    this.el.querySelector('.toast')!.textContent = this.msg;
  }
}
