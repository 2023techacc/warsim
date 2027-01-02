import { apply, battleOf, leaveSeat, log, newPlayer, newState, playerLevel, playerOf, step, takeSeat, type Result } from '../sim/engine';
import { allyBattle, applyResult, battleRank, battleSetup, cleanQuick, joinable, opSetup, quickSetup, raidSetup, raidTargets, tacSideOf, withQuick, type Op, type QuickRules, type Report } from '../sim/bridge';
import { buildBattle, buildWar, missionOf, type Camp, type Mission } from '../sim/campaign';
import { planAhead, willThink, type Plans } from '../sim/foresee';
import { makeMap } from '../sim/map';
import { asksFor } from '../sim/pact';
import { incoming } from '../sim/raids';
import { cleanSize, modeWith } from '../sim/modes';
import { cleanLevel, cleanRules, divCount } from '../sim/rules';
import { blankWorld } from '../sim/world';
import { change, editQuick, editRules, mayEdit } from './rulesEdit';
import type { BotLevel, Cmd, Level, MapSize, ModeId, Player, Rules, ShapeId, State, Terrain, World, WorldMap } from '../sim/types';
import { Drill } from '../tac/drill';
import { Battle } from '../tac/sim';
import { Mirror, cleanInput, takeSnap, type Snap } from '../tac/snap';
import { GUNS, IDLE, type Cls, type Field, type Input, type SquadOrder, type TacKind, type TacResult, type TacSetup, type TSide } from '../tac/types';
import { askWorker } from './thinker';
import { WarLesson } from './lesson';
import { enterRoom, openRoom, type Link, type Room } from '../net/link';

/** watch는 관전 */
export type Role = 'soldier' | Level | 'watch';
export interface Pick { side: number; role: Role; idx: number }
export interface Cfg { kind: 'war' | 'quick'; mode: ModeId; shape: ShapeId; /** 무작위 지도의 크기 */ size: MapSize; seed: number; tac: TacKind; terrain: Terrain; attacker: TSide; /** 상대 봇과 우리 편 봇의 난이도 */ level: BotLevel; ally: BotLevel; /** 세부 설정과 직접 구성을 쓰는지 */ custom: boolean; /** 방에서 각자 자기 나라의 세부 설정을 짜는지. 아니면 방장만 */ share: boolean; /** 세부 설정. null이면 기본값 */ rules: Rules | null; qrules: QuickRules | null; /** 직접 구성 모드의 나라들 */ world: World | null }
export interface Person { id: string; name: string; pick: Pick; host: boolean }
export type Act = Cmd
  | { t: 'seat'; side: number; role: Role; idx: number } | { t: 'promote' } | { t: 'stay' } | { t: 'transfer'; div: number }
  | { t: 'fight' } | { t: 'op'; op: Op; prov: number } | { t: 'defend' } | { t: 'join' } | /** 전투 관전. 진행 중인 전투가 없으면 prov에서 side가 벌인 전투를 봇끼리 싸우게 하고 본다. */ { t: 'watch'; prov?: number; side?: number } | { t: 'quit' }
  | { t: 'cls'; cls: Cls } | { t: 'squad'; order: SquadOrder } | { t: 'chat'; text: string };
/** 전투가 벌어지는 동안 밖에 있는 사람에게 보여 줄 요약 */
export interface Live { place: string; kind: TacKind; prov: number; nations: [number, number]; names: string[] }
export interface Ui {
  lobby(): void; war(): void; toast(m: string): void; dirty(): void;
  battle(b: Battle, setup: TacSetup): void; battleOver(r: TacResult, rep: Report | null): void; lost(why: string): void;
}
const RATE = [0, 0.8, 2.5, 7];
const text = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const ok = (msg = ''): Result => ({ ok: true, msg }), no = (msg: string): Result => ({ ok: false, msg });
export const newCfg = (): Cfg => ({ kind: 'war', mode: 'classic', shape: 'continent', size: 1, seed: (Math.random() * 1e9) | 0, tac: 'assault', terrain: 'plain', attacker: 0, level: 1, ally: 1, custom: false, share: false, rules: null, qrules: null, world: null });
/** 남이 보낸 선택을 실제로 있는 값으로 다듬는다. */
function cleanPick(x: unknown, cfg: Cfg): Pick {
  const o = (x ?? {}) as Partial<Pick>, N = cfg.kind === 'quick' ? 2 : modeWith(cfg.mode, cfg.world, cfg.size).nations.length;
  const int = (v: unknown, hi: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < hi ? v as number : 0);
  const side = int(o.side, N), role: Role = (['S', 'C', 'D', 'soldier', 'watch'] as const).find((r) => r === o.role) ?? 'soldier';
  return { side, role, idx: int(o.idx, role === 'S' || role === 'watch' ? 1 : role === 'C' ? 2 : cfg.kind === 'quick' ? 1 : divCount(cfg.mode, cfg.rules, side, cfg.world, cfg.size)) };
}

