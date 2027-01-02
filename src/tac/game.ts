import { muted, play, setMuted, wake } from './audio';
import { draw, minimap, paintGround, type Cam } from './render';
import { SHELL_RANK, lobAt, type Battle } from './sim';
import { CLASSES, GUNS, IDLE, KINDS, LOB, type Cls, type Input, type TacResult, type TacSetup, type TSide } from './types';
import { TERRAIN_NAME, esc } from '../sim/text';
import type { Session } from '../ui/session';
import { briefing } from '../ui/campaign';
import { closeCodex, openCodex } from '../ui/codex';
import { shelter } from './hide';

const CLS_NOTE: Record<Cls, string> = { rifle: '정확한 소총, 수류탄 3발', mg: '연사, 수류탄 1발', at: '단기관총, 로켓 3발', mortar: '벽 너머로 쏘는 박격포, 권총' };
const THROW: Record<Cls, string> = { rifle: '투척', mg: '투척', at: '로켓', mortar: '박격포' };
const AMMO = { grenade: '수류탄', rocket: '로켓', mortar: '박격포탄' };
const WIN: Record<string, [string, string, string, string]> = { // 공격 승, 수비 승, 공격 패, 수비 패
  base: ['적 진지를 무너뜨렸습니다.', '끝까지 진지를 지켜냈습니다.', '공격이 저지됐습니다.', '진지를 빼앗겼습니다.'],
  control: ['적을 밀어냈습니다.', '적을 밀어냈습니다.', '거점 싸움에서 밀렸습니다.', '거점 싸움에서 밀렸습니다.'],
  ambush: ['보급대를 무너뜨렸습니다.', '보급대를 무사히 통과시켰습니다.', '보급대를 놓쳤습니다.', '보급 차량을 너무 많이 잃었습니다.'],
};
export interface GameView { frame(dt: number): void; over(r: TacResult, /** 캠페인 결과 */ note?: string): void; say(m: string): void; destroy(): void; battle: Battle }

/** 거점이나 보급 차량의 형편 */
export function zoneChips(b: Battle): string {
  const s = b.s;
  if (s.kind === 'ambush') return `<span class="on">차량 파괴 ${b.trucks[0]}/3</span><span>통과 ${b.trucks[1]}/3</span>`;
  const wall = s.kind === 'siege' && !b.breached && b.zone > 0;
  return b.f.zones.map((z, i) => {
    const on = s.kind === 'control' || i === b.zone, pct = on && z.prog > 0 ? ` ${Math.round(z.prog * 100)}%` : '';
    return `<span class="${z.owner === -1 ? '' : `n${s.sides[z.owner].nation}`}${on && s.kind !== 'control' ? ' on' : ''}">${i === b.zone && wall ? '성문 부수기' : z.name + pct}</span>`;
  }).join('');
}
export const clockText = (b: Battle) => { const t = Math.max(0, Math.ceil(b.time)); return b.time > 0 ? `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}` : b.s.kind === 'control' ? '0:00' : '연장전'; };

