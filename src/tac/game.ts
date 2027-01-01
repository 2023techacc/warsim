import { muted, play, setMuted, wake } from './audio';
import { draw, minimap, paintGround, type Cam } from './render';
import { Battle } from './sim';
import { GUNS, type Cls, type Input, type TacResult, type TacSetup } from './types';
import { SIDE_SHORT, TERRAIN_NAME } from '../sim/text';

const CLS: Cls[] = ['rifle', 'mg', 'at'];
const CLS_NOTE: Record<Cls, string> = { rifle: '정확한 소총, 수류탄 3발', mg: '연사, 수류탄 1발', at: '단기관총, 로켓 3발' };

/** 전투 화면을 띄우고, 끝나면 결과를 돌려준다. */
export function playBattle(root: HTMLElement, s: TacSetup, done: (r: TacResult) => void) {
  const b = new Battle(s), ground = paintGround(b);
  const touch = matchMedia('(pointer: coarse)').matches;
  const att = s.attacker === s.playerSide, lead = s.rank >= 4;
  const el = document.createElement('section');
  el.className = 'tac' + (touch ? ' touch' : '');
  el.innerHTML = `
    <canvas class="field" aria-label="전투 화면"></canvas>
    <header class="tac-top">
      <div class="tk a"><b></b><span>${SIDE_SHORT[0]}</span></div>
      <div class="mid"><time></time><div class="zs"></div></div>
      <div class="tk b"><span>${SIDE_SHORT[1]}</span><b></b></div>
    </header>
    <p class="tac-msg" role="status"></p>
    <canvas class="mini" width="190" aria-hidden="true"></canvas>
    <footer class="tac-bot">
      <div class="hp"><i></i></div>
      <div class="gun"><strong></strong> <span class="ammo"></span><span class="sp"></span></div>
      <div class="kd"></div>
    </footer>
    <div class="tac-btns">
      <button data-k="pause">일시정지</button>
    </div>
    ${touch ? `<div class="pads">
      <button data-h="sp">투척</button><button data-h="re">장전</button><button data-h="cr">숙이기</button>
      ${lead ? '<button data-h="or">분대</button><button data-h="st">폭격</button>' : ''}
    </div>` : ''}
    <div class="tac-card"></div>`;
  root.append(el);
  const $ = <T extends HTMLElement>(q: string) => el.querySelector<T>(q)!;
  const cv = $<HTMLCanvasElement>('.field'), g = cv.getContext('2d')!, mini = $<HTMLCanvasElement>('.mini');
  const card = $('.tac-card'), msg = $('.tac-msg');
  const cam: Cam = { x: b.player.x, y: b.player.y, z: 1, shake: 0 };
  let W = 0, H = 0, dpr = 1, paused = true, ended = false, last = 0, raf = 0, msgT = 0, hudT = 0;
  const keys = new Set<string>();
  const mouse = { x: 0, y: 0, down: false }, one = { reload: false, special: false, strike: false };
  let crouch = false;
  const stickL = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }, stickR = { id: -1, x0: 0, y0: 0, x: 0, y: 0, a: s.playerSide ? Math.PI : 0 };

  const size = () => {
    W = el.clientWidth; H = el.clientHeight; dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    cam.z = Math.max(0.62, Math.min(1.5, Math.sqrt(W * H) / 860));
  };
  const ro = new ResizeObserver(size); ro.observe(el); size();
  mouse.x = W / 2 + (s.playerSide ? -150 : 150); mouse.y = H / 2;

  const say = (t: string, sec = 3.5) => { msg.textContent = t; msgT = sec; };
  const classes = (act: string) => `<div class="cls">${CLS.map((c) => `<button data-${act}="${c}" aria-pressed="${b.cls === c}"><b>${GUNS[c].name}</b><span>${CLS_NOTE[c]}</span></button>`).join('')}</div>`;
  const keysHelp = touch
    ? '<p>왼쪽을 끌어 이동하고, 오른쪽을 끌어 조준합니다. 오른쪽을 멀리 끌면 사격합니다.</p>'
    : `<ul class="keys"><li><kbd>WASD</kbd> 이동</li><li><kbd>마우스</kbd> 조준, 사격</li><li><kbd>Shift</kbd> 달리기</li><li><kbd>C</kbd> 숙이기</li><li><kbd>R</kbd> 장전</li><li><kbd>G</kbd> 수류탄, 로켓</li>${lead ? '<li><kbd>F</kbd> 분대 따르기, 진격</li><li><kbd>B</kbd> 폭격 요청</li>' : ''}</ul>`;
  const show = (html: string) => { card.innerHTML = `<div>${html}</div>`; card.hidden = false; };
  const intro = () => {
    const my = s.sides[s.playerSide], foe = s.sides[1 - s.playerSide];
    show(`<h2>${s.place} ${s.raid ? '야간 습격' : '전투'}</h2>
      <p>${att ? (s.raid ? '어둠을 틈타 적 탄약고를 점령하십시오.' : '거점 세 곳을 앞에서부터 차례로 점령하십시오.') : '시간이 다 될 때까지 거점을 지키십시오.'}</p>
      <dl><div><dt>지형</dt><dd>${TERRAIN_NAME[s.terrain]}${s.trench > 0.2 ? ', 참호' : ''}</dd></div>
      <div><dt>아군</dt><dd>${my.label}. 병력 ${my.tickets}${my.tanks ? `, 전차 ${my.tanks}대` : ''}${my.ammo < 1 ? ', 탄약 부족' : ''}</dd></div>
      <div><dt>적군</dt><dd>${foe.label}. 병력 ${foe.tickets}${foe.tanks ? `, 전차 ${foe.tanks}대` : ''}</dd></div></dl>
      ${classes('pick')}${keysHelp}<button class="go" data-k="go">전투 시작</button>`);
  };
  const pauseCard = () => show(`<h2>일시정지</h2>${keysHelp}<div class="row"><button class="go" data-k="go">계속하기</button><button data-k="mute">${muted ? '소리 켜기' : '소리 끄기'}</button><button data-k="quit">전장 이탈</button></div><p class="note">이탈하면 패배로 처리되고 공훈을 잃습니다.</p>`);
  const resume = () => { wake(); card.hidden = true; paused = false; last = performance.now(); };
  const pause = () => { if (ended || paused) return; paused = true; keys.clear(); mouse.down = false; pauseCard(); };
  const squad = () => {
    if (!lead) return;
    if (b.order.k === 'follow') { const a = world(); b.order = { k: 'go', x: a.x, y: a.y }; say('분대, 표시한 곳으로!'); }
    else if (b.order.k === 'go') { b.order = { k: 'auto' }; say('분대, 거점을 향해 자유롭게 싸워라!'); }
    else { b.order = { k: 'follow' }; say('분대, 나를 따르라!'); }
    for (const u of b.units) if (u.squad === 0) u.repath = 0;
  };
  const world = () => touch
    ? { x: b.player.x + Math.cos(stickR.a) * 250, y: b.player.y + Math.sin(stickR.a) * 250 }
    : { x: (mouse.x - W / 2) / cam.z + cam.x, y: (mouse.y - H / 2) / cam.z + cam.y };

  const kd = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (paused && !ended && b.t > 0) resume(); else pause(); return; }
    if (paused) return;
    if (/^(Arrow|Space|Key[WASDCRGFB]$)/.test(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'KeyC') crouch = !crouch;
    if (e.code === 'KeyR') one.reload = true;
    if (e.code === 'KeyG') one.special = true;
    if (e.code === 'KeyB') one.strike = true;
    if (e.code === 'KeyF') squad();
  };
  const ku = (e: KeyboardEvent) => { keys.delete(e.code); };
  addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', pause);
  const at = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e);
    try { cv.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    if (e.pointerType === 'mouse') { mouse.x = x; mouse.y = y; if (e.button === 2) one.special = true; else mouse.down = true; return; }
    const st = x < W / 2 ? stickL : stickR;
    if (st.id < 0) Object.assign(st, { id: e.pointerId, x0: x, y0: y, x, y });
  });
  cv.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    if (e.pointerType === 'mouse') { mouse.x = x; mouse.y = y; return; }
    for (const st of [stickL, stickR]) if (st.id === e.pointerId) { st.x = x; st.y = y; }
    if (stickR.id === e.pointerId && Math.hypot(x - stickR.x0, y - stickR.y0) > 8) stickR.a = Math.atan2(y - stickR.y0, x - stickR.x0);
  });
  const up = (e: PointerEvent) => { if (e.pointerType === 'mouse') { if (e.button !== 2) mouse.down = false; return; } for (const st of [stickL, stickR]) if (st.id === e.pointerId) st.id = -1; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('button');
    if (!t) return;
    const { k, h, pick, next } = t.dataset;
    if (pick || next) {
      b.cls = (pick ?? next) as Cls;
      if (b.t === 0) { const gn = GUNS[b.cls]; Object.assign(b.player, { cls: b.cls, mag: gn.mag, special: gn.count }); }
      for (const q of t.parentElement!.children) q.setAttribute('aria-pressed', String(q === t));
    }
    if (k === 'go') resume();
    if (k === 'pause') pause();
    if (k === 'mute') { setMuted(!muted); pauseCard(); }
    if (k === 'quit') { b.quit(); finish(); }
    if (k === 'done') { clean(); done(b.over!); }
    if (h === 'sp') one.special = true;
    if (h === 're') one.reload = true;
    if (h === 'cr') { crouch = !crouch; t.setAttribute('aria-pressed', String(crouch)); }
    if (h === 'or') squad();
    if (h === 'st') one.strike = true;
  });

  const clean = () => { cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', pause); el.remove(); };
  const finish = () => {
    if (ended) return;
    ended = true; paused = true;
    const r = b.over!, me = s.playerSide;
    show(`<h2>${r.won ? '승리' : r.quit ? '전장 이탈' : '패배'}</h2>
      <p>${r.won ? (att ? '적 진지를 무너뜨렸습니다.' : '끝까지 진지를 지켜냈습니다.') : r.quit ? '부대를 두고 전장을 떠났습니다.' : att ? '공격이 저지됐습니다.' : '진지를 빼앗겼습니다.'}</p>
      <dl><div><dt>사살</dt><dd>${r.kills}</dd></div><div><dt>전사</dt><dd>${r.deaths}</dd></div><div><dt>아군 손실</dt><dd>${r.losses[me]}</dd></div><div><dt>적 손실</dt><dd>${r.losses[1 - me]}</dd></div></dl>
      <button class="go" data-k="done">전선으로 돌아가기</button>`);
  };
  const stick = (st: typeof stickL) => { const dx = st.x - st.x0, dy = st.y - st.y0, d = Math.hypot(dx, dy); return st.id < 0 || d < 8 ? [0, 0, 0] : [dx / Math.max(d, 52), dy / Math.max(d, 52), d]; };

  let wasAlive = true;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!paused) {
      const a = world(), [lx, ly, ld] = stick(stickL), [, , rd] = stick(stickR);
      const on = (...c: string[]) => (c.some((k) => keys.has(k)) ? 1 : 0);
      const inp: Input = {
        mx: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + lx, my: on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') + ly,
        ax: a.x, ay: a.y, fire: mouse.down || on('Space') > 0 || rd > 42, sprint: on('ShiftLeft', 'ShiftRight') > 0 || (ld > 85 && rd < 8), crouch, ...one,
      };
      one.reload = one.special = one.strike = false;
      for (let i = 0; i < 2; i++) { b.update(dt / 2, inp); inp.special = inp.strike = inp.reload = false; }
      const p = b.player;
      for (const e of b.events) {
        play(e, p.x, p.y);
        if (e.k === 'boom') cam.shake = Math.min(12, cam.shake + 500 / (60 + Math.hypot(e.x - p.x, e.y - p.y)));
        if (e.k === 'cap' && e.text) say(e.text, 4.5);
        if (e.k === 'kill') say('적을 쓰러뜨렸습니다', 1.2);
      }
      b.events.length = 0;
      const lx2 = touch ? Math.cos(stickR.a) * 70 : (mouse.x - W / 2) * 0.28, ly2 = touch ? Math.sin(stickR.a) * 60 : (mouse.y - H / 2) * 0.28;
      if (p.alive) { const k = Math.min(1, dt * 7); cam.x += (p.x + lx2 - cam.x) * k; cam.y += (p.y + ly2 - cam.y) * k; }
      const hw = W / 2 / cam.z - 50, hh = H / 2 / cam.z - 90; // 전장 밖 빈 곳이 크게 보이지 않게
      cam.x = hw * 2 > b.f.w ? b.f.w / 2 : Math.max(hw, Math.min(b.f.w - hw, cam.x));
      cam.y = hh * 2 > b.f.h ? b.f.h / 2 : Math.max(hh, Math.min(b.f.h - hh, cam.y));
      cam.shake *= Math.exp(-dt * 7);
      if (p.alive !== wasAlive) {
        wasAlive = p.alive;
        if (!p.alive) { card.className = 'tac-card slim'; show(`<h3>쓰러졌습니다</h3><p>잠시 뒤 다음 병사로 이어서 싸웁니다.</p>${classes('next')}`); }
        else { card.className = 'tac-card'; card.hidden = true; }
      }
      if (b.over) { card.className = 'tac-card'; finish(); }
    }
    if (msgT > 0 && (msgT -= dt) <= 0) msg.textContent = '';
    draw(g, b, ground, cam, W, H, dpr, touch ? null : mouse);
    if (touch && !paused) for (const st of [stickL, stickR]) if (st.id >= 0) {
      const [dx, dy] = stick(st);
      g.fillStyle = 'rgba(255,246,214,.16)'; g.beginPath(); g.arc(st.x0, st.y0, 52, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,246,214,.5)'; g.beginPath(); g.arc(st.x0 + dx * 52, st.y0 + dy * 52, 22, 0, 7); g.fill();
    }
    if ((hudT -= dt) <= 0) { hudT = 0.1; hud(); }
  };
  const hud = () => {
    const p = b.player, gn = GUNS[p.cls], t = Math.max(0, Math.ceil(b.time));
    $('.tk.a b').textContent = String(b.tickets[0]); $('.tk.b b').textContent = String(b.tickets[1]);
    $('time').textContent = b.time > 0 ? `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}` : '연장전';
    $('.zs').innerHTML = b.f.zones.map((z, i) => `<span class="s${z.owner}${i === b.zone ? ' on' : ''}">${z.name}${i === b.zone && z.prog > 0 ? ` ${Math.round(z.prog * 100)}%` : ''}</span>`).join('');
    $('.hp i').style.width = `${Math.max(0, p.alive ? p.hp : 0)}%`;
    $('.gun strong').textContent = gn.name;
    $('.ammo').textContent = p.reload > 0 ? '장전 중' : `${p.mag} / ${gn.mag}`;
    $('.sp').textContent = ` ${gn.special === 'rocket' ? '로켓' : '수류탄'} ${p.special}${lead ? ` · 폭격 ${b.strikes[p.side]}` : ''}`;
    $('.kd').textContent = `사살 ${b.kills}${b.deaths ? ` · 전사 ${b.deaths}` : ''}${crouch ? ' · 숙임' : ''}`;
    minimap(mini, b);
  };
  (el as HTMLElement & { battle?: Battle }).battle = b;
  intro(); hud(); last = performance.now(); raf = requestAnimationFrame(frame);
}