/**
 * 게임 한 판의 진행을 맡는다. 혼자 하기와 방장은 여기서 시뮬레이션을 돌리고,
 * 손님은 행동을 보내고 받은 상태를 보여 주기만 한다.
 */
export class Session {
  cfg = newCfg(); people: Person[] = []; started = false; code = '';
  S: State | null = null; M: WorldMap | null = null; speed = 0; hunt = false;
  b: Battle | null = null; setup: TacSetup | null = null; hu = -1; paused = false; live: Live | null = null;
  chat: { from: string; text: string }[] = [];
  private links = new Map<string, Link>(); private up: Link | null = null; private room: Room | null = null;
  private acc = 0; private sent = 0; private logSent = 0; private asked = new Map<string, number>(); private snapT = 0; private warT = 0; private pingT = 0;
  private gone = new Map<string, { p: Player; role: Role; idx: number }>(); private mirror: Mirror | null = null; private watch = new Set<string>(); private opened = false; /** 손님이 대기실 화면을 이미 띄웠는지. 소식마다 새로 만들면 보던 자리를 잃는다. */ private met = false;
  /** 훈련 중이면 진행을 맡는 쪽 */ drill: Drill | null = null; lesson: WarLesson | null = null;
  /** 캠페인 전투 임무 */ quest: Mission | null = null; /** 임무가 끝났을 때 보여 줄 결과 */ result = '';
  /** 여럿이 할 때 시작 전에 병과를 고를 시간 */ wait = 0;
  private inp: Input = { ...IDLE }; private inT = 0;
  /** 내가 지금 전투를 관전하는 중인지(방장과 혼자 하기), 혼자 관전할 때의 배속 */ private eye = false; pace = 1;

  constructor(public role: 'solo' | 'host' | 'guest', public me: string, public name: string, private ui: Ui) {}
  get multi() { return this.role !== 'solo'; }
  get meP(): Player | undefined { return this.S ? playerOf(this.S, this.me) : undefined; }
  get mission(): Mission | undefined { return this.S ? missionOf(this.S.camp) : this.quest ?? undefined; }
  get boss() { return this.role !== 'guest'; }
  /** 이 전쟁에서 관전으로 바꿀 수 있는지: 커스텀과 친구와 하기 */
  get canWatch() { return !!this.S && !this.S.camp && !this.lesson && (this.multi || !!this.S.open); }
  /** 자리에 앉은 사람이 없어서 관전자가 전투를 골라 볼 수 있는지 */
  get idle() { return !!this.S && !this.S.players.some((p) => p.seat >= 0 || p.div >= 0); }

  // ───────── 시작 ─────────
  resume(S: State) {
    this.S = S; this.M = makeMap(S.seed, S.shape, S.world, S.size); this.started = true; this.speed = 0;
    if (!playerOf(S, this.me) && S.players[0]) S.players[0].id = this.me;
    S.players = S.players.filter((p) => { if (p.id !== this.me) leaveSeat(S, p); return p.id === this.me; });
    this.ui.war();
  }
  startWar(): boolean {
    const M = makeMap(this.cfg.seed, this.cfg.shape, this.cfg.world, this.cfg.size), S = newState(M, this.cfg.seed, this.cfg.mode, this.cfg.level, this.cfg.rules, this.cfg.ally);
    S.rng = (Math.random() * 1e9) | 0; // 같은 지도로 다시 해도 다르게 흘러간다.
    if (this.cfg.custom && !this.multi) S.open = true;
    this.S = S; this.M = M; this.started = true; this.speed = 0; this.logSent = 0;
    for (const q of this.people) this.seatNew(q);
    this.ui.war(); this.castRoom(); this.castWar(true);
    return true;
  }
  private seatNew(q: Person) {
    const S = this.S!, p = newPlayer(q.id, q.name, q.pick.side);
    S.players.push(p);
    if (q.pick.role === 'watch') { p.side = -1; p.watch = true; return; }
    if (!takeSeat(S, p, q.pick.role, q.pick.idx, q.pick.side)) takeSeat(S, p, 'soldier', 0, q.pick.side);
  }
  startQuick() {
    const c = this.cfg;
    this.started = true;
    const play = this.people.filter((q) => q.pick.role !== 'watch'), lv = (i: number) => (play.some((q) => q.pick.side === i) ? c.ally : c.level);
    this.begin(withQuick(quickSetup(c.tac, c.terrain, c.attacker, (Math.random() * 1e9) | 0, [lv(0), lv(1)]), c.qrules));
    if (!play.length) this.wait = 0;
    for (const q of this.people) if (q.pick.role === 'watch') this.look(q.id); else this.enter(q.id);
    this.castRoom();
  }
  startMission(m: Mission, c: Camp) {
    const seed = (Math.random() * 1e9) | 0;
    this.started = true; this.result = '';
    if (m.t === 'battle') { this.quest = m; this.begin(buildBattle(m, c, seed)); this.enter(this.me); return; }
    const { S, M } = buildWar(m, c, { id: this.me, name: this.name });
    S.rng = seed; this.S = S; this.M = M; this.speed = 0;
    this.ui.war();
  }
  startDrill() {
    this.started = true; this.drill = new Drill();
    this.begin(this.drill.b.s, this.drill.b); this.enter(this.me);
  }
  startLesson() {
    const l = this.lesson = new WarLesson(this.me, this.name);
    this.S = l.S; this.M = l.M; this.started = true; this.speed = 0; this.ui.war();
  }
  setLevel(k: 'level' | 'ally', n: BotLevel) { if (this.S && this.boss) { this.S[k] = n; this.cfg[k] = n; this.poke(); this.ui.dirty(); } }
  backToLobby() { this.started = false; this.S = null; this.M = null; this.b = null; this.live = null; this.castRoom(); this.ui.lobby(); }