/** 전투 화면. 시뮬레이션은 Session이 돌리고, 여기서는 입력을 모으고 그리기만 한다. */
export function openBattle(root: HTMLElement, ses: Session, b: Battle, s: TacSetup, close: (to?: string) => void): GameView {
  const ground = paintGround(b), hu = ses.hu, multi = ses.multi;
  const touch = matchMedia('(pointer: coarse)').matches;
  const drill = ses.drill, H0 = b.humans[hu], my: TSide = H0.side, att = s.attacker === my, lead = H0.rank >= 4, call = H0.rank >= SHELL_RANK, K = KINDS[s.kind];
  const hum = () => b.humans[hu], body = () => b.body(hu)!;
  const el = document.createElement('section');
  el.className = `tac${touch ? ' touch' : ''}${drill ? ' drill' : ''}`;
  const tk = (i: TSide) => `<div class="tk n${s.sides[i].nation}"><b></b><span><i>${esc(s.sides[i].short)}</i> 남은 병력</span></div>`;
  el.innerHTML = `
    <canvas class="field" aria-label="전투 화면"></canvas>
    <header class="tac-top">${tk(0)}<div class="mid"><time></time><div class="zs"></div></div>${tk(1)}</header>
    ${drill ? '<div class="tac-coach" role="status"></div>' : ''}<p class="tac-msg" role="status"></p>
    <canvas class="mini" width="190" aria-hidden="true"></canvas>
    <footer class="tac-bot">
      <div class="hp"><i></i></div>
      <div class="gun"><strong></strong> <span class="ammo"></span><span class="sp"></span></div>
      <div class="cov"></div>
      <div class="kd"></div>
    </footer>
    <div class="tac-btns"><button data-k="pause">${multi ? '메뉴' : '일시정지'}</button></div>
    ${touch ? `<div class="pads">
      <button data-h="sp">투척</button><button data-h="re">장전</button><button data-h="cr">숙이기</button>
      ${lead ? '<button data-h="or">분대</button>' : ''}${call ? '<button data-h="sh">포격</button>' : ''}${lead ? '<button data-h="st">폭격</button>' : ''}
    </div>` : ''}
    <div class="tac-card" hidden></div>`;
  root.append(el);
  const $ = <T extends HTMLElement>(q: string) => el.querySelector<T>(q)!;
  const cv = $<HTMLCanvasElement>('.field'), g = cv.getContext('2d')!, mini = $<HTMLCanvasElement>('.mini');
  const card = $('.tac-card'), msg = $('.tac-msg'), tks = el.querySelectorAll('.tk b');
  const cam: Cam = { x: body().x, y: body().y, z: 1, shake: 0 };
  let W = 0, H = 0, dpr = 1, msgT = 0, hudT = 0, crouch = false;
  /** 지금 떠 있는 창. 살아나거나 쓰러질 때는 dead와 빈 상태만 오간다. */
  let open: '' | 'intro' | 'menu' | 'dead' | 'over' = '';
  const keys = new Set<string>();
  const mouse = { x: 0, y: 0, down: false }, one = { reload: false, special: false, strike: false, shell: false };
  const stickL = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }, stickR = { id: -1, x0: 0, y0: 0, x: 0, y: 0, a: body().a };

  const size = () => {
    W = el.clientWidth; H = el.clientHeight; dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    cam.z = Math.max(0.62, Math.min(1.5, Math.sqrt(W * H) / 860));
  };
  const ro = new ResizeObserver(size); ro.observe(el); size();
  mouse.x = W / 2 + Math.cos(body().a) * 150; mouse.y = H / 2;

  const say = (t: string, sec = 3.5) => { msg.textContent = t; msgT = sec; };
  const classes = (note = '') => `<div class="cls">${CLASSES.map((c) => `<button data-cls="${c}" aria-pressed="${hum().cls === c}"><b>${GUNS[c].name}</b><span>${CLS_NOTE[c]}</span></button>`).join('')}</div>${note}`;
  const keysHelp = touch
    ? '<p>왼쪽을 끌어 이동하고, 오른쪽을 끌어 조준합니다. 오른쪽을 멀리 끌면 사격합니다.</p>'
    : `<ul class="keys"><li><kbd>WASD</kbd> 이동</li><li><kbd>마우스</kbd> 조준, 사격</li><li><kbd>Shift</kbd> 달리기</li><li><kbd>C</kbd> 숙이기</li><li><kbd>R</kbd> 장전</li><li><kbd>G</kbd> 수류탄, 로켓, 박격포</li>${call ? '<li><kbd>V</kbd> 포격 요청</li>' : ''}${lead ? '<li><kbd>B</kbd> 폭격 요청</li><li><kbd>F</kbd> 분대 따르기, 진격</li>' : ''}<li><kbd>H</kbd> 도감</li></ul>`;
  const guide = '<button data-k="codex">도감</button>';
  const show = (k: typeof open, html: string) => { open = k; card.className = `tac-card${k === 'dead' ? ' slim' : ''}`; card.innerHTML = `<div>${html}</div>`; card.hidden = false; };
  const hide = () => { open = ''; card.hidden = true; };
  const deadCard = () => show('dead', b.tickets[my] > 0
    ? `<h3>쓰러졌습니다</h3><p>잠시 뒤 다음 병사로 이어서 싸웁니다.</p>${classes()}`
    : '<h3>쓰러졌습니다</h3><p>예비대가 없습니다. 살아 있는 전우가 있으면 그 병사로 옮겨 싸웁니다.</p>');
  const intro = () => {
    if (drill) { show('intro', `<h2>전투 훈련</h2><p>금색 원과 위쪽 안내를 따라 ${drill.total}단계를 익힙니다. 5분이면 끝납니다.</p>${keysHelp}<div class="row"><button class="go" data-k="go">훈련 시작</button>${guide}</div>`); return; }
    const me = s.sides[my], foe = s.sides[1 - my], n = (i: TSide) => b.left(i);
    const quest = ses.S ? undefined : ses.mission;
    show('intro', `${quest ? briefing(quest) : `<h2>${esc(s.op === 'quick' ? K.name : `${s.place} ${K.name}`)}</h2>
      <p>${att ? K.atk : K.def}</p>`}
      <dl><div><dt>지형</dt><dd>${TERRAIN_NAME[s.terrain]}${s.trench > 0.2 && s.kind !== 'control' ? ', 참호' : ''}${s.night ? ', 밤' : ''}</dd></div>
      <div><dt>아군</dt><dd>${esc(me.label)}. 병력 ${n(my)}${me.tanks ? `, 전차 ${me.tanks}대` : ''}${me.ammo < 1 ? ', 탄약 부족' : ''}</dd></div>
      <div><dt>적군</dt><dd>${esc(foe.label)}. 병력 ${n((1 - my) as TSide)}${foe.tanks ? `, 전차 ${foe.tanks}대` : ''}</dd></div></dl>
      ${classes()}${keysHelp}<div class="row"><button class="go" data-k="go">${multi ? '준비 완료' : '전투 시작'}</button>${guide}</div>`);
  };
  const menu = () => show('menu', `<h2>${multi ? '메뉴' : '일시정지'}</h2>${multi ? '<p>함께 하는 중이라 전투는 계속 진행됩니다.</p>' : ''}${keysHelp}<div class="row"><button class="go" data-k="go">계속하기</button>${guide}<button data-k="mute">${muted ? '소리 켜기' : '소리 끄기'}</button><button data-k="quit">${drill ? '훈련 그만두기' : '전장 이탈'}</button></div>${drill || s.op === 'quick' ? '' : '<p class="note">이탈하면 공훈을 잃습니다.</p>'}`);
  const resume = () => {
    wake(); ses.paused = false;
    // 멈춘 사이 쓰러진 상태였다면 병과 고르는 창을 다시 띄운다.
    if (body().alive) hide(); else deadCard();
  };
  const pause = () => { if (open === 'over' || open === 'intro' || open === 'menu') return; ses.paused = true; menu(); };
  const squad = () => {
    if (!lead) return;
    const k = hum().order.k;
    if (k === 'follow') { const a = world(); ses.act({ t: 'squad', order: { k: 'go', x: a.x, y: a.y } }); say('분대, 표시한 곳으로!'); }
    else if (k === 'go') { ses.act({ t: 'squad', order: { k: 'auto' } }); say('분대, 자유롭게 싸워라!'); }
    else { ses.act({ t: 'squad', order: { k: 'follow' } }); say('분대, 나를 따르라!'); }
  };
  /** 화면을 끌어서는 거리를 정할 수 없으니, 박격포는 겨눈 쪽에 보이는 적을 찾아 맞춘다. */
  const lobTouch = () => {
    const p = body();
    let best = 0.45, at = { x: p.x + Math.cos(stickR.a) * 360, y: p.y + Math.sin(stickR.a) * 360 };
    for (const e of b.units) {
      if (!e.alive || e.side === my || e.seen[my] <= b.t) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y), q = Math.atan2(e.y - p.y, e.x - p.x) - stickR.a, off = Math.abs(Math.atan2(Math.sin(q), Math.cos(q)));
      if (d > LOB[0] && d < LOB[1] && off < best) { best = off; at = { x: e.x, y: e.y }; }
    }
    return at;
  };
  const world = () => touch && body().cls === 'mortar' ? lobTouch() : touch
    ? { x: body().x + Math.cos(stickR.a) * 250, y: body().y + Math.sin(stickR.a) * 250 }
    : { x: (mouse.x - W / 2) / cam.z + cam.x, y: (mouse.y - H / 2) / cam.z + cam.y };
  /** 창이 떠 있으면 조작을 받지 않는다. 쓰러졌을 때는 상관없다. */
  const blocked = () => open !== '' && open !== 'dead';

  // 누르고 있는 키와 단추는 멈춰 있을 때도 계속 기억해야 풀었을 때 그대로 이어진다.
  const kd = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) { if (open === 'menu') resume(); else pause(); } return; }
    keys.add(e.code);
    if (e.code === 'KeyH' && !e.repeat && open !== 'over') { const quick = open === '' || open === 'dead'; if (quick) pause(); openCodex('field', b, quick ? resume : undefined); return; }
    if (blocked()) return;
    if (/^(Arrow|Space|Key[WASDCRGFBV]$)/.test(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'KeyC') crouch = !crouch;
    if (e.code === 'KeyR') one.reload = true;
    if (e.code === 'KeyG') one.special = true;
    if (e.code === 'KeyB') one.strike = true;
    if (e.code === 'KeyV') one.shell = true;
    if (e.code === 'KeyF') squad();
  };
  const ku = (e: KeyboardEvent) => { keys.delete(e.code); };
  const blur = () => { keys.clear(); mouse.down = false; stickL.id = stickR.id = -1; if (!multi) pause(); };
  const release = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') { if (e.type === 'pointercancel' || !(e.buttons & 1)) mouse.down = false; return; }
    for (const st of [stickL, stickR]) if (st.id === e.pointerId) st.id = -1;
  };
  addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur);
  addEventListener('pointerup', release); addEventListener('pointercancel', release);
  const at = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e);
    try { cv.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    if (e.pointerType === 'mouse') { mouse.x = x; mouse.y = y; if (e.button === 2) one.special = true; else if (e.button === 0) mouse.down = true; return; }
    const st = x < W / 2 ? stickL : stickR;
    if (st.id < 0) Object.assign(st, { id: e.pointerId, x0: x, y0: y, x, y });
  });
  const move = (e: PointerEvent) => {
    const [x, y] = at(e);
    if (e.pointerType === 'mouse') { mouse.x = x; mouse.y = y; if (!(e.buttons & 1)) mouse.down = false; else if (e.target === cv) mouse.down = true; return; }
    for (const st of [stickL, stickR]) if (st.id === e.pointerId) { st.x = x; st.y = y; }
    if (stickR.id === e.pointerId && Math.hypot(x - stickR.x0, y - stickR.y0) > 8) stickR.a = Math.atan2(y - stickR.y0, x - stickR.x0);
  };
  addEventListener('pointermove', move);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('button');
    if (!t) return;
    const { k, h, cls } = t.dataset;
    if (cls) { ses.act({ t: 'cls', cls: cls as Cls }); for (const q of t.parentElement!.children) q.setAttribute('aria-pressed', String(q === t)); }
    if (k === 'go') resume();
    if (k === 'pause') pause();
    if (k === 'codex') openCodex('field', b);
    if (k === 'mute') { setMuted(!muted); menu(); }
    if (k === 'quit') ses.act({ t: 'quit' });
    if (k === 'done') { destroy(); close(t.dataset.to); return; }
    if (h === 'sp') one.special = true;
    if (h === 're') one.reload = true;
    if (h === 'cr') { crouch = !crouch; t.setAttribute('aria-pressed', String(crouch)); }
    if (h === 'or') squad();
    if (h === 'st') one.strike = true;
    if (h === 'sh') one.shell = true;
    // 누른 단추에 초점이 남으면 스페이스바 사격이 단추를 다시 누른다.
    t.blur();
  });

  const destroy = () => {
    closeCodex(); ro.disconnect(); el.remove();
    removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur);
    removeEventListener('pointerup', release); removeEventListener('pointercancel', release); removeEventListener('pointermove', move);
  };
  const over = (r: TacResult, note = '') => {
    if (open === 'over') return;
    closeCodex();
    const h = hum(), won = !r.quit && r.winner === my, t = WIN[s.kind] ?? WIN.base;
    const left = h.quit || (r.quit && !r.humans.some((x) => x.pid === ses.me && !x.quit));
    hud();
    if (drill) {
      show('over', won ? `<h2>훈련 완료</h2><p>이제 전장에 나갈 준비가 됐습니다. 지휘 훈련에서는 지도에서 사단을 움직이는 법을 배웁니다.</p><div class="row"><button class="go" data-k="done" data-to="lesson">지휘 훈련으로</button><button data-k="done">첫 화면으로</button></div>`
        : '<h2>훈련 중단</h2><p>훈련 탭에서 언제든 다시 시작할 수 있습니다.</p><button class="go" data-k="done">첫 화면으로</button>');
      return;
    }
    const why = left && !won ? '부대를 두고 전장을 떠났습니다.' : t[(won ? 0 : 2) + (att ? 0 : 1)];
    const stats = `<dl><div><dt>사살</dt><dd>${h.kills}</dd></div><div><dt>전사</dt><dd>${h.deaths}</dd></div><div><dt>아군 손실</dt><dd>${r.losses[my]}</dd></div><div><dt>적 손실</dt><dd>${r.losses[1 - my]}</dd></div></dl>`;
    show('over', `${note ? '' : `<h2>${won ? '승리' : left ? '전장 이탈' : '패배'}</h2>
      <p>${why}</p>`}
      ${note ? '' : stats}
      ${b.humans.length > 1 ? `<table><thead><tr><th>이름</th><th>사살</th><th>전사</th></tr></thead><tbody>${b.humans.slice().sort((x, y) => y.kills - x.kills).map((x) => `<tr class="n${s.sides[x.side].nation}"><td>${esc(x.name)}</td><td>${x.kills}</td><td>${x.deaths}</td></tr>`).join('')}</tbody></table>` : ''}
      ${note ? note.replace('{why}', why).replace('{stats}', stats) : `<button class="go" data-k="done">${s.op === 'quick' ? '돌아가기' : '전선으로 돌아가기'}</button>`}`);
  };
  const stick = (st: typeof stickL) => { const dx = st.x - st.x0, dy = st.y - st.y0, d = Math.hypot(dx, dy); return st.id < 0 || d < 8 ? [0, 0, 0] : [dx / Math.max(d, 52), dy / Math.max(d, 52), d]; };

  let wasAlive = true;
  const frame = (dt: number) => {
    const p = body();
    if (!p) return;
    const a = world(), [lx, ly, ld] = stick(stickL), [, , rd] = stick(stickR);
    const on = (...c: string[]) => (c.some((k) => keys.has(k)) ? 1 : 0);
    const inp: Input = blocked() ? { ...IDLE, ax: a.x, ay: a.y } : {
      mx: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + lx, my: on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') + ly,
      ax: a.x, ay: a.y, fire: mouse.down || on('Space') > 0 || rd > 42, sprint: on('ShiftLeft', 'ShiftRight') > 0 || (ld > 85 && rd < 8), crouch, ...one,
    };
    one.reload = one.special = one.strike = one.shell = false;
    if (open !== 'over') ses.input(inp);
    for (const e of b.events) {
      const mine = e.hu === hu;
      if (e.hu !== undefined && !mine && e.k !== 'shot') continue;
      play(e, p.x, p.y, hu);
      if (e.k === 'boom') cam.shake = Math.min(12, cam.shake + 500 / (60 + Math.hypot(e.x - p.x, e.y - p.y)));
      if (e.k === 'cap' && e.msg) say(e.msg[my], 4.5);
      if (e.k === 'kill') say('적을 쓰러뜨렸습니다', 1.2);
    }
    b.events.length = 0;
    const still = ses.paused && !multi;
    if (!still) {
      // 박격포는 멀리 쏘므로 겨눈 쪽을 더 많이 보여 준다.
      const far = p.cls === 'mortar' ? 2.6 : 1, lx2 = touch ? Math.cos(stickR.a) * 70 * far : (mouse.x - W / 2) * 0.28, ly2 = touch ? Math.sin(stickR.a) * 60 * far : (mouse.y - H / 2) * 0.28;
      if (p.alive) { const k = Math.min(1, dt * 7); cam.x += (p.x + lx2 - cam.x) * k; cam.y += (p.y + ly2 - cam.y) * k; }
      cam.shake *= Math.exp(-dt * 7);
    }
    const hw = W / 2 / cam.z - 50, hh = H / 2 / cam.z - 90; // 전장 밖 빈 곳이 크게 보이지 않게
    cam.x = hw * 2 > b.f.w ? b.f.w / 2 : Math.max(hw, Math.min(b.f.w - hw, cam.x));
    cam.y = hh * 2 > b.f.h ? b.f.h / 2 : Math.max(hh, Math.min(b.f.h - hh, cam.y));
    if (p.alive !== wasAlive) {
      wasAlive = p.alive;
      if (!p.alive && open === '') deadCard();
      else if (p.alive && open === 'dead') hide();
    }
    if (ses.wait > 0 && open === '') say(`${Math.ceil(ses.wait)}초 뒤 시작합니다`, 0.3);
    if (msgT > 0 && (msgT -= dt) <= 0) msg.textContent = '';
    draw(g, b, ground, cam, W, H, dpr, touch ? null : mouse, hu, p.cls === 'mortar' && p.alive && !blocked() ? lobAt(p, a.x, a.y) : null);
    if (touch && !blocked()) for (const st of [stickL, stickR]) if (st.id >= 0) {
      const [dx, dy] = stick(st);
      g.fillStyle = 'rgba(255,246,214,.16)'; g.beginPath(); g.arc(st.x0, st.y0, 52, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,246,214,.5)'; g.beginPath(); g.arc(st.x0 + dx * 52, st.y0 + dy * 52, 22, 0, 7); g.fill();
    }
    if ((hudT -= dt) <= 0) { hudT = 0.1; hud(); }
  };
  const hud = () => {
    if (drill) {
      const q = drill.step, h = `<b>${Math.min(drill.total, Math.max(0, drill.i) + 1)}/${drill.total} ${q.title}</b><span>${touch ? q.touch : q.pc}</span>`, c = $('.tac-coach');
      if (c.innerHTML !== h) c.innerHTML = h;
    }
    const h = hum(), p = body(), gn = GUNS[p.cls];
    tks[0].textContent = String(b.left(0)); tks[1].textContent = String(b.left(1));
    $('time').textContent = clockText(b);
    const z = zoneChips(b), zs = $('.zs'); if (zs.innerHTML !== z) zs.innerHTML = z;
    $('.hp i').style.width = `${Math.max(0, p.alive ? p.hp : 0)}%`;
    $('.gun strong').textContent = gn.name;
    $('.ammo').textContent = p.reload > 0 ? '장전 중' : `${p.mag} / ${gn.mag}`;
    $('.sp').textContent = ` ${AMMO[gn.special]} ${p.special}${call ? ` · 포격 ${b.shells[my]}${b.shells[my] && b.shellCd[my] > 0 ? ` (${Math.ceil(b.shellCd[my])}초)` : ''}` : ''}${lead ? ` · 폭격 ${b.strikes[my]}` : ''}`;
    if (touch) $('[data-h=sp]').textContent = THROW[p.cls];
    $('.kd').textContent = `사살 ${h.kills}${h.deaths ? ` · 전사 ${h.deaths}` : ''}`;
    const sh = shelter(b.f, p.x, p.y, p.crouch), cov = p.alive ? `<b>${sh.name}</b> ${sh.note}` : '', ce = $('.cov');
    if (ce.innerHTML !== cov) ce.innerHTML = cov;
    minimap(mini, b, hu);
  };
  intro(); hud();
  return { frame, over, say, destroy, battle: b };
}
