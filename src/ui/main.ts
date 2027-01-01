import './style.css';
import { clock, upgrade } from '../sim/engine';
import { makeMap } from '../sim/map';
import { CUSTOM, modeWith } from '../sim/modes';
import type { BotLevel, ModeId, ShapeId, State, Terrain } from '../sim/types';
import { cleanCode, steadyClock } from '../net/link';
import { openBattle } from '../tac/game';
import type { TacKind, TSide } from '../tac/types';
import { Session, newCfg, type Pick, type Role, type Ui } from './session';
import { divCount } from '../sim/rules';
import { editQuick, editRules, settle } from './rulesEdit';
import { editWorld } from './worldEdit';
import { setupScreen, type Tab } from './setup';
import { app, cx, storage, type Screen } from './shell';
import { copyLink, warScreen, type WarScreen } from './war';

const KEY = 'warsim.save.v1', NAME = 'warsim.name', LEVEL = 'warsim.level', RULES = 'warsim.rules.', WORLD = 'warsim.world', TRAINED = 'warsim.trained.', ME = 'warsim.id';
interface Hot { ready?(f: (d: unknown) => void): void; snapshot?(f: () => unknown): void; data?: unknown }
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;

// ───────── 저장 ─────────
const load = (): State | null => { try { const s = upgrade(JSON.parse(storage.get(KEY) ?? 'null')); return s && s.winner === null && s.players.length ? s : null; } catch { return null; } };
const save = () => { const s = cx.ses; if (s?.role === 'solo' && !s.lesson && s.S && s.S.players.length && s.S.winner === null) storage.set(KEY, JSON.stringify(s.S)); };
/** 끊겼다 돌아온 사람을 알아보는 번호. 탭마다 다르다. */
const myId = () => { try { let v = sessionStorage.getItem(ME); if (!v) { v = Math.random().toString(36).slice(2, 12); sessionStorage.setItem(ME, v); } return v; } catch { return Math.random().toString(36).slice(2, 12); } };

// ───────── 화면 전환 ─────────
const form = { cfg: newCfg(), pick: { side: 0, role: 'soldier', idx: 0 } as Pick, name: storage.get(NAME) ?? '', tab: 'war' as Tab, error: '', busy: '', code: '', invited: false, saved: null as State | null };
let screen: Screen | null = null, war: (WarScreen & { key?(c: string): void }) | null = null, dirty = false, savedH = -1, introduced = false;
{ const v = storage.get(LEVEL); if (v === '0' || v === '2') form.cfg.level = Number(v) as BotLevel; }
const parse = (s: string | null): unknown => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const trained = (k: string) => storage.get(TRAINED + k) === '1';
const name = () => form.name.trim() || '무명';