  async host(): Promise<void> {
    this.room = await openRoom((l) => this.greet(l));
    this.code = this.room.code;
    this.people = [{ id: this.me, name: this.name, pick: { side: 0, role: 'soldier', idx: 0 }, host: true }];
    this.ui.lobby();
  }
  async join(code: string): Promise<void> {
    this.up = await enterRoom(code);
    this.code = code;
    this.up.onMsg = (m) => this.fromHost(m);
    this.up.onClose = () => this.ui.lost('방장과 연결이 끊겼습니다.');
    this.up.send({ k: 'hello', id: this.me, name: this.name });
  }
  destroy() {
    this.ui = new Proxy({} as Ui, { get: () => () => {} });
    for (const l of this.links.values()) { l.send({ k: 'bye' }); l.onClose = () => {}; }
    this.up?.close();
    const r = this.room; setTimeout(() => r?.close(), 300);
  }

  // ───────── 방장: 손님 응대 ─────────
  private greet(l: Link) {
    let id = '';
    l.onMsg = (m) => {
      if (!id) {
        if (m.k !== 'hello') return;
        if (this.links.size >= 15) { l.send({ k: 'full' }); return; }
        id = text(m.id, 40) || crypto.randomUUID();
        if (this.people.some((p) => p.id === id)) id = `${id}-${Math.random().toString(36).slice(2, 7)}`;
        this.links.set(id, l);
        this.people.push({ id, name: text(m.name, 12) || '무명', pick: cleanPick({ side: this.people.length % 2 }, this.cfg), host: false });
        l.send({ k: 'you', id });
        const old = this.gone.get(id);
        if (this.S && old) {
          this.gone.delete(id);
          this.S.players.push(old.p);
          const merit = old.p.merit;
          if (old.role !== 'watch' && !takeSeat(this.S, old.p, old.role, old.idx)) takeSeat(this.S, old.p, 'soldier', 0);
          old.p.merit = merit;
        }
        this.castRoom();
        if (this.S) this.sendWar(id, true);
        this.ui.toast(`${this.nameOf(id)} 님이 들어왔습니다.`); this.ui.dirty();
        return;
      }
      const q = this.people.find((p) => p.id === id);
      if (!q) return;
      if (m.k === 'pick') { q.pick = this.freePick(id, cleanPick(m.pick, this.cfg)) ?? q.pick; this.castRoom(); this.ui.dirty(); }
      if (m.k === 'rule' && typeof m.v === 'string' && m.v.length < 40) this.edit(id, m.set === 'qrule' ? 'qrule' : 'rule', m.v);
      if (m.k === 'act' && m.a && typeof m.a === 'object') { const r = this.remote(id, m.a as Act); if (r.msg) l.send({ k: 'toast', m: r.msg }); this.poke(); }
      if (m.k === 'in') { const i = cleanInput(m.i); if (i) this.feed(id, i); }
    };
    l.onClose = () => this.drop(id);
  }
  private nameOf = (id: string) => this.people.find((p) => p.id === id)?.name ?? '무명';
  private drop(id: string) {
    if (!this.links.delete(id)) return;
    this.watch.delete(id);
    this.b?.leave(id);
    const S = this.S, p = S && playerOf(S, id);
    if (S && p) {
      const lv = playerLevel(S, p), idx = lv === 'soldier' ? Math.max(0, (S.divs[p.div]?.num ?? 1) - 1) : S.seats[p.seat].idx;
      this.gone.set(id, { p, role: p.watch ? 'watch' : lv, idx });
      leaveSeat(S, p);
      S.players = S.players.filter((x) => x !== p);
    }
    this.vacate();
    this.ui.toast(`${this.nameOf(id)} 님이 나갔습니다.${p?.watch || !p ? '' : ' 자리는 봇이 맡습니다.'}`);
    this.people = this.people.filter((q) => q.id !== id);
    this.castRoom(); this.ui.dirty();
  }
  /** 지휘관 자리는 한 사람만. 이미 누가 골랐으면 null */
  private freePick(id: string, k: Pick): Pick | null {
    if (this.cfg.kind === 'quick' || k.role === 'soldier' || k.role === 'watch') return k;
    return this.people.some((p) => p.id !== id && p.pick.side === k.side && p.pick.role === k.role && p.pick.idx === k.idx) ? null : k;
  }
  pick(k: Pick) {
    if (this.up) { this.up.send({ k: 'pick', pick: k }); return; }
    const q = this.people.find((p) => p.id === this.me), f = this.freePick(this.me, cleanPick(k, this.cfg));
    if (q && f) q.pick = f; else this.ui.toast('이미 다른 사람이 고른 자리입니다.');
    this.castRoom(); this.ui.dirty();
  }
  /** 세부 설정 단추 하나. 손님 것은 방장이 권한을 보고 처리한다. */
  rule(set: 'rule' | 'qrule', v: string) { if (this.up) this.up.send({ k: 'rule', set, v }); else this.edit(this.me, set, v); }
  private edit(id: string, set: 'rule' | 'qrule', v: string) {
    if (this.started || !mayEdit(this.cfg, this.people, id, v)) return;
    const r = set === 'rule' ? editRules(this.cfg, v) : editQuick(this.cfg, v);
    if (r) this.setCfg(r);
  }
  setCfg(c: Partial<Cfg>) {
    change(this.cfg, c);
    const used = this.people; this.people = [];
    for (const q of used) { q.pick = this.freePick(q.id, cleanPick(q.pick, this.cfg)) ?? { side: q.pick.side, role: 'soldier', idx: 0 }; this.people.push(q); }
    this.castRoom(); this.ui.dirty();
  }
  private cast(m: unknown) { for (const l of this.links.values()) l.send(m); }
  private castRoom() { if (this.role === 'host') this.cast({ k: 'room', cfg: this.cfg, people: this.people, started: this.started, war: !!this.S, live: this.live }); }
  /** 기록은 새로 생긴 줄만 보낸다. */
  private castWar(full = false) {
    if (!this.S || this.role !== 'host') return;
    for (const id of this.links.keys()) this.sendWar(id, full);
    this.logSent = this.S.logId; this.warT = 0.22; this.sent = this.S.hour;
  }
  private sendWar(id: string, full: boolean) {
    const S = this.S!;
    this.links.get(id)?.send({ k: 'war', full, s: { ...S, log: full ? S.log.slice(-80) : S.log.filter((l) => l.id > this.logSent) }, speed: this.speed, live: this.live });
  }

