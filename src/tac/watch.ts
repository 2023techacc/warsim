import { esc } from '../sim/text';
import type { Session } from '../ui/session';
import { closeCodex, openCodex } from '../ui/codex';
import { muted, play, setMuted, wake } from './audio';
import { clockText, zoneChips, type GameView } from './game';
import { draw, minimap, paintGround, type Cam } from './render';
import type { Battle } from './sim';
import { GUNS, KINDS, type TacResult, type TacSetup, type TSide } from './types';

/** 당한 쪽이 듣는 말 */
const BAD = /^적 폭격기|^적 포격|^적이|적이 들어|잃었습니다|^아군|놓쳤습니다/;

/** 전투 관전 화면. 양쪽을 다 보고, 카메라를 옮기거나 병사 한 명을 따라간다. 조작은 전투에 영향을 주지 않는다. */
export function openWatch(root: HTMLElement, ses: Session, b: Battle, s: TacSetup, close: (to?: string) => void): GameView {
  const ground = paintGround(b), multi = ses.multi, touch = matchMedia('(pointer: coarse)').matches;
  const el = document.createElement('section');
  el.className = `tac watch${touch ? ' touch' : ''}`;
  const tk = (i: TSide) => `<div class="tk n${s.sides[i].nation}"><b></b><span><i>${esc(s.sides[i].short)}</i> 남은 병력</span></div>`;
  el.innerHTML = `
    <canvas class="field" aria-label="전투 관전 화면"></canvas>
    <header class="tac-top">${tk(0)}<div class="mid"><time></time><div class="zs"></div></div>${tk(1)}</header>
    <p class="tac-msg" role="status"></p>
    <canvas class="mini" width="190" aria-hidden="true"></canvas>
    <div class="tac-btns"><button data-k="codex">도감</button><button data-k="quit">관전 끝내기</button></div>
    <footer class="watchbar"><p></p><div class="row"></div></footer>
    <div class="tac-card" hidden></div>`;
  root.append(el);
  const $ = <T extends HTMLElement>(q: string) => el.querySelector<T>(q)!;
  const cv = $<HTMLCanvasElement>('.field'), g = cv.getContext('2d')!, mini = $<HTMLCanvasElement>('.mini'), card = $('.tac-card'), msg = $('.tac-msg'), tks = el.querySelectorAll('.tk b');
  /** auto는 총성이 나는 곳, pin은 병사 한 명, free는 직접 옮기기 */
  let mode: 'auto' | 'pin' | 'free' = 'auto', pin = -1, W = 0, H = 0, dpr = 1, msgT = 0, hudT = 0, quiet = 9, leaving = false, done = false;
  const middle = () => { const us = b.units.filter((u) => u.alive), n = Math.max(1, us.length); return us.length ? { x: us.reduce((a, u) => a + u.x, 0) / n, y: us.reduce((a, u) => a + u.y, 0) / n } : { x: b.f.w / 2, y: b.f.h / 2 }; };
  const cam: Cam = { ...middle(), z: 0, shake: 0 }, hot = middle();
  const size = () => {
    W = el.clientWidth; H = el.clientHeight; dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    cam.z ||= Math.max(0.42, Math.min(1.1, Math.sqrt(W * H) / 1150));
  };
  const ro = new ResizeObserver(size); ro.observe(el); size();
  const zoom = (k: number, sx = W / 2, sy = H / 2) => {
    const z = Math.max(0.3, Math.min(2, cam.z * k));
    if (mode === 'free') { cam.x += (sx - W / 2) * (1 / cam.z - 1 / z); cam.y += (sy - H / 2) * (1 / cam.z - 1 / z); }
    cam.z = z;
  };
  const say = (t: string, sec = 4) => { msg.textContent = t; msgT = sec; };
  /** 살아 있는 다음 병사로 */
  const next = (d: number) => {
    const us = b.units.filter((u) => u.alive);
    if (!us.length) return;
    const i = us.findIndex((u) => u.id === pin);
    pin = us[(i + (i < 0 && d < 0 ? 0 : d) + us.length) % us.length].id; mode = 'pin';
  };
  const press = (on: boolean) => `aria-pressed="${on}"`;
  const bar = () => {
    const u = mode === 'pin' ? b.units[pin] : null, h = u && u.hu >= 0 ? b.humans[u.hu] : null;
    const info = u ? `<b class="n${s.sides[u.side].squads?.[u.squad]?.nation ?? s.sides[u.side].nation}">${esc(s.sides[u.side].short)} ${u.squad + 1}분대 ${GUNS[u.cls].name}${h && !h.quit ? ` ${esc(h.name)}` : ''}</b> ${u.alive ? `체력 ${Math.max(0, Math.round(u.hp))}` : '쓰러짐'}`
      : mode === 'auto' ? '총성이 나는 곳을 따라갑니다. 끌면 직접 옮길 수 있습니다.' : `${touch ? '끌어서 옮기고 두 손가락으로 확대합니다.' : '끌거나 방향키로 옮기고 휠로 확대합니다.'} 병사를 누르면 따라갑니다.`;
    const rate = multi ? '' : `<span class="seg">${[0, 1, 2, 4].map((n) => `<button data-rate="${n}" ${press(n ? !ses.paused && ses.pace === n : ses.paused)}>${n ? `${n}배` : '정지'}</button>`).join('')}</span>`;
    return [info, `<button data-k="auto" ${press(mode === 'auto')}>자동 시점</button><button data-k="prev" aria-label="이전 병사">◀</button><button data-k="next" aria-label="다음 병사">병사 ▶</button><button data-k="in" aria-label="확대">+</button><button data-k="out" aria-label="축소">−</button>${rate}<button data-k="mute">${muted ? '소리 켜기' : '소리 끄기'}</button>`];
  };
  const fill = (q: string, h: string) => { const e = $(q); if (e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; } };
  const hud = () => {
    tks[0].textContent = String(b.left(0)); tks[1].textContent = String(b.left(1));
    $('time').textContent = clockText(b); fill('.zs', zoneChips(b));
    const [info, btns] = bar(); fill('.watchbar p', info); fill('.watchbar .row', btns);
    const vw = W / cam.z, vh = H / cam.z;
    minimap(mini, b, -1, mode === 'pin' && b.units[pin]?.alive ? b.units[pin] : null, { x: cam.x - vw / 2, y: cam.y - vh / 2, w: vw, h: vh });
  };

  // ───────── 조작 ─────────
  const keys = new Set<string>();
  const kd = (e: KeyboardEvent) => {
    if (done) return;
    keys.add(e.code);
    if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Space' && !multi) ses.paused = !ses.paused;
    if (e.code === 'KeyQ') next(-1);
    if (e.code === 'KeyE') next(1);
    if (e.code === 'KeyF') mode = 'auto';
    if (e.code === 'KeyH') book();
    hudT = 0;
  };
  const ku = (e: KeyboardEvent) => { keys.delete(e.code); }, blur = () => keys.clear();
  addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur);
  /** 혼자 볼 때는 도감을 읽는 동안 멈춘다. */
  const book = () => { const was = ses.paused; if (!multi) ses.paused = true; openCodex('field', b, () => { if (!multi && !done) ses.paused = was; }); };
  const ptr = new Map<number, { x: number; y: number }>();
  let moved = 0;
  const at = (e: PointerEvent | WheelEvent) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  cv.addEventListener('pointerdown', (e) => { try { cv.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ } wake(); if (!ptr.size) moved = 0; ptr.set(e.pointerId, at(e)); });
  cv.addEventListener('pointermove', (e) => {
    const o = ptr.get(e.pointerId), n = at(e);
    if (!o) return;
    if (ptr.size > 1) {
      const q = [...ptr].find(([id]) => id !== e.pointerId)![1];
      zoom(Math.hypot(n.x - q.x, n.y - q.y) / Math.max(1, Math.hypot(o.x - q.x, o.y - q.y)), (n.x + q.x) / 2, (n.y + q.y) / 2); moved = 99;
    } else {
      moved += Math.hypot(n.x - o.x, n.y - o.y);
      if (moved > 8) { mode = 'free'; cam.x -= (n.x - o.x) / cam.z; cam.y -= (n.y - o.y) / cam.z; }
    }
    ptr.set(e.pointerId, n);
  });
  const up = (e: PointerEvent) => {
    if (!ptr.delete(e.pointerId) || e.type === 'pointercancel' || moved > 8) return;
    const q = at(e), x = (q.x - W / 2) / cam.z + cam.x, y = (q.y - H / 2) / cam.z + cam.y, d = (u: { x: number; y: number }) => Math.hypot(u.x - x, u.y - y);
    const u = b.units.filter((k) => k.alive && d(k) < 46).sort((p, r) => d(p) - d(r))[0];
    if (u) { pin = u.id; mode = 'pin'; } else if (mode === 'pin') mode = 'free';
    hudT = 0;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const q = at(e); zoom(Math.exp(-e.deltaY * 0.0014), q.x, q.y); }, { passive: false });
  el.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('button');
    if (!t) return;
    const { k, rate } = t.dataset;
    wake();
    if (rate) { ses.paused = rate === '0'; if (rate !== '0') ses.pace = Number(rate); }
    if (k === 'auto') mode = 'auto';
    if (k === 'next') next(1);
    if (k === 'prev') next(-1);
    if (k === 'in') zoom(1.25);
    if (k === 'out') zoom(0.8);
    if (k === 'mute') setMuted(!muted);
    if (k === 'codex') { book(); return; }
    if (k === 'quit') { leaving = true; ses.act({ t: 'quit' }); return; }
    if (k === 'done') { destroy(); close(); return; }
    hudT = 0; t.blur();
  });
  const destroy = () => { closeCodex(); ro.disconnect(); el.remove(); removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur); };

  const over = (r: TacResult) => {
    if (done) return;
    done = true; closeCodex();
    if (leaving) { destroy(); close(); return; }
    hud();
    const sd = (i: TSide) => `<div><dt>${esc(s.sides[i].short)} 손실</dt><dd>${r.losses[i]}</dd></div>`;
    card.innerHTML = `<div><h2>${r.quit ? '전투 중단' : `${esc(s.sides[r.winner].short)} 승리`}</h2><p>${r.quit ? '싸우던 사람이 모두 전장을 떠났습니다.' : `${s.op === 'quick' ? '' : `${esc(s.place)} `}${KINDS[s.kind].name}, ${r.winner === s.attacker ? '공격 쪽' : '방어 쪽'}이 이겼습니다.`}</p>
      <dl>${sd(0)}${sd(1)}</dl>
      ${b.humans.length ? `<table><thead><tr><th>이름</th><th>사살</th><th>전사</th></tr></thead><tbody>${b.humans.slice().sort((x, y) => y.kills - x.kills).map((x) => `<tr class="n${s.sides[x.side].nation}"><td>${esc(x.name)}</td><td>${x.kills}</td><td>${x.deaths}</td></tr>`).join('')}</tbody></table>` : ''}
      <button class="go" data-k="done">${s.op === 'quick' ? '돌아가기' : '지도로 돌아가기'}</button></div>`;
    card.hidden = false;
  };
  const frame = (dt: number) => {
    for (const e of b.events) {
      if (e.hu !== undefined && e.k !== 'shot') continue;
      play(e, cam.x, cam.y, -2);
      if (e.k === 'shot' || e.k === 'boom' || e.k === 'cannon') { const k = e.k === 'shot' ? 0.05 : 0.14; hot.x += (e.x - hot.x) * k; hot.y += (e.y - hot.y) * k; quiet = 0; }
      if (e.k === 'cap' && e.msg) {
        // 편마다 다른 말 가운데 해낸 쪽의 말을 골라, 병사에게 하는 지시는 뺀다.
        const i = BAD.test(e.msg[0]) ? 1 : 0;
        say(`${s.sides[i].short}: ${e.msg[i].split(/(?<=[.!]) /)[0]}`);
      }
    }
    b.events.length = 0; quiet += dt;
    const u = mode === 'pin' ? b.units[pin] : null;
    if (u) { if (u.alive) { const k = Math.min(1, dt * 6); cam.x += (u.x - cam.x) * k; cam.y += (u.y - cam.y) * k; } }
    else if (mode === 'auto') { const to = quiet < 5 ? hot : middle(), k = Math.min(1, dt * 1.3); cam.x += (to.x - cam.x) * k; cam.y += (to.y - cam.y) * k; }
    const on = (...c: string[]) => (c.some((q) => keys.has(q)) ? 1 : 0), dx = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), dy = on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp');
    if ((dx || dy) && !done) { mode = 'free'; cam.x += (dx * 620 * dt) / cam.z; cam.y += (dy * 620 * dt) / cam.z; }
    const hw = W / 2 / cam.z - 50, hh = H / 2 / cam.z - 110;
    cam.x = hw * 2 > b.f.w ? b.f.w / 2 : Math.max(hw, Math.min(b.f.w - hw, cam.x));
    cam.y = hh * 2 > b.f.h ? b.f.h / 2 : Math.max(hh, Math.min(b.f.h - hh, cam.y));
    if (ses.wait > 0) say(`${Math.ceil(ses.wait)}초 뒤 시작합니다`, 0.3);
    if (msgT > 0 && (msgT -= dt) <= 0) msg.textContent = '';
    draw(g, b, ground, cam, W, H, dpr, null, -1, null, u?.alive ? u : null);
    if ((hudT -= dt) <= 0) { hudT = 0.15; hud(); }
  };
  ses.paused = false; hud();
  return { frame, over, say, destroy, battle: b };
}