function leave(error = '') {
  cx.game?.destroy(); cx.game = null;
  cx.ses?.destroy(); cx.ses = null; war = null;
  form.error = error; form.busy = ''; if (form.cfg.mode !== 'custom') form.cfg.seed = (Math.random() * 1e9) | 0; form.saved = load();
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  setup();
}
function setup() {
  war = null;
  screen = setupScreen({
    cfg: () => (cx.ses?.multi ? cx.ses.cfg : form.cfg),
    pick: () => (cx.ses?.multi ? cx.ses.people.find((p) => p.id === cx.ses!.me)?.pick ?? form.pick : form.pick),
    name: () => form.name, tab: () => form.tab, saved: () => form.saved, error: () => form.error, busy: () => form.busy, code: () => form.code, invited: () => form.invited, trained, newbie: () => !form.saved && !trained('drill') && !trained('lesson') && !storage.get('warsim.played'),
    lobby: () => !!cx.ses?.multi, set, go,
  });
}
function set(k: string, v: string): string | void {
  const ses = cx.ses?.multi ? cx.ses : null, cfg = ses ? ses.cfg : form.cfg, pick = { ...(ses ? ses.people.find((p) => p.id === ses.me)?.pick ?? form.pick : form.pick) };
  const put = (c: Partial<typeof cfg>) => {
    if (ses) { if (ses.boss) ses.setCfg(c); return; }
    Object.assign(form.cfg, c);
    settle(form.cfg, c);
    if (form.pick.side >= modeWith(form.cfg.mode, form.cfg.world).nations.length) form.pick.side = 0;
    form.pick.idx = Math.min(form.pick.idx, divCount(form.cfg.mode, form.cfg.rules, form.pick.side, form.cfg.world) - 1);
  };
  const seat = (p: Pick) => { if (ses) ses.pick(p); else form.pick = p; };
  switch (k) {
    case 'name': form.name = v; storage.set(NAME, v.trim()); return;
    case 'room': form.code = cleanCode(v); return;
    case 'tab': form.tab = v as Tab; form.error = ''; break;
    case 'kind': put({ kind: v as 'war' }); break;
    case 'mode': {
      // 지난번에 짜 둔 구성이 있으면 그 지도까지 되살린다.
      const old = v === 'custom' && cfg.mode !== v ? parse(storage.get(WORLD)) as Partial<typeof cfg> | null : null;
      put({ mode: v as ModeId, ...(old?.world && Number.isInteger(old.seed) && CUSTOM.shapes.includes(old.shape as ShapeId) ? { seed: old.seed, shape: old.shape, world: old.world } : {}) });
      break;
    }
    case 'seed': put({ seed: (Math.random() * 1e9) | 0 }); break;
    case 'world': {
      const w = editWorld(cfg, makeMap(cfg.seed, cfg.shape, cfg.world), v);
      if (typeof w === 'string') { screen?.refresh(); return w; }
      put({ world: w }); storage.set(WORLD, JSON.stringify({ seed: cfg.seed, shape: cfg.shape, world: w }));
      break;
    }
    case 'shape': put({ shape: v as ShapeId }); break;
    case 'tac': put({ tac: v as TacKind, ...(v === 'ambush' && cfg.terrain === 'city' ? { terrain: 'forest' as Terrain } : {}) }); break;
    case 'terrain': put({ terrain: v as Terrain }); break;
    case 'level': put({ level: Number(v) as BotLevel }); storage.set(LEVEL, v); break;
    case 'rule': {
      const key = RULES + cfg.mode, r = editRules(cfg, v, v === 'on' ? parse(storage.get(key)) : null);
      if (r) { put(r); if (r.rules) storage.set(key, JSON.stringify(r.rules)); }
      break;
    }
    case 'qrule': put(editQuick(cfg, v)); break;
    case 'atk': if (!ses || ses.boss) put({ attacker: (v === '1' ? pick.side : 1 - pick.side) as TSide }); else ses.pick({ ...pick, side: v === '1' ? cfg.attacker : 1 - cfg.attacker }); break;
    case 'side': seat({ ...pick, side: Number(v), idx: 0 }); break;
    case 'role': seat({ ...pick, role: v as Role, idx: 0 }); break;
    case 'idx': seat({ ...pick, idx: Number(v) }); break;
  }
  screen?.refresh();
}
function solo(kind: 'war' | 'quick') {
  const ses = cx.ses = new Session('solo', myId(), name(), ui);
  ses.cfg = { ...form.cfg, kind };
  const pick = kind === 'quick' ? { ...form.pick, side: Math.min(1, form.pick.side) } : form.pick;
  ses.people = [{ id: ses.me, name: name(), pick, host: true }];
  introduced = false;
  storage.set('warsim.played', '1');
  if (kind === 'war') ses.startWar(); else ses.startQuick();
}
function train(kind: 'drill' | 'lesson') {
  cx.ses?.destroy();
  const ses = cx.ses = new Session('solo', myId(), name(), ui);
  ses.people = [{ id: ses.me, name: name(), pick: { side: 0, role: 'soldier', idx: 0 }, host: true }];
  introduced = true;
  if (kind === 'drill') ses.startDrill(); else ses.startLesson();
}
async function connect(kind: 'host' | 'join', code = '') {
  if (form.busy) return;
  if (kind === 'join' && code.length !== 6) { form.error = '방 코드는 여섯 자리입니다.'; screen?.refresh(); return; }
  form.busy = kind; form.error = ''; screen?.refresh();
  const ses = new Session(kind === 'host' ? 'host' : 'guest', myId(), name(), ui);
  introduced = false;
  try {
    cx.ses = ses;
    ses.cfg = { ...form.cfg };
    if (kind === 'host') await ses.host(); else await ses.join(code);
    form.busy = '';
  } catch (e) { if (cx.ses === ses) cx.ses = null; ses.destroy(); form.busy = ''; form.error = (e as Error).message; screen?.refresh(); }
}
function go(what: string, arg?: string) {
  const ses = cx.ses;
  if (what === 'talk') { if (arg?.trim()) ses?.act({ t: 'chat', text: arg }); return; }
  if (what === 'copy') { void copyLink(ses!.code).then((m) => screen?.toast(m)); return; }
  if (what === 'leave') return leave();
  if (what === 'host') { void connect('host'); return; }
  if (what === 'join') { void connect('join', cleanCode(arg ?? '')); return; }
  if (what === 'load') {
    const s = load();
    if (s) { cx.ses = new Session('solo', myId(), s.players[0].name, ui); introduced = true; cx.ses.resume(s); }
    return;
  }
  if (what === 'drill' || what === 'lesson') return train(what);
  if (!ses) { if (form.tab === 'net' || form.tab === 'drill') return; solo(form.tab); return; }
  if (!ses.boss) return;
  introduced = false;
  if (ses.cfg.kind === 'war') ses.startWar(); else ses.startQuick();
}
function exitWar(to?: string) {
  const ses = cx.ses!;
  if (ses.lesson) { if (ses.lesson.finished) storage.set(TRAINED + 'lesson', '1'); if (to) { form.tab = to as Tab; if (!storage.get(LEVEL)) form.cfg.level = 0; } return leave(); }
  if (ses.role === 'host') { ses.backToLobby(); return; }
  if (ses.role === 'solo') storage.drop(KEY);
  leave();
}