  // ───────── 손님: 받은 소식 ─────────
  private fromHost(m: Record<string, unknown>) {
    switch (m.k) {
      case 'you': this.me = String(m.id); break;
      case 'full': this.up!.onClose = () => {}; this.ui.lost('방이 가득 찼습니다.'); break;
      case 'bye': this.up!.onClose = () => {}; this.ui.lost('방장이 방을 닫았습니다.'); break;
      case 'room': {
        const was = this.started, c = m.cfg as Cfg;
        c.level = cleanLevel(c.level); c.ally = cleanLevel(c.ally);
        c.size = cleanSize(c.size, c.shape);
        c.world = c.mode === 'custom' ? makeMap(c.seed, c.shape, c.world ?? blankWorld(2), c.size).world! : null;
        if (c.rules) c.rules = cleanRules(c.rules, c.mode, c.world, c.size);
        if (c.qrules) c.qrules = cleanQuick(c.qrules, c.tac, c.attacker);
        this.cfg = m.cfg as Cfg; this.people = m.people as Person[]; this.started = m.started === true; this.live = m.live as Live | null;
        if (!this.started && (was || this.b)) { this.S = null; this.M = null; if (!this.b) this.ui.lobby(); } else if (!this.met) this.ui.lobby(); else this.ui.dirty();
        this.met = true;
        break;
      }
      case 'war': {
        const s = m.s as State, first = !this.S;
        s.level = cleanLevel(s.level); s.ally = cleanLevel(s.ally);
        if (s.size !== undefined) s.size = cleanSize(s.size, s.shape);
        if (s.rules) s.rules = cleanRules(s.rules, s.mode, s.world, s.size);
        if (!m.full && this.S) s.log = [...this.S.log, ...s.log.filter((l) => l.id > (this.S!.log.at(-1)?.id ?? 0))].slice(-160);
        if (!this.M || this.M.seed !== s.seed || this.M.shape !== s.shape || (this.M.size ?? 1) !== (s.size ?? 1) || JSON.stringify(this.M.world) !== JSON.stringify(s.world)) this.M = makeMap(s.seed, s.shape, s.world, s.size);
        this.S = s; this.speed = m.speed as number; this.live = m.live as Live | null; this.started = true;
        if (first && !this.b) this.ui.war(); else this.ui.dirty();
        break;
      }
      case 'toast': this.ui.toast(text(m.m, 200)); break;
      case 'chat': this.say(text(m.from, 12), text(m.text, 120)); break;
      case 'battle': {
        const t = m.setup as TacSetup, b = new Battle(t, m.field as Field);
        this.b = b; this.setup = t; this.hu = m.hu as number; this.mirror = new Mirror(b, () => this.hu); this.opened = false; this.inp = { ...IDLE };
        break;
      }
      case 'snap':
        if (!this.b || !this.mirror) break;
        this.mirror.apply(m.s as Snap);
        if (!this.opened) { this.opened = true; this.ui.battle(this.b, this.setup!); }
        break;
      case 'over': if (this.b) { this.b.over = m.r as TacResult; this.ui.battleOver(m.r as TacResult, m.rep as Report | null); this.b = null; this.mirror = null; } break;
    }
  }

  // ───────── 행동 ─────────
  act(a: Act) {
    if (this.up) { this.up.send({ k: 'act', a }); return; }
    const r = this.handle(this.me, a);
    if (r.msg) this.ui.toast(r.msg);
    this.poke(); this.ui.dirty();
  }
  /** 남이 보낸 명령은 숫자가 모두 정상일 때만 받고, 잘못된 모양이 방장을 멈추게 두지 않는다. */
  private remote(id: string, a: Act): Result {
    const sane = (v: unknown): boolean => (typeof v === 'number' ? Number.isFinite(v) && Math.abs(v) < 1e6 && (a.t === 'squad' || Number.isInteger(v)) : Array.isArray(v) ? v.length === 3 && v.every((x) => typeof x === 'number' && x >= 0 && sane(x)) : true);
    try { return Object.values(a).every(sane) ? this.handle(id, a) : no('잘못된 명령입니다.'); } catch (e) { console.warn('손님 명령 오류', e); return no('처리할 수 없는 명령입니다.'); }
  }
  private handle(id: string, a: Act): Result {
    if (a.t === 'chat') { const t = text(a.text, 120); if (t) { this.say(this.nameOf(id), t); this.cast({ k: 'chat', from: this.nameOf(id), text: t }); } return ok(); }
    if (a.t === 'cls' || a.t === 'squad') {
      const h = this.b?.humans.find((x) => x.pid === id && !x.quit);
      if (!h) return ok();
      if (a.t === 'cls' && Object.hasOwn(GUNS, a.cls)) { h.cls = a.cls; if (this.b!.t - h.since < 8 && this.b!.units[h.unit].alive) this.b!.equip(this.b!.units[h.unit], a.cls); }
      if (a.t === 'squad') {
        const o = a.order;
        h.order = o?.k === 'go' && Number.isFinite(o.x) && Number.isFinite(o.y) ? { k: 'go', x: o.x, y: o.y } : o?.k === 'follow' ? { k: 'follow' } : { k: 'auto' };
        for (const u of this.b!.units) if (u.squad === this.b!.units[h.unit].squad) u.repath = 0;
      }
      return ok();
    }
    if (a.t === 'quit') {
      const b = this.b;
      if (!b || b.over) return ok();
      if (!b.humans.some((h) => h.pid === id && !h.quit)) { this.unlook(id); return ok(); }
      b.leave(id);
      this.live!.names = b.humans.filter((h) => !h.quit).map((h) => h.name);
      if (b.over) return ok(); // 마지막 사람이 떠났으면 closeBattle이 모두에게 알린다.
      const r: TacResult = { winner: 0, quit: true, losses: [...b.losses], humans: [] };
      if (id === this.me) this.ui.battleOver(r, null); else { this.watch.delete(id); this.links.get(id)?.send({ k: 'over', r, rep: null }); }
      return ok();
    }
    if (a.t === 'join') return this.enter(id);
    if (a.t === 'watch') return this.look(id, a.prov, a.side);
    const S = this.S, M = this.M;
    if (!S || !M) return no('');
    let p = playerOf(S, id);
    if (a.t === 'seat') {
      const k = { side: a.side, role: a.role, idx: a.idx };
      if (k.role === 'watch') {
        if (!this.canWatch) return no('이 전쟁에서는 관전할 수 없습니다.');
        if (this.b?.humans.some((h) => h.pid === id && !h.quit)) return no('전투가 끝난 뒤에 바꿀 수 있습니다.');
        if (p?.watch) return ok();
        if (!p) { p = newPlayer(id, this.nameOf(id), 0); S.players.push(p); }
        leaveSeat(S, p); p.side = -1; p.offer = null; p.watch = true;
        this.tellAll(`${p.name} 님이 관전을 시작했습니다.`);
        return ok();
      }
      if (!['S', 'C', 'D', 'soldier'].includes(k.role) || !Number.isInteger(k.side) || !Number.isInteger(k.idx)) return no('없는 자리입니다.');
      if (!p) { p = newPlayer(id, this.nameOf(id), 0); S.players.push(p); }
      const rank = p.rank;
      if (!takeSeat(S, p, k.role as 'soldier' | Level, k.idx, k.side)) { if (p.seat < 0 && p.div < 0) S.players = S.players.filter((x) => x !== p); return no('그 자리에는 앉을 수 없습니다.'); }
      if (k.role === 'soldier') p.merit = [0, 15, 40, 75, 120, 170][rank];
      // 다 보고 있던 사람이 자리에 앉으면 모두가 알아야 한다.
      if (p.watch) { delete p.watch; this.tellAll(`관전하던 ${p.name} 님이 ${S.names[p.side].short}에서 자리를 맡았습니다.`); }
      return ok();
    }
    if (!p) return no('먼저 자리를 고르십시오.');
    switch (a.t) {
      case 'promote': {
        const o = p.offer, d = S.divs[p.div];
        if (!o || !d && o !== 'S') return no('승진 제안이 없습니다.');
        if (!takeSeat(S, p, o, o === 'D' ? d.num - 1 : o === 'C' ? d.corps : 0)) return no('그 자리에는 이미 다른 사람이 있습니다.');
        log(S, { kind: 'career', side: p.side, text: `${p.name}, ${{ D: '사단장', C: '군단장', S: '총사령관' }[o]} 취임.` });
        return ok();
      }
      case 'stay': p.offer = null; p.merit = Math.round(p.merit * 0.7); return ok();
      case 'transfer': {
        const d = S.divs[a.div];
        if (p.seat >= 0 || !d || d.side !== p.side) return no('옮길 수 없는 부대입니다.');
        p.div = d.id; this.asked.delete(id); return ok('부대를 옮겼습니다.');
      }
      case 'fight': {
        if (this.b) return no('지금은 다른 전투가 진행 중입니다.');
        const x = joinable(S, p) ?? allyBattle(S, M, p);
        if (!x) return no('참가할 전투가 없습니다.');
        this.begin(battleSetup(S, M, x)); return this.enter(id);
      }
      case 'op': {
        if (this.b) return no('지금은 다른 전투가 진행 중입니다.');
        if (!['raid', 'ambush'].includes(a.op) || !raidTargets(S, M, p).includes(a.prov)) return no('지금은 그 작전을 할 수 없습니다.');
        this.begin(opSetup(S, M, p, a.prov, a.op)); return this.enter(id);
      }
      case 'defend': {
        if (this.b) return no('지금은 다른 전투가 진행 중입니다.');
        const x = incoming(S, p);
        if (!x) return no('지금은 막을 습격이 없습니다.');
        S.raids = S.raids!.filter((q) => q !== x);
        this.begin(raidSetup(S, M, x)); return this.enter(id);
      }
      default: return p.seat < 0 ? no('병사는 명령을 내릴 수 없습니다.') : apply(S, M, p.seat, a);
    }
  }
  private say(from: string, t: string) { this.chat.push({ from, text: t }); if (this.chat.length > 50) this.chat.shift(); this.ui.toast(`${from}: ${t}`); this.ui.dirty(); }