const ui: Ui = {
  lobby() { if (!cx.game) setup(); },
  war() { if (cx.game || !cx.ses?.S) return; if (cx.ses.lesson) introduced = true; war = warScreen(cx.ses, exitWar, !introduced); introduced = true; screen = war; },
  toast(m) { if (cx.game) cx.game.say(m); else screen?.toast(m); },
  dirty() { dirty = true; },
  battle(b, t) {
    cx.game?.destroy();
    cx.game = openBattle(app, cx.ses!, b, t, (to) => {
      cx.game = null;
      if (to === 'lesson') { train('lesson'); return; }
      const s = cx.ses;
      if (s?.S) { if (!war) ui.war(); else war.refresh(); } else if (s?.multi) setup(); else leave();
    });
  },
  battleOver(r, rep) { cx.game?.over(r); if (cx.ses?.drill && !r.quit) storage.set(TRAINED + 'drill', '1'); save(); if (rep) pending = rep; },
  lost(why) { leave(why); },
};
let pending: Parameters<WarScreen['report']>[0] = null;

// ───────── 시계 ─────────
let last = performance.now();
function pump(limit: number) {
  const now = performance.now(), dt = Math.max(0, Math.min(limit, (now - last) / 1000));
  last = now;
  const ses = cx.ses;
  // 창이 떠 있는 동안 혼자 하는 전쟁은 멈춘다.
  if (ses && (ses.multi || ses.b || !war?.modal())) ses.frame(dt);
  return dt;
}
function loop() {
  requestAnimationFrame(loop);
  const dt = pump(cx.ses?.multi ? 0.3 : 0.1);
  if (cx.game) { cx.game.frame(dt); dirty = true; return; }
  if (pending && war) { war.report(pending); pending = null; }
  if (dirty) { dirty = false; screen?.refresh(); }
  screen?.draw(dt);
  const s = cx.ses?.S;
  if (s && s.hour !== savedH && s.hour % 12 === 0) { savedH = s.hour; save(); }
}
steadyClock(() => { if (document.hidden && cx.ses?.multi) pump(1.2); });

addEventListener('keydown', (e) => {
  if (cx.game || !war || war.modal() || e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
  if (e.code === 'Space' || /^Digit[1-3]$/.test(e.code)) { e.preventDefault(); if (!e.repeat) war.key?.(e.code); }
});
addEventListener('pagehide', () => { save(); if (cx.ses?.multi) cx.ses.destroy(); }); // 바로 끊어야 남은 사람이 기다리지 않는다.
addEventListener('pageshow', (e) => { if (e.persisted && cx.ses?.multi) location.reload(); });
addEventListener('beforeunload', (e) => { if (cx.ses?.role === 'host' && cx.ses.people.length > 1) e.preventDefault(); });

function start(d: unknown) {
  const s = upgrade(d);
  form.saved = load();
  const room = /^#room-(\w{6})$/.exec(location.hash);
  if (s?.players.length) { form.saved = s; cx.ses = new Session('solo', myId(), s.players[0].name, ui); introduced = true; cx.ses.resume(s); }
  else { if (room) { form.tab = 'net'; form.code = cleanCode(room[1]); form.invited = true; } setup(); }
  requestAnimationFrame(loop);
}
hot?.snapshot?.(() => (cx.ses?.role === 'solo' && cx.ses.S && !cx.ses.lesson ? cx.ses.S : {}));
if (hot?.ready) hot.ready(start); else start(hot?.data ?? null);
(window as unknown as { warsim: unknown }).warsim = { cx, clock, form };