  private tellAll(m: string) { if (this.multi) { this.ui.toast(m); this.cast({ k: 'toast', m }); } }

  /** 다음 프레임에 바로 모두에게 알린다. */
  private poke() { this.warT = 0; this.sent = -1; }

  // ───────── 전투 ─────────
  private begin(t: TacSetup, b = new Battle(t)) {
    if (this.role === 'host') b.drain();
    this.eye = false; this.pace = 1;
    this.b = b; this.setup = t; this.hunt = false; this.paused = !this.multi; this.wait = this.multi ? 6 : 0; this.snapT = 0;
    if (!this.multi) this.speed = 0;
    this.live = { place: t.place, kind: t.kind, prov: t.prov, nations: [t.sides[0].nation, t.sides[1].nation], names: [] };
    this.poke();
  }
  /** 진행 중인 전투에 봇 병사의 자리로 들어간다. */
  private enter(id: string): Result {
    const b = this.b, t = this.setup, S = this.S;
    if (!b || !t || b.over) return no('진행 중인 전투가 없습니다.');
    const p = S ? playerOf(S, id) : undefined, q = this.people.find((x) => x.id === id);
    const side = S ? (p ? tacSideOf(t, S, p.side) : -1) : ((q?.pick.side ?? 0) as TSide);
    if (side < 0) return no('우리 편이 없는 전투라 참가할 수 없습니다.');
    const hu = b.join(id, p?.name ?? q?.name ?? this.name, side as TSide, p ? battleRank(S!, p) : this.quest?.t === 'battle' ? this.quest.rank : 5);
    if (hu < 0) return no('전장에 자리가 없습니다.');
    this.live!.names = b.humans.filter((h) => !h.quit).map((h) => h.name);
    if (id === this.me) { this.hu = hu; this.ui.battle(b, t); } else { this.watch.add(id); this.links.get(id)?.send({ k: 'battle', setup: t, field: b.f, hu }); }
    return ok();
  }
  /** 전투를 관전한다. 싸우는 사람이 아무도 없는 전쟁이면 봇끼리의 전투를 골라 볼 수 있고, 그 결과가 전쟁에 그대로 반영된다. */
  private look(id: string, prov = -1, by = -1): Result {
    const S = this.S, M = this.M, p = S ? playerOf(S, id) : undefined;
    if (S && (!this.canWatch || (p && (p.seat >= 0 || p.div >= 0)))) return no('관전으로 바꾼 뒤에 볼 수 있습니다.');
    if (!this.b && S && M) {
      if (!this.idle) return no('지금은 진행 중인 전투가 없습니다.');
      const x = S.winner === null ? S.battles.find((q) => q.prov === prov && q.atkSide === by) : undefined;
      if (!x) return no('이미 끝난 전투입니다.');
      this.begin(battleSetup(S, M, x)); this.wait = 0;
    }
    const b = this.b, t = this.setup;
    if (!b || !t || b.over) return no('진행 중인 전투가 없습니다.');
    if (b.humans.some((h) => h.pid === id && !h.quit)) return ok();
    if (id === this.me) { this.eye = true; this.hu = -1; this.ui.battle(b, t); } else { this.watch.add(id); this.links.get(id)?.send({ k: 'battle', setup: t, field: b.f, hu: -1 }); }
    return ok();
  }
  private unlook(id: string) {
    const r: TacResult = { winner: 0, quit: true, losses: [...this.b!.losses], humans: [] }, mine = id === this.me && this.eye;
    if (mine) this.eye = false; else if (!this.watch.delete(id)) return;
    this.vacate();
    if (mine) this.ui.battleOver(r, null); else this.links.get(id)?.send({ k: 'over', r, rep: null });
  }
  /** 싸우는 사람도 보는 사람도 없는 전투는 없던 일로 하고, 전쟁의 계산에 맡긴다. */
  private vacate() {
    const b = this.b;
    if (!b || b.over || this.eye || this.watch.size || b.humans.some((h) => !h.quit)) return;
    this.b = null; this.setup = null; this.live = null;
    if (!this.S) { this.started = false; this.castRoom(); }
    this.poke(); this.ui.dirty();
  }
  private feed(id: string, i: Input) {
    const h = this.b?.humans.find((x) => x.pid === id && !x.quit);
    if (h) h.inp = { ...i, reload: i.reload || h.inp.reload, special: i.special || h.inp.special, strike: i.strike || h.inp.strike, shell: i.shell || h.inp.shell };
  }
  input(i: Input) {
    if (!this.up) { this.feed(this.me, i); return; }
    const p = this.inp;
    this.inp = { ...i, reload: i.reload || p.reload, special: i.special || p.special, strike: i.strike || p.strike, shell: i.shell || p.shell };
  }
  private closeBattle() {
    const b = this.b!, t = this.setup!, r = b.over!;
    const reps = this.S ? applyResult(this.S, this.M!, t, r) : new Map<string, Report>();
    this.b = null; this.live = null;
    if (this.role === 'host') {
      const s = takeSnap(b);
      for (const id of this.watch) { this.links.get(id)?.send({ k: 'snap', s }); this.links.get(id)?.send({ k: 'over', r, rep: reps.get(id) ?? null }); }
    }
    this.watch.clear();
    const saw = this.eye; this.eye = false;
    if (saw || b.humans.some((h) => h.pid === this.me)) this.ui.battleOver(r, reps.get(this.me) ?? null);
    if (!this.S) { this.started = false; this.castRoom(); }
    this.castWar(); this.ui.dirty();
  }

  // ───────── 매 프레임 ─────────
  frame(dt: number) {
    if ((this.pingT -= dt) <= 0) {
      this.pingT = 3;
      if (this.up) this.up.send({ k: 'ping' });
      this.cast({ k: 'ping' });
      const now = performance.now();
      for (const [id, l] of [...this.links]) if (now - l.seen > 20000) { l.close(); this.drop(id); }
      if (this.up && now - this.up.seen > 20000) { const u = this.up; u.onClose = () => {}; u.close(); this.ui.lost('방장의 응답이 없습니다.'); return; }
    }
    if (this.role === 'guest') {
      if (!this.b) return;
      this.mirror?.advance(dt, this.inp);
      if (this.hu >= 0 && (this.inT -= dt) <= 0) { this.inT = 1 / 30; this.up!.send({ k: 'in', i: this.inp }); this.inp = { ...this.inp, reload: false, special: false, strike: false, shell: false }; }
      return;
    }
    if (this.b) {
      if (this.wait > 0) this.wait -= dt;
      else if (!this.paused || this.multi) { const d = dt * (this.multi ? 1 : this.pace), n = Math.max(1, Math.ceil(d / 0.012)); for (let i = 0; i < n && !this.b.over; i++) { this.b.update(d / n); this.drill?.update(dt / n); } }
      if (this.b.over) { this.closeBattle(); return; }
      if (this.watch.size && (this.snapT -= dt) <= 0) { this.snapT = 0.05; const s = { k: 'snap', s: takeSnap(this.b) }; for (const id of this.watch) this.links.get(id)?.send(s); }
      if (this.multi && !this.eye && !this.b.humans.some((h) => h.pid === this.me && !h.quit)) this.b.events.length = 0;
    } else if (this.S && this.S.winner === null) {
      const r = this.hunt ? 30 : RATE[this.speed];
      if (r) {
        this.acc += dt * r;
        // 뒤로 미뤄진 탭은 1초에 한 번만 불리므로 한 번에 많이 한다.
        const ms = dt > 0.5 ? 500 : this.acc >= 1 ? 9 : 5, t0 = performance.now();
        if (this.acc < 1) this.think(ms);
        while (this.acc >= 1 && !this.b) {
          if (!this.think(ms - (performance.now() - t0))) { this.acc = Math.min(this.acc, dt > 0.5 ? this.acc : 1); break; }
          this.acc -= 1; this.tick(); if (!this.speed && !this.hunt) { this.acc = 0; break; }
        }
      }
    }
    this.warT -= dt;
    if (this.role === 'host' && this.S && this.links.size && this.warT <= 0 && (this.sent !== this.S.hour || this.warT < -1)) this.castWar();
  }
  /** 미리 하고 있는 최강 봇의 생각. from은 생각을 시작한 때의 형편 */
  private plan: { from: string; /** 워커가 맡았으면 null */ g: Generator<void, Plans> | null; done: Plans | null } | null = null;
  /** 다음 한 시간을 돌릴 준비가 됐는지. 오래 걸리는 생각은 워커에 맡기고, 안 되면 ms만큼씩 여러 프레임에 나눠 한다. */
  private think(ms: number): boolean {
    const S = this.S!;
    if (!willThink(S)) { this.plan = null; return true; }
    const now = () => JSON.stringify({ ...S, log: [] }), end = performance.now() + ms;
    if (!this.plan) {
      const p = this.plan = { from: now(), g: null as Generator<void, Plans> | null, done: null as Plans | null };
      const self = () => { p.g = planAhead(S, this.M!); };
      if (!askWorker(p.from, (r) => { if (r) p.done = r; else self(); })) self();
    }
    while (this.plan.g && !this.plan.done && performance.now() < end) { const r = this.plan.g.next(); if (r.done) this.plan.done = r.value; }
    if (!this.plan.done) return false;
    // 생각하는 사이 사람이 명령을 내렸으면 처음부터 다시 생각한다.
    if (this.plan.from !== now()) { this.plan = null; return false; }
    return true;
  }
  private tick() {
    const S = this.S!, before = S.players.map((p) => [p, p.offer, p.seat] as const);
    const old = new Set(S.raids), heard = S.logId;
    step(S, this.M!, this.plan?.done ?? undefined); this.plan = null;
    if (S.winner !== null) { this.speed = 0; this.hunt = false; }
    for (const [p, offer, seat] of before) if (!this.multi && ((p.offer && !offer) || p.seat !== seat)) { this.speed = 0; this.hunt = false; }
    for (const p of S.players) {
      if (playerLevel(S, p) === 'S') {
        // 동맹의 부탁은 시간을 멈추고 알린다. 다른 소식은 흘려 보낸다.
        const word = S.log.filter((l) => l.id > heard && l.kind === 'ally' && l.side === p.side).at(-1), m = word ? `${word.from}: ${word.text}` : '';
        if (asksFor(S, p.side).some((a) => a.at === S.hour)) this.alert(p.id, m); else if (m) { if (p.id === this.me) this.ui.toast(m); else this.links.get(p.id)?.send({ k: 'toast', m }); }
      }
      const x = incoming(S, p);
      if (x && !old.has(x)) this.alert(p.id); // 내용은 지도 위 안내판에 나온다.
      const b = joinable(S, p), key = b ? b.prov * 10000 + b.since : -1;
      if (playerLevel(S, p) !== 'soldier' || !b || this.asked.get(p.id) === key) continue;
      this.asked.set(p.id, key);
      this.alert(p.id, `${this.M!.provs[b.prov].name}에서 전투가 시작됐습니다.`);
    }
    this.ui.dirty();
  }
  /** 나설 일이 생겼다고 알린다. 혼자면 시간을 멈추고, 여럿이면 놓치지 않게 천천히 흐른다. */
  private alert(id: string, m = '') {
    if (this.multi) this.speed = Math.min(this.speed, 1); else this.speed = 0;
    this.hunt = false;
    if (!m) return;
    if (id === this.me) this.ui.toast(m); else this.links.get(id)?.send({ k: 'toast', m });
  }
  setSpeed(n: number) { if (this.boss) { this.speed = n; this.hunt = false; this.poke(); this.ui.dirty(); } }
  setHunt() { if (!this.multi) { this.hunt = !this.hunt; this.speed = 0; this.ui.dirty(); } }
  /** 내 사단이 교전 중인지. 지도에서 참전 안내를 띄울 때 쓴다. */
  canJoinLive() { const p = this.meP; return !!(this.live && this.S && p && !this.b && this.live.nations.some((n) => this.S!.team[n] === this.S!.team[p.side])); }
  myBattle() { const p = this.meP; return p && p.div >= 0 && this.S ? battleOf(this.S, p.div) : undefined; }
}
