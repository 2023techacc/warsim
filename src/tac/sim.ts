import { rand, range, type RngBox } from '../sim/rng';
import { josa } from '../sim/text';
import type { BotLevel } from '../sim/types';
import { gridClear, makeField, makeGrid, route, type Grid } from './field';
import { COVER, guard, hidePoints, stops } from './hide';
import { TIME, GUNS, IDLE, LOB, type Bullet, type Cls, type Corpse, type Ev, type Field, type Fx, type Human, type Incoming, type Input, type Nade, type Pos, type TacResult, type TacSetup, type Tank, type TSide, type Unit } from './types';

const SPEED = 92, UNIT_R = 9;
/** 난이도별로 엄폐물을 찾아 뛰는 거리, 엄폐를 따지는 정도, 떨어지는 폭탄을 알아채는 확률과 걸리는 시간. 쉬움은 따지지 않는다. */
const REACH = [0, 90, 115, 190], CARE = [0, 200, 240, 420], WARY = [0, 0.5, 0.65, 1], NOTICE = [0, 0.6, 0.5, 0.2];
/** 공격하는 봇이 엄폐물로 뛰는 비율. 나머지는 계속 밀고 나간다. 모두 숨으면 공격이 지나치게 유리해진다. */
const DUCK = [0, 0.4, 0.4, 1];
/** 포격은 상병부터, 폭격은 하사부터 부른다. 포격은 한 번 부르면 잠시 기다려야 한다. */
export const SHELL_RANK = 2, SHELL_WAIT = 18;
/** 박격포로 겨눈 자리. 너무 가깝거나 멀면 닿는 곳으로 옮긴다. */
export function lobAt(u: Pos, x: number, y: number): Pos {
  const d = Math.hypot(x - u.x, y - u.y) || 1, k = Math.max(LOB[0], Math.min(LOB[1], d)) / d;
  return { x: u.x + (x - u.x) * k, y: u.y + (y - u.y) * k };
}
/** 언덕 위에서 적을 알아보는 거리의 배율 */
export const HIGH = 1.35;
const ang = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** 선분이 사각형에 처음 닿는 비율(0~1). 닿지 않으면 -1 */
function segRect(ax: number, ay: number, bx: number, by: number, x: number, y: number, w: number, h: number): number {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - x], [dx, x + w - ax], [-dy, ay - y], [dy, y + h - ay]]) {
    if (p === 0) { if (q < 0) return -1; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return -1; if (r > t0) t0 = r; } else { if (r < t0) return -1; if (r < t1) t1 = r; }
  }
  return t0;
}
function segCircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: number): number {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / L));
  const ex = ax + dx * t - cx, ey = ay + dy * t - cy;
  return ex * ex + ey * ey <= r * r ? t : -1;
}

/** 다음 중계까지 쌓아 두는 변화. 접속한 사람이 있을 때만 쓴다. */
export interface Delta { fx: Fx[]; ev: Ev[]; dead: Corpse[]; scars: { x: number; y: number; r: number }[]; walls: number[]; blobs: number[] }
const delta = (): Delta => ({ fx: [], ev: [], dead: [], scars: [], walls: [], blobs: [] });

/** 분대 전투 한 판. 화면 없이도 돌아가고, 사람은 봇 병사의 몸을 빌려 들어온다. */
export class Battle {
  f: Field; g: Grid; tg: Grid; rng: RngBox;
  units: Unit[] = []; tanks: Tank[] = []; bullets: Bullet[] = []; nades: Nade[] = []; fx: Fx[] = []; incoming: Incoming[] = [];
  corpses: Corpse[] = []; scars: { x: number; y: number; r: number }[] = []; events: Ev[] = [];
  humans: Human[] = []; net: Delta | null = null;
  tickets: [number, number]; losses: [number, number] = [0, 0]; strikes: [number, number]; shells: [number, number]; /** 다음 포격까지 남은 시간 */ shellCd: [number, number] = [0, 0];
  time: number; t = 0; zone = 0; over: TacResult | null = null;
  /** 훈련장: 승패와 시간을 따지지 않고 안내할 곳과 부활 위치를 밖에서 정한다. */
  drill = false; mark: { x: number; y: number; r: number } | null = null; spawnAt: Pos | null = null;
  breached = false; trucks: [number, number] = [0, 0]; // 파괴, 통과
  private bleed = 5;

  /** 봇이 숨을 수 있는 자리 */ private hides: Pos[] = [];
  constructor(public s: TacSetup, field?: Field) {
    const K = s.kind;
    this.rng = { rng: s.seed ^ 0x2f6e2b1 };
    this.f = field ?? makeField(s);
    if (s.sides.some((q) => q.bot || q.squads?.some((x) => x.lv))) this.hides = hidePoints(this.f);
    this.g = makeGrid(this.f, 9);
    this.tg = makeGrid(this.f, 32);
    this.tickets = [s.sides[0].tickets, s.sides[1].tickets];
    this.strikes = [s.sides[0].strikes, s.sides[1].strikes];
    this.shells = [s.sides[0].shells ?? 0, s.sides[1].shells ?? 0];
    this.time = s.time ?? TIME[K];
    for (const side of [0, 1] as TSide[]) {
      const def = side !== s.attacker, small = K === 'raid' || (K === 'ambush' && !def);
      // 습격과 매복은 적은 인원으로 벌이는 작전이라 분대 둘만 나간다.
      const own = s.sides[side].squads, squads = Math.min(own?.length ?? 3, K === 'raid' || K === 'ambush' ? 2 : 4);
      for (let q = 0; q < squads; q++) for (let k = 0, men = own?.[q]?.men, per = Math.min(men?.length ?? 6, small ? 5 : 8); k < per; k++) {
        const u = this.blank(side, q, men ? men[k] : k === 1 ? 'mg' : k === 2 || (k === 3 && K !== 'ambush' && (q === 1 || (K === 'siege' && !def))) ? 'at' : k === 4 && q === 1 && !small ? 'mortar' : 'rifle');
        this.units.push(u);
        this.place(u, def && K !== 'control');
      }
      for (let k = 0; k < s.sides[side].tanks; k++) {
        const sp = this.spawnPoint(side);
        this.addTank(side, sp.x, this.f.road[0].y + [0, 90, -90, 180][k], false);
      }
      if (K === 'ambush' && def) for (let k = 0; k < 5; k++) {
        const x = this.f.w * 0.05 + (4 - k) * 120;
        this.addTank(side, side === 0 ? x : this.f.w - x, this.roadY(side === 0 ? x : this.f.w - x), true);
      }
    }
    if (K === 'ambush') this.follow();
  }
  /** 훈련장: 쉬고 있는 병사 하나를 원하는 자리에 세운다. */
  post(side: TSide, squad: number, x: number, y: number, still: boolean): Unit {
    const u = this.units.find((o) => o.side === side && o.squad === squad && !o.alive && o.hu < 0)!;
    Object.assign(u, this.blank(side, squad, 'rifle'), { id: u.id, x, y, still });
    return u;
  }
  addTank(side: TSide, x: number, y: number, truck: boolean) {
    const a = side ? Math.PI : 0;
    this.tanks.push({ id: this.tanks.length, side, truck, out: false, x, y, a, ta: a, hp: truck ? 1000 : 520, cd: 3, mg: 0, target: -1, think: 0, path: [], repath: 0, seen: [0, 0] });
  }
  get cur() { return this.f.zones[Math.min(this.zone, this.f.zones.length - 1)]; }
  /** 남은 병력. 예비대와 지금 싸우는 병사를 합친 수라서 0이면 바로 전투가 끝난다. */
  left(side: TSide) { return this.tickets[side] + this.units.reduce((a, u) => a + (u.side === side && u.alive ? 1 : 0), 0); }
  roadY(x: number) {
    const r = this.f.road, k = Math.max(0, Math.min(r.length - 1.001, (x + 20) / 60)), i = Math.floor(k);
    return r[i].y + (r[i + 1].y - r[i].y) * (k - i);
  }

  // ───────── 사람 ─────────
  /** 봇 병사 하나를 넘겨받는다. 되도록 사람이 없는 분대에 넣는다. */
  join(pid: string, name: string, side: TSide, rank: number, cls: Cls = 'rifle'): number {
    const old = this.humans.findIndex((h) => h.pid === pid && !h.quit);
    if (old >= 0) return old;
    const crowd = (q: number) => this.units.filter((u) => u.side === side && u.squad === q && u.hu >= 0).length;
    const free = this.units.filter((u) => u.side === side && u.hu < 0).sort((a, b) => Number(b.alive) - Number(a.alive) || crowd(a.squad) - crowd(b.squad) || a.id - b.id)[0];
    if (!free) return -1;
    this.humans.push({ pid, name, side, rank, unit: free.id, cls, order: { k: 'auto' }, inp: { ...IDLE, ax: free.x + Math.cos(free.a) * 100, ay: free.y }, kills: 0, deaths: 0, captures: 0, quit: false, hit: 0, since: this.t });
    free.hu = this.humans.length - 1;
    if (free.alive) this.equip(free, cls);
    return free.hu;
  }
  equip(u: Unit, cls: Cls) { u.cls = cls; u.mag = GUNS[cls].mag; u.special = GUNS[cls].count; u.reload = 0; }
  leave(pid: string) {
    const h = this.humans.find((q) => q.pid === pid && !q.quit);
    if (!h || this.over) return;
    h.quit = true;
    for (const u of this.units) if (u.hu >= 0 && this.humans[u.hu] === h) u.hu = -1;
    if (this.humans.every((q) => q.quit)) this.over = this.result((1 - h.side) as TSide, true);
  }
  body(hu: number): Unit | undefined { const h = this.humans[hu]; return h && this.units[h.unit]; }
  private hum(u: Unit): Human | null { return u.hu >= 0 ? this.humans[u.hu] : null; }

  private ev(e: Ev) { this.events.push(e); this.net?.ev.push(e); }
  private addFx(...f: Fx[]) { this.fx.push(...f); this.net?.fx.push(...f.map((x) => ({ ...x }))); }
  drain(): Delta { const d = this.net ?? delta(); this.net = delta(); return d; }

  private blank(side: TSide, squad: number, cls: Cls): Unit {
    const g = GUNS[cls];
    return {
      id: this.units.length, side, squad, lv: this.s.sides[side].squads?.[squad]?.lv ?? this.s.sides[side].bot, cls, hu: -1, x: 0, y: 0, vx: 0, vy: 0, a: side ? Math.PI : 0, hp: 100, alive: true, respawn: 0,
      mag: g.mag, reload: 0, cd: 0, special: g.count, spCd: 4, supp: 0, crouch: false, heat: 0, lastHurt: -9, lastShot: -9, seen: side ? [0, 1e9] : [1e9, 0], step: 0,
      supply: 0, target: -1, tTank: false, react: 0, burst: 0, pause: 0, hold: 0, think: rand(this.rng) * 0.2, path: [], repath: 0, spot: -1, flank: true, dash: -3, flee: 0, heal: 0,
    };
  }
  /** 공격 쪽은 방금 뺏은 거점 뒤, 수비 쪽은 다음 거점 뒤에서 나온다. */
  private spawnPoint(side: TSide): Pos {
    if (this.spawnAt) return this.spawnAt;
    const dir = this.s.attacker === 0 ? 1 : -1, z = this.f.zones, W = this.f.w, H = this.f.h;
    const edge = (d: number) => (d > 0 ? 50 : W - 50);
    if (this.s.kind === 'control') return { x: edge(side === 0 ? 1 : -1), y: H / 2 };
    if (this.s.kind === 'ambush') {
      const c = this.cur;
      if (side === this.s.attacker) return { x: Math.max(200, Math.min(W - 200, this.t ? c.x + (side === 0 ? -1 : 1) * 260 : W / 2)), y: H / 2 };
      return { x: this.t ? Math.max(40, Math.min(W - 40, c.x + (side === 0 ? -1 : 1) * 380)) : edge(side === 0 ? 1 : -1) + (side === 0 ? 220 : -220), y: c.y };
    }
    if (side === this.s.attacker) { const p = z[this.zone - 1]; return { x: p ? p.x - dir * 120 : edge(dir), y: p ? p.y : H / 2 }; }
    const n = z[this.zone + 1];
    return { x: n ? n.x + dir * 90 : edge(-dir), y: n ? n.y : H / 2 };
  }
  private place(u: Unit, atZone = false) {
    const amb = this.s.kind === 'ambush', hide = amb && u.side === this.s.attacker;
    const sp = atZone && !amb ? { x: this.cur.x + (this.s.attacker === 0 ? 120 : -120), y: this.cur.y } : this.spawnPoint(u.side);
    for (let i = 0; i < 30; i++) {
      const sx = hide ? 190 : amb ? 200 : 40;
      u.x = Math.max(20, Math.min(this.f.w - 20, sp.x + range(this.rng, -sx, sx)));
      const y = hide ? sp.y + (u.squad ? 1 : -1) * range(this.rng, 190, 330) : sp.y + (amb ? (u.squad ? 75 : -75) : (u.squad === 3 ? 0 : u.squad - 1) * 150) + range(this.rng, -60, 60) * (amb ? 0.4 : 1);
      u.y = Math.max(20, Math.min(this.f.h - 20, y));
      if (!this.stuck(u.x, u.y, 12)) return;
    }
  }
  private stuck(x: number, y: number, r: number) {
    return this.f.walls.some((q) => q.tall && x > q.x - r && x < q.x + q.w + r && y > q.y - r && y < q.y + q.h + r);
  }

  sees(ax: number, ay: number, bx: number, by: number): boolean {
    for (const q of this.f.walls) if (q.tall && segRect(ax, ay, bx, by, q.x, q.y, q.w, q.h) >= 0) return false;
    for (const b of this.f.blobs) if (b.kind === 'tree' && segCircle(ax, ay, bx, by, b.x, b.y, b.r) >= 0
      && Math.hypot(b.x - ax, b.y - ay) > b.r + 14 && Math.hypot(b.x - bx, b.y - by) > b.r + 14) return false;
    return true;
  }
  /** 지금 자리에서 총알을 흘려보낼 확률 */
  private cover(u: Unit) {
    for (const t of this.f.trenches) if (u.x > t.x && u.x < t.x + t.w && u.y > t.y && u.y < t.y + t.h) return COVER.trench[u.crouch ? 1 : 0];
    for (const c of this.f.craters) if (Math.hypot(u.x - c.x, u.y - c.y) < c.r) return COVER.crater[u.crouch ? 1 : 0];
    return COVER.open[u.crouch ? 1 : 0];
  }

  update(dt: number) {
    if (this.over || dt <= 0) return;
    this.t += dt;
    if (!this.drill) this.time -= dt;
    for (const h of this.humans) h.hit = Math.max(0, h.hit - dt);
    this.shellCd = [Math.max(0, this.shellCd[0] - dt), Math.max(0, this.shellCd[1] - dt)];
    for (const u of this.units) {
      if (!u.alive) { this.reviveLater(u, dt); continue; }
      u.cd -= dt; u.spCd -= dt; u.supp = Math.max(0, u.supp - dt * 0.35); u.heat = Math.max(0, u.heat - dt * 1.6);
      if (u.reload > 0 && (u.reload -= dt) <= 0) u.mag = GUNS[u.cls].mag;
      if (this.t - u.lastHurt > 5) u.hp = Math.min(100, u.hp + dt * 14);
      // 박격포탄은 조금씩 다시 올라온다.
      if (u.cls === 'mortar' && u.special < GUNS.mortar.count && (u.supply += dt) > 9) { u.supply = 0; u.special++; }
      const h = this.hum(u);
      if (h) { this.drive(u, h, dt); h.inp.reload = h.inp.special = h.inp.strike = h.inp.shell = false; } else this.bot(u, dt);
      this.move(u, dt);
    }
    for (const k of this.tanks) if (k.hp > 0 && !k.out) { if (k.truck) this.truck(k, dt); else this.tank(k, dt); }
    if (this.s.kind === 'ambush') this.follow();
    this.fly(dt);
    this.capture(dt);
    this.age(dt);
    if (((this.t * 6) | 0) !== (((this.t - dt) * 6) | 0)) this.spot();
    this.finish();
  }

  /** 효과는 접속한 쪽 화면에서도 따로 흘러간다. */
  age(dt: number) {
    for (const f of this.fx) f.t += dt;
    if (this.fx.length) this.fx = this.fx.filter((f) => f.t < (f.k === 'flash' ? 0.06 : f.k === 'dust' ? 0.5 : f.k === 'boom' ? 0.7 : 6));
  }

  /** 아군 누구든 보고 있는 적만 화면에 나온다. 몇 명 안 남으면 숨지 못한다. */
  private spot() {
    for (const me of [0, 1] as TSide[]) {
      if (!this.humans.some((h) => h.side === me && !h.quit)) continue;
      const eyes = this.units.filter((u) => u.alive && u.side === me), R = this.s.night ? 330 : 640;
      const few = this.left((1 - me) as TSide) <= 4;
      const look = (x: number, y: number, lim: number) => eyes.some((f) => Math.hypot(f.x - x, f.y - y) < lim * (this.f.high?.some((q) => Math.hypot(f.x - q.x, f.y - q.y) < q.r) ? HIGH : 1) && this.sees(f.x, f.y, x, y));
      for (const e of this.units) if (e.alive && e.side !== me && (few || look(e.x, e.y, this.t - e.lastShot < 1 ? 900 : R))) e.seen[me] = this.t + 0.8;
      for (const k of this.tanks) if (k.side === me || k.truck || look(k.x, k.y, 900)) k.seen[me] = this.t + 1.5;
    }
  }

  private reviveLater(u: Unit, dt: number) {
    u.respawn -= dt;
    if (u.respawn > 0) return;
    const h = this.hum(u);
    if (this.tickets[u.side] <= 0) {
      // 예비대가 없으면 살아 있는 전우의 몸으로 옮겨 계속 싸운다.
      const m = h && this.units.filter((o) => o.side === u.side && o.alive && o.hu < 0).sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
      if (h && m) { m.hu = u.hu; h.unit = m.id; u.hu = -1; }
      return;
    }
    this.tickets[u.side]--;
    Object.assign(u, { ...this.blank(u.side, u.squad, h ? h.cls : u.cls), id: u.id, hu: u.hu });
    this.place(u);
  }

  /** 접속한 쪽에서도 내 병사를 미리 움직여 보려고 따로 뺐다. */
  steer(u: Unit, i: Input, dt: number): boolean {
    const L = Math.hypot(i.mx, i.my), k = L > 1 ? 1 / L : 1;
    const sprint = i.sprint && !i.crouch && L > 0.3;
    u.crouch = i.crouch && !sprint;
    const v = SPEED * GUNS[u.cls].speed * (sprint ? 1.65 : u.crouch ? 0.5 : 1.08);
    u.vx += (i.mx * k * v - u.vx) * Math.min(1, dt * 12);
    u.vy += (i.my * k * v - u.vy) * Math.min(1, dt * 12);
    u.a = Math.atan2(i.ay - u.y, i.ax - u.x);
    return sprint;
  }
  private drive(u: Unit, h: Human, dt: number) {
    const i = h.inp, sprint = this.steer(u, i, dt);
    if (i.reload && u.mag < GUNS[u.cls].mag && u.reload <= 0) this.load(u);
    if (i.fire && !sprint) this.shoot(u, u.a, 1);
    if (i.special) this.special(u, i.ax, i.ay);
    if (i.shell && h.rank >= SHELL_RANK) this.callShells(u.side, i.ax, i.ay);
    if (i.strike && h.rank >= 4 && this.strikes[u.side] > 0) this.callStrike(u.side, i.ax, i.ay);
  }
  private load(u: Unit) {
    u.reload = GUNS[u.cls].reload / (0.6 + 0.4 * this.s.sides[u.side].ammo);
    if (u.hu >= 0) this.ev({ k: 'reload', x: u.x, y: u.y, hu: u.hu });
  }
  callStrike(side: TSide, x: number, y: number) {
    this.strikes[side]--;
    this.incoming.push({ x, y, t: 3.2, n: 7, side });
    this.tell(x, y, side, '폭격 요청 승인. 3초 뒤 착탄합니다.', '적 폭격기가 옵니다! 표시된 곳에서 벗어나십시오.');
  }
  /** 사단 포병을 부른다. 폭격보다 약하지만 여러 번 쓸 수 있다. */
  callShells(side: TSide, x: number, y: number) {
    if (this.shells[side] <= 0 || this.shellCd[side] > 0) return;
    this.shells[side]--; this.shellCd[side] = SHELL_WAIT;
    this.incoming.push({ x, y, t: 2.4, n: 4, side, gun: true });
    this.tell(x, y, side, '포격 요청 승인. 곧 착탄합니다.', '적 포격이 떨어집니다! 표시된 곳에서 벗어나십시오.');
  }

  private shoot(u: Unit, a: number, err: number): boolean {
    const g = GUNS[u.cls];
    if (u.cd > 0 || u.reload > 0) return false;
    if (u.mag <= 0) { this.load(u); return false; }
    u.mag--; u.cd = g.gap; u.lastShot = this.t;
    const moving = Math.hypot(u.vx, u.vy) > 30;
    const sp = (g.spread * (moving ? 1.9 : 1) * (u.crouch ? 0.6 : 1) + u.heat * 0.05 + u.supp * 0.06) * err;
    u.heat = Math.min(1, u.heat + (u.cls === 'rifle' ? 0.35 : 0.13));
    const b = a + (rand(this.rng) + rand(this.rng) - 1) * sp;
    this.emit(u.x + Math.cos(a) * 17, u.y + Math.sin(a) * 17, b, 1250, u.side, u.id, g.dmg * (u.hu >= 0 ? 1 : 0.6), g.range * 1.25);
    this.ev({ k: 'shot', x: u.x, y: u.y, cls: u.cls, hu: u.hu });
    if (u.mag === 0) this.load(u);
    return true;
  }
  private emit(x: number, y: number, a: number, v: number, side: TSide, by: number, dmg: number, left: number, rocket = false) {
    this.bullets.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, side, by, dmg, left, gone: 0, skip: new Set(), rocket });
    this.addFx({ k: 'flash', x, y, a, t: 0 });
  }
  private special(u: Unit, tx: number, ty: number) {
    if (u.spCd > 0 || u.special <= 0) return;
    u.special--; u.spCd = 1.1; u.lastShot = this.t;
    const d = Math.hypot(tx - u.x, ty - u.y), a = Math.atan2(ty - u.y, tx - u.x);
    if (GUNS[u.cls].special === 'mortar') {
      const at = lobAt(u, tx, ty), D = Math.hypot(at.x - u.x, at.y - u.y), sp = (16 + D * 0.05) * (Math.hypot(u.vx, u.vy) > 30 ? 2.4 : 1) * (u.crouch ? 0.7 : 1), q = rand(this.rng) * 6.283, k = Math.sqrt(rand(this.rng)) * sp;
      u.spCd = 1.9;
      this.nades.push({ x: u.x, y: u.y, sx: u.x, sy: u.y, tx: at.x + Math.cos(q) * k, ty: at.y + Math.sin(q) * k, t: 0, dur: 1.5 + D / 520, side: u.side, by: u.id, lob: true });
      this.addFx({ k: 'flash', x: u.x + Math.cos(a) * 12, y: u.y + Math.sin(a) * 12, a, t: 0 });
      this.ev({ k: 'cannon', x: u.x, y: u.y });
    } else if (GUNS[u.cls].special === 'rocket') {
      this.emit(u.x + Math.cos(a) * 20, u.y + Math.sin(a) * 20, a + (rand(this.rng) - 0.5) * 0.04, 560, u.side, u.id, 190, Math.max(60, Math.min(620, d + 20)), true);
      this.ev({ k: 'cannon', x: u.x, y: u.y });
    } else {
      const r = Math.min(270, d);
      this.nades.push({ x: u.x, y: u.y, sx: u.x, sy: u.y, tx: u.x + Math.cos(a) * r, ty: u.y + Math.sin(a) * r, t: 0, dur: 1.35, side: u.side, by: u.id });
    }
  }

  // ───────── 탄과 폭발 ─────────
  private fly(dt: number) {
    for (const b of this.bullets) {
      const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
      let best = 2, kind = 0, who: Unit | Tank | null = null;
      for (let i = 0; i < this.f.walls.length; i++) {
        const q = this.f.walls[i];
        if (b.skip.has(-1 - q.id)) continue;
        const t = segRect(b.x, b.y, nx, ny, q.x, q.y, q.w, q.h);
        if (t < 0 || t >= best) continue;
        if (!q.tall) {
          // 낮은 엄폐물: 바로 뒤에서 쏘면 넘어가고, 멀리서 날아오면 절반 넘게 막힌다.
          b.skip.add(-1 - q.id);
          if (b.gone < 48 || b.rocket || rand(this.rng) > stops(q.kind)) continue;
        }
        best = t; kind = 1;
      }
      for (const o of this.f.blobs) {
        const t = segCircle(b.x, b.y, nx, ny, o.x, o.y, o.r);
        if (t < 0 || t >= best || (o.kind === 'rock' && b.gone < 48)) continue;
        best = t; kind = 1;
      }
      for (const k of this.tanks) {
        if (k.hp <= 0 || k.out || k.side === b.side) continue;
        const t = segCircle(b.x, b.y, nx, ny, k.x, k.y, 27);
        if (t >= 0 && t < best) { best = t; kind = 3; who = k; }
      }
      for (const u of this.units) {
        if (!u.alive || u.side === b.side || b.skip.has(u.id)) continue;
        const t = segCircle(b.x, b.y, nx, ny, u.x, u.y, UNIT_R + 2);
        if (t < 0) { if (!b.rocket && Math.abs(u.x - nx) < 46 && Math.abs(u.y - ny) < 46) u.supp = Math.min(1, u.supp + 0.045); continue; }
        if (t >= best) continue;
        if (!b.rocket && b.gone > 70 && rand(this.rng) < this.cover(u)) { b.skip.add(u.id); u.supp = Math.min(1, u.supp + 0.15); continue; }
        best = t; kind = 2; who = u;
      }
      const step = Math.hypot(nx - b.x, ny - b.y);
      b.gone += step; b.left -= step;
      if (kind) {
        const hx = b.x + (nx - b.x) * best, hy = b.y + (ny - b.y) * best;
        b.left = 0; b.x = hx; b.y = hy;
        if (b.rocket) this.explode(hx, hy, 58, 95, b.side, b.by, kind === 3 ? (who as Tank) : null, b.dmg);
        else if (kind === 2) this.hurt(who as Unit, b.dmg, b.side, b.by);
        else {
          if (kind === 3 && (who as Tank).truck) this.dent(who as Tank, b.dmg * 0.25, b.by);
          this.addFx({ k: 'dust', x: hx, y: hy, t: 0, c: kind === 3 ? '#ffe9a8' : '#b9ab8c' });
        }
      } else { b.x = nx; b.y = ny; if (b.left <= 0 && b.rocket) this.explode(nx, ny, 58, 95, b.side, b.by, null, 0); }
    }
    this.bullets = this.bullets.filter((b) => b.left > 0);
    for (const n of this.nades) {
      n.t += dt;
      const k = Math.min(1, n.t / (n.lob ? n.dur : n.dur * 0.62));
      n.x = n.sx + (n.tx - n.sx) * k; n.y = n.sy + (n.ty - n.sy) * k;
      if (n.t >= n.dur) this.explode(n.x, n.y, n.lob ? 68 : 74, n.lob ? 105 : 115, n.side, n.by, null, 0, n.lob ? 0.9 : 0.5);
    }
    this.nades = this.nades.filter((n) => n.t < n.dur);
    for (const s of this.incoming) {
      s.t -= dt;
      if (s.t > 0) continue;
      const w = s.gun ? 62 : 85;
      this.explode(s.x + range(this.rng, -w, w), s.y + range(this.rng, -w, w), s.gun ? 64 : 82, s.gun ? 90 : 120, s.side, -1, null, 0, s.gun ? 0.9 : 0.5);
      s.n--; s.t = s.gun ? 0.4 : 0.22;
    }
    this.incoming = this.incoming.filter((s) => s.n > 0);
  }
  /** hide는 참호와 숙이기가 막아 주는 정도. 멀리서 쏜 포탄은 참호가 잘 막는다. */
  private explode(x: number, y: number, r: number, dmg: number, side: TSide, by: number, direct: Tank | null, dd: number, hide = 0.5) {
    this.addFx({ k: 'boom', x, y, r, t: 0 }, { k: 'smoke', x, y, r: r * 0.7, t: 0 });
    this.scars.push({ x, y, r: r * 0.5 }); this.net?.scars.push({ x, y, r: r * 0.5 });
    if (this.scars.length > 90) this.scars.shift();
    this.blast(x, y, r, dmg);
    this.ev({ k: 'boom', x, y });
    for (const u of this.units) {
      if (!u.alive || (u.side === side && u.id !== by)) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < r * 2.2) u.supp = Math.min(1, u.supp + 0.5);
      if (d < r && this.sees(x, y, u.x, u.y)) this.hurt(u, dmg * (1 - (d / r) * 0.65) * (1 - this.cover(u) * hide), side, by);
    }
    for (const k of this.tanks) {
      if (k.hp <= 0 || k.out || k.side === side) continue;
      if (k === direct) this.dent(k, dd, by); else if (Math.hypot(k.x - x, k.y - y) < r) this.dent(k, k.truck ? 60 : 55, by);
    }
  }
  /** 성벽과 성문은 폭발로만 부서진다. */
  private blast(x: number, y: number, r: number, dmg: number) {
    if (!this.f.gate) return;
    for (const q of this.f.walls) {
      if (!q.hp || Math.hypot(Math.max(q.x, Math.min(q.x + q.w, x)) - x, Math.max(q.y, Math.min(q.y + q.h, y)) - y) > r * 0.8) continue;
      q.hp = Math.max(0, q.hp - dmg * 1.3);
      if (q.hp > 0) continue;
      const first = !this.breached, cx = q.x + q.w / 2, cy = q.y + q.h / 2, name = q.kind === 'gate' ? '성문' : '성벽';
      this.breached = true;
      this.dropWalls([q.id]);
      this.g = makeGrid(this.f, 9); this.tg = makeGrid(this.f, 32);
      this.addFx({ k: 'boom', x: cx, y: cy, r: 95, t: 0 }, { k: 'smoke', x: cx, y: cy, r: 70, t: 0 });
      const A = `${josa(name, '이')} 무너졌습니다! 안으로 돌입하십시오.`, D = `${josa(name, '이')} 뚫렸습니다! 적이 들어옵니다.`;
      if (first) this.ev({ k: 'cap', x: cx, y: cy, msg: this.s.attacker ? [D, A] : [A, D] });
      for (const u of this.units) u.repath = 0;
      for (const k of this.tanks) k.repath = 0;
    }
  }
  dropWalls(ids: number[]) {
    this.f.walls = this.f.walls.filter((q) => !ids.includes(q.id)); this.net?.walls.push(...ids);
  }
  private bury(c: Corpse) { this.corpses.push(c); this.net?.dead.push(c); if (this.corpses.length > 110) this.corpses.shift(); }
  private dent(k: Tank, d: number, by: number) {
    k.hp -= d;
    const h = by >= 0 ? this.hum(this.units[by]) : null;
    if (h) h.hit = 0.18;
    if (k.hp > 0) return;
    this.bury({ x: k.x, y: k.y, a: k.a, side: k.side, tank: k.truck ? 2 : 1 });
    this.addFx({ k: 'boom', x: k.x, y: k.y, r: k.truck ? 85 : 110, t: 0 });
    this.ev({ k: 'boom', x: k.x, y: k.y });
    if (k.truck) this.trucks[0]++;
    const n = this.trucks[0];
    const own = k.truck ? `보급 차량을 잃었습니다. (${n}/3)` : '아군 전차가 파괴됐습니다.', foe = k.truck ? `보급 차량 파괴! (${n}/3)` : '적 전차를 파괴했습니다!';
    this.ev({ k: 'cap', x: k.x, y: k.y, msg: k.side ? [foe, own] : [own, foe] });
    if (h && h.side !== k.side) { if (k.truck) h.captures++; else h.kills += 4; }
  }
  private hurt(u: Unit, dmg: number, side: TSide, by: number) {
    if (!u.alive) return;
    const me = this.hum(u), h = by >= 0 && u.side !== side ? this.hum(this.units[by]) : null;
    u.hp -= (dmg / (this.s.sides[u.side].hp ?? 1)) * (me ? [0.42, 0.62, 0.78, 0.9][by >= 0 && this.units[by].side !== u.side ? this.units[by].lv : this.s.sides[1 - u.side].bot] : 1);
    u.lastHurt = this.t; u.supp = Math.min(1, u.supp + 0.3);
    if (h) { h.hit = 0.18; this.ev({ k: 'hit', x: u.x, y: u.y, hu: this.units[by].hu }); }
    if (me) this.ev({ k: 'hurt', x: u.x, y: u.y, hu: u.hu });
    if (u.hp > 0) return;
    u.alive = false; u.respawn = (me ? (this.tickets[u.side] > 0 ? 4 : 2) : range(this.rng, 6, 10)) * (this.s.sides[u.side].wait ?? 1);
    this.losses[u.side]++;
    this.bury({ x: u.x, y: u.y, a: u.a, side: u.side });
    if (h) { h.kills++; this.ev({ k: 'kill', x: u.x, y: u.y, hu: this.units[by].hu }); }
    if (me) { me.deaths++; this.ev({ k: 'dead', x: u.x, y: u.y, hu: u.hu }); }
  }

  // ───────── 이동 ─────────
  move(u: Unit, dt: number) {
    const sea = this.f.water;
    let slow = (sea && u.x > sea.x && u.x < sea.x + sea.w) || (this.f.shallow?.some((q) => u.x > q.x && u.x < q.x + q.w) && Math.abs(u.y - this.roadY(u.x)) > 40) ? 0.62 : 1;
    for (const q of this.f.walls) if (!q.tall && u.x > q.x - 4 && u.x < q.x + q.w + 4 && u.y > q.y - 4 && u.y < q.y + q.h + 4) { slow *= 0.5; break; }
    u.x += u.vx * dt * slow; u.y += u.vy * dt * slow;
    u.step += Math.hypot(u.vx, u.vy) * dt * slow;
    for (const q of this.f.walls) {
      if (!q.tall) continue;
      const cx = Math.max(q.x, Math.min(q.x + q.w, u.x)), cy = Math.max(q.y, Math.min(q.y + q.h, u.y));
      const dx = u.x - cx, dy = u.y - cy, d = Math.hypot(dx, dy);
      if (d >= UNIT_R) continue;
      if (d > 0.01) { u.x = cx + (dx / d) * UNIT_R; u.y = cy + (dy / d) * UNIT_R; }
      else if (q.w < q.h) u.x = u.x < q.x + q.w / 2 ? q.x - UNIT_R : q.x + q.w + UNIT_R;
      else u.y = u.y < q.y + q.h / 2 ? q.y - UNIT_R : q.y + q.h + UNIT_R;
    }
    const push = (x: number, y: number, r: number, k: number) => {
      const dx = u.x - x, dy = u.y - y, d = Math.hypot(dx, dy) || 0.01;
      if (d < r) { u.x += (dx / d) * (r - d) * k; u.y += (dy / d) * (r - d) * k; }
    };
    for (const b of this.f.blobs) push(b.x, b.y, b.r + UNIT_R - 1, 1);
    for (const k of this.tanks) if (!k.out) push(k.x, k.y, k.truck ? 27 : 34, 1);
    for (const o of this.units) if (o !== u && o.alive) push(o.x, o.y, 17, 0.4);
    u.x = Math.max(10, Math.min(this.f.w - 10, u.x)); u.y = Math.max(10, Math.min(this.f.h - 10, u.y));
  }

  // ───────── 봇 병사 ─────────
  private bot(u: Unit, dt: number) {
    if (u.still) { u.vx = u.vy = 0; return; }
    const lv = u.lv, skill = lv === 3 ? 1 : this.s.sides[u.side].skill, attacking = u.side === this.s.attacker;
    u.think -= dt; u.repath -= dt; u.hold -= dt; u.pause -= dt; u.dash -= dt; u.flee -= dt;
    if (u.think <= 0) { u.think = 0.2 + rand(this.rng) * 0.08; this.think(u, attacking, skill); }

    const tx = u.tTank ? this.tanks[u.target] : this.units[u.target];
    const ok = u.target >= 0 && (u.tTank ? (tx as Tank).hp > 0 : (tx as Unit).alive);
    if (ok) {
      // 최강은 움직이는 적의 앞을 겨눈다.
      const lead = lv === 3 && !u.tTank ? Math.hypot(tx.x - u.x, tx.y - u.y) / 1250 : 0, mx = lead && (tx as Unit).vx * lead, my = lead && (tx as Unit).vy * lead;
      const want = Math.atan2(tx.y + my - u.y, tx.x + mx - u.x);
      u.a += ang(want - u.a) * Math.min(1, dt * 9);
      u.react -= dt;
      const d = Math.hypot(tx.x - u.x, tx.y - u.y);
      const lob = GUNS[u.cls].special === 'rocket' ? 420 : 240;
      if (u.tTank && u.cls !== 'mortar' && u.react <= 0 && u.special > 0 && u.spCd <= 0 && d < lob) { this.special(u, tx.x, tx.y); u.spCd = 4; }
      else if ((!u.tTank || (tx as Tank).truck) && u.react <= 0 && u.pause <= 0 && Math.abs(ang(want - u.a)) < 0.25) {
        const foe = u.tTank ? null : tx as Unit;
        const err = 3.3 - skill * 1.3 + [1, 0, -0.1, -1.2][lv] + (foe ? Math.hypot(foe.vx, foe.vy) / 260 + (foe.crouch ? 0.25 : 0) : -0.8);
        const a = want + (rand(this.rng) + rand(this.rng) - 1) * 0.11 * err;
        if (this.shoot(u, a, err) && --u.burst <= 0) {
          u.burst = u.cls === 'rifle' ? 2 : u.cls === 'mg' ? 9 : 4;
          u.pause = range(this.rng, 0.8, 2) * (1.5 - skill * 0.6) * [1.45, 1, 1, 0.3][lv];
        }
      }
    } else if (Math.hypot(u.vx, u.vy) > 15) u.a += ang(Math.atan2(u.vy, u.vx) - u.a) * Math.min(1, dt * 7);

    let gx = 0, gy = 0, v = 0;
    const run = u.flee > 0 || u.dash > 0, halted = !run && ((ok && u.hold > 0) || u.supp > 0.85);
    const p = u.path[0];
    if (p && !halted) {
      const d = Math.hypot(p.x - u.x, p.y - u.y);
      if (d < 12) u.path.shift(); else { gx = (p.x - u.x) / d; gy = (p.y - u.y) / d; v = SPEED * GUNS[u.cls].speed * (run ? 1.5 : ok ? 0.95 : 1.2); }
      for (const b of this.f.blobs) { const bx = u.x - b.x, by = u.y - b.y, bd = Math.hypot(bx, by); if (bd < b.r + 22 && bx * gx + by * gy < 0) { const s = Math.sign(gx * by - gy * bx) || 1; gx += -gy * s * 0.9; gy += gx * s * 0.9; break; } }
    }
    u.crouch = v === 0 && (ok || !attacking || u.supp > 0.3);
    const L = Math.hypot(gx, gy) || 1;
    u.vx += ((gx / L) * v - u.vx) * Math.min(1, dt * 9);
    u.vy += ((gy / L) * v - u.vy) * Math.min(1, dt * 9);
  }

  private think(u: Unit, attacking: boolean, skill: number) {
    const lv = u.lv;
    // 표적
    const R = this.s.night ? 340 : 560;
    let best = R, tgt = -1, tank = false;
    if (u.cls === 'at' && u.special > 0) for (const k of this.tanks) {
      const d = Math.hypot(k.x - u.x, k.y - u.y);
      if (k.hp > 0 && !k.out && k.side !== u.side && d < 430 && this.sees(u.x, u.y, k.x, k.y)) { tgt = k.id; tank = true; best = 0; }
    }
    if (!tank) for (const e of this.units) {
      if (!e.alive || e.side === u.side) continue;
      const d = Math.hypot(e.x - u.x, e.y - u.y) * (e.id === u.target ? 0.75 : 1) * (e.crouch ? 1.15 : 1) * (lv === 3 ? 0.6 + this.cover(e) * 0.7 + e.hp / 250 : 1);
      if (d < best && this.sees(u.x, u.y, e.x, e.y)) { best = d; tgt = e.id; }
    }
    // 쏠 사람이 없거나 차량이 더 가까우면 보급 차량을 노린다.
    if (!tank && this.s.kind === 'ambush' && attacking) for (const k of this.tanks) {
      if (k.hp <= 0 || k.out || !k.truck) continue;
      const d = Math.hypot(k.x - u.x, k.y - u.y) * (tgt >= 0 ? 1.15 : 1);
      if (d < best && this.sees(u.x, u.y, k.x, k.y)) { best = d; tgt = k.id; tank = true; }
    }
    if (tgt !== u.target || tank !== u.tTank) {
      if (tgt >= 0 && u.target < 0) { u.react = range(this.rng, 0.3, 0.75) * (1.5 - skill * 0.7) * [1.7, 1, 0.75, 0.3][lv]; u.hold = attacking ? range(this.rng, 1, 2.4) : 4; }
      u.target = tgt; u.tTank = tank;
    } else if (tgt >= 0 && u.hold < -range(this.rng, 1.2, 3)) u.hold = attacking ? range(this.rng, 0.9, 2.2) : 4;
    if (u.cls === 'mortar') { if (u.special > 0 && u.spCd <= 0) this.lob(u, attacking, skill); }
    else if (tgt >= 0 && !tank && u.cls !== 'at' && u.special > 0 && u.spCd <= 0 && best > 95 && best < 250 && rand(this.rng) < [0.006, 0.025, 0.045, 0.14][lv] + this.cover(this.units[tgt]) * 0.05) {
      const e = this.units[tgt], miss = lv === 3 ? 8 : 26, lead = lv === 3 ? 0.7 : 0;
      this.special(u, e.x + e.vx * lead + range(this.rng, -miss, miss), e.y + e.vy * lead + range(this.rng, -miss, miss)); u.spCd = lv === 3 ? 4 : 9;
    }

    if (this.f.gate && attacking && tgt < 0 && !this.breached && this.zone > 0 && u.special > 0 && u.spCd <= 0) {
      const g = this.f.gate, d = Math.hypot(g.x - u.x, g.y - u.y);
      if (d < (u.cls === 'at' ? 430 : 235) && d > 70) { this.special(u, g.x + Math.sign(u.x - g.x) * 14, g.y + range(this.rng, -24, 24)); u.spCd = 3.5; }
    }

    if (lv && (this.dodge(u, lv) || (lv === 3 && this.fallBack(u)) || (tgt >= 0 && !tank && this.takeCover(u, this.units[tgt], attacking, lv)))) return;
    // 갈 곳
    if (u.repath > 0) return;
    u.repath = 1.1 + rand(this.rng) * 0.7;
    const boss = this.humans.find((h) => !h.quit && h.rank >= 4 && h.side === u.side && this.units[h.unit].squad === u.squad);
    if (boss && boss.order.k !== 'auto') {
      const c = boss.order.k === 'go' ? boss.order : this.units[boss.unit];
      const k = u.id * 1.9, r = 34 + (u.id % 3) * 16;
      if (Math.hypot(c.x - u.x, c.y - u.y) > r + 24) u.path = route(this.g, u.x, u.y, c.x + Math.cos(k) * r, c.y + Math.sin(k) * r); else u.path = [];
      u.spot = -1; return;
    }
    if (this.s.kind === 'ambush') { this.ambushGoal(u, attacking); return; }
    if (this.f.gate && attacking && !this.breached && this.zone > 0) {
      const g = this.f.gate, dir = this.s.attacker === 0 ? 1 : -1, k = (u.id % 6) - 2.5;
      const x = g.x - dir * (u.cls === 'at' ? 260 : 170 + (u.id % 3) * 30), y = g.y + k * 46;
      u.spot = -1;
      u.path = Math.hypot(x - u.x, y - u.y) > 30 ? route(this.g, u.x, u.y, x, y) : [];
      return;
    }
    const job = this.s.sides[u.side].squads?.[u.squad]?.job ?? 0, flank = job ? job === 2 : u.squad !== 1;
    const def = !attacking, zi = this.s.kind === 'control' ? this.pickZone(u) : def && (job ? job === 3 : u.squad === 2) && this.zone + 1 < this.f.zones.length && this.cur.prog < 0.3 ? this.zone + 1 : Math.min(this.zone, this.f.zones.length - 1);
    const z = this.f.zones[zi];
    const dz = Math.hypot(z.x - u.x, z.y - u.y);
    if (attacking && this.s.kind !== 'control' && u.flank && dz > 420 && flank) {
      const wy = Math.max(60, Math.min(this.f.h - 60, z.y + (u.squad % 2 === 0 && (u.squad === 0 || job > 0) ? -250 : 250)));
      const wx = z.x - (this.s.attacker === 0 ? 1 : -1) * 260;
      if (Math.hypot(wx - u.x, wy - u.y) < 110) u.flank = false;
      else { u.path = route(this.g, u.x, u.y, wx, wy + ((u.id % 5) - 2) * 26); u.spot = -1; return; }
    }
    if (dz < 380) u.flank = false;
    // 박격포는 거점 뒤에 자리를 잡고 쏜다. 사람이 모자라면 함께 들어간다.
    if (u.cls === 'mortar' && attacking && dz < 400 && dz > 170 && u.special > 0 && this.left(u.side) > 9) { u.path = []; u.spot = -1; return; }
    const mate = (i: number) => this.units.some((o) => o !== u && o.alive && o.side === u.side && o.spot === zi * 1000 + i);
    const at = u.spot >= 0 && Math.floor(u.spot / 1000) === zi ? z.spots[u.spot % 1000] : null;
    const control = this.s.kind === 'control', contested = z.prog > 0 && (control || zi === this.zone);
    const rush = control ? z.owner !== u.side && dz < 320 : attacking ? dz < 300 : contested;
    if (at && Math.hypot(at.x - u.x, at.y - u.y) < 16 && !(rush && rand(this.rng) < 0.5)) { u.path = []; return; }
    if (!at || rush && rand(this.rng) < 0.4) {
      let bs = -1, bd = 1e9;
      const foe = this.threat(u);
      z.spots.forEach((p, i) => {
        const inz = Math.hypot(p.x - z.x, p.y - z.y) < z.r;
        const s = Math.hypot(p.x - u.x, p.y - u.y) + rand(this.rng) * 160 + (rush && !inz ? 260 : 0) - (lv ? guard(this.f, p.x, p.y, foe.x, foe.y) * CARE[lv] : 0);
        if (s < bd && !mate(i)) { bd = s; bs = i; }
      });
      u.spot = bs < 0 ? -1 : zi * 1000 + bs;
    }
    const s = u.spot >= 0 ? z.spots[u.spot % 1000] : z;
    u.path = route(this.g, u.x, u.y, s.x, s.y);
  }

  /** 가장 가까운 적. 없으면 적이 올 쪽 */
  private threat(u: Unit): Pos {
    let best: Pos = { x: u.side === 0 ? this.f.w : 0, y: u.y }, bd = 1e9;
    for (const e of this.units) if (e.alive && e.side !== u.side) { const d = Math.hypot(e.x - u.x, e.y - u.y); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  /** 맨몸으로 적과 마주쳤으면 가까운 엄폐물로 뛰어가 쏜다. 이미 잘 숨었으면 그대로 싸운다. */
  private takeCover(u: Unit, e: Unit, attacking: boolean, lv: BotLevel): boolean {
    if (u.dash > 0) { if (u.path.length) return true; u.dash = 0; u.hold = attacking ? range(this.rng, 1.6, 3) : 4; u.repath = Math.max(u.repath, u.hold); return false; }
    if (u.dash > -3 || this.s.kind === 'ambush' && !attacking) return false;
    const now = guard(this.f, u.x, u.y, e.x, e.y), z = this.cur, goal = attacking && this.s.kind !== 'control';
    if (now > 0.45) return false;
    if (goal && rand(this.rng) > DUCK[lv]) { u.dash = 0; return false; }
    let best: Pos | null = null, bs = now + 0.12;
    for (const p of this.hides) {
      const d = Math.hypot(p.x - u.x, p.y - u.y);
      if (d > REACH[lv]) continue;
      // 공격할 때는 뒤로 물러나는 자리를 덜 고른다.
      const back = goal ? Math.max(0, Math.hypot(p.x - z.x, p.y - z.y) - Math.hypot(u.x - z.x, u.y - z.y)) : 0;
      const s = guard(this.f, p.x, p.y, e.x, e.y) - d / 450 - back / 250;
      if (s > bs && this.sees(p.x, p.y, e.x, e.y) && !this.units.some((o) => o !== u && o.alive && Math.hypot(o.x - p.x, o.y - p.y) < 20)) { bs = s; best = p; }
    }
    u.dash = 0;
    if (!best) return false;
    u.path = route(this.g, u.x, u.y, best.x, best.y); u.spot = -1;
    u.dash = Math.hypot(best.x - u.x, best.y - u.y) / 90 + 0.5; u.repath = u.dash + 1;
    return true;
  }
  /** 최강은 크게 다치면 적이 못 보는 곳으로 물러나 회복한 뒤 돌아온다. */
  private fallBack(u: Unit): boolean {
    if (u.heal > 0) {
      if (u.hp < 85 && this.t < u.heal) { if (!u.path.length) u.hold = 1; return true; }
      u.heal = 0; u.repath = 0; return false;
    }
    if (u.hp > 45 || this.left(u.side) < 4) return false;
    const foes = this.units.filter((e) => e.alive && e.side !== u.side && Math.hypot(e.x - u.x, e.y - u.y) < 620);
    if (!foes.length) return false;
    let best: Pos | null = null, bs = 260;
    for (const p of this.hides) {
      const d = Math.hypot(p.x - u.x, p.y - u.y);
      if (d < bs && foes.every((e) => Math.hypot(e.x - p.x, e.y - p.y) > 130 && !this.sees(p.x, p.y, e.x, e.y))) { bs = d; best = p; }
    }
    if (!best) return false;
    u.path = route(this.g, u.x, u.y, best.x, best.y); u.spot = -1; u.dash = 0; u.flee = bs / 90 + 0.5; u.heal = this.t + 9;
    return true;
  }
  /** 떨어질 포탄과 수류탄을 알아채면 그 자리를 벗어난다. 포격은 참호 안에서 버티는 편이 낫다. */
  private dodge(u: Unit, lv: BotLevel): boolean {
    const aware = (x: number, y: number) => ((u.id * 37 + Math.round(x) * 13 + Math.round(y) * 7) % 100) / 100 < WARY[lv];
    const flee = (x: number, y: number, r: number): boolean => {
      const d = Math.hypot(u.x - x, u.y - y);
      if (d > r + 30 || !aware(x, y)) return false;
      if (d > r) { // 밖에 있으면 들어가지 않고 기다린다.
        const p = u.path[0];
        if (!p || (p.x - u.x) * (x - u.x) + (p.y - u.y) * (y - u.y) <= 0) return false;
        u.path = []; u.repath = 0.4; u.dash = Math.min(u.dash, 0); return true;
      }
      if (u.flee > 0 && u.path.length) return true;
      const a = d > 1 ? Math.atan2(u.y - y, u.x - x) : u.side ? 0 : Math.PI;
      for (const k of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
        const gx = x + Math.cos(a + k) * (r + 14), gy = y + Math.sin(a + k) * (r + 14);
        if (gx < 15 || gy < 15 || gx > this.f.w - 15 || gy > this.f.h - 15 || !gridClear(this.g, u.x, u.y, gx, gy)) continue;
        u.path = [{ x: gx, y: gy }]; u.flee = 1; u.repath = 1; u.spot = -1; u.dash = 0;
        return true;
      }
      return false;
    };
    for (const s of this.incoming) {
      if (s.side === u.side || (s.n === (s.gun ? 4 : 7) && s.t > (s.gun ? 2.4 : 3.2) - NOTICE[lv])) continue;
      if (s.gun && this.cover(u) >= 0.5 && Math.hypot(s.x - u.x, s.y - u.y) < 110) { u.path = []; u.repath = 0.4; u.hold = Math.max(u.hold, 0.4); return true; }
      if (flee(s.x, s.y, s.gun ? 105 : 145)) return true;
    }
    for (const n of this.nades) if (n.side !== u.side && n.t > NOTICE[lv] && flee(n.tx, n.ty, n.lob ? 66 : 74)) return true;
    return false;
  }

  /** 박격포 봇: 아군 누구든 겨누고 있는 적이면 벽 너머라도 쏜다. 적이 몰린 곳을 먼저 친다. */
  private lob(u: Unit, attacking: boolean, skill: number) {
    const lv = u.lv, g = this.f.gate;
    if (g && attacking && !this.breached && this.zone > 0) {
      const d = Math.hypot(g.x - u.x, g.y - u.y);
      if (d > LOB[0] + 20 && d < LOB[1]) { this.special(u, g.x, g.y); u.spCd = 4.5; return; }
    }
    const aimed = new Set(this.units.filter((m) => m.alive && m.side === u.side && m.target >= 0 && !m.tTank).map((m) => m.target));
    let best = 0, at: Unit | null = null;
    for (const i of aimed) {
      const e = this.units[i], d = Math.hypot(e.x - u.x, e.y - u.y);
      if (!e.alive || d < LOB[0] + 15 || d > LOB[1]) continue;
      const s = this.units.reduce((n, o) => n + (o.alive && o.side === e.side && Math.hypot(o.x - e.x, o.y - e.y) < 75 ? 1 : 0), 0) + (Math.hypot(e.vx, e.vy) < 20 ? 0.8 : 0);
      if (s > best) { best = s; at = e; }
    }
    if (!at) { u.spCd = 0.8; return; }
    const err = [75, 48, 30, 8][lv] * (1.4 - skill * 0.5);
    this.special(u, at.x + at.vx * 0.9 + range(this.rng, -err, err), at.y + at.vy * 0.9 + range(this.rng, -err, err));
    u.spCd = [9, 6.5, 5.2, 2.2][lv];
  }

  /** 쟁탈전: 분대마다 맡은 거점이 있고, 이미 우리 것이면 다른 곳을 돕는다. */
  private pickZone(u: Unit): number {
    let best = 0, bs = 1e9;
    this.f.zones.forEach((z, i) => {
      const s = Math.hypot(z.x - u.x, z.y - u.y) * 0.6 + Math.abs(i - u.squad) * 260 + (z.owner === u.side ? (z.prog > 0 ? 0 : 420) : 0) + (Math.floor(u.spot / 1000) === i ? -120 : 0);
      if (s < bs) { bs = s; best = i; }
    });
    return best;
  }
  /** 매복: 습격대는 차량 앞길의 엄폐물로, 호위대는 차량 곁으로. */
  private ambushGoal(u: Unit, attacking: boolean) {
    const ts = this.tanks.filter((k) => k.truck && !k.out && k.hp > 0);
    if (!ts.length) { u.path = []; return; }
    const k = ts[u.id % ts.length];
    if (!attacking) {
      const a = u.id * 2.4, x = k.x + Math.cos(a) * 62 + (k.side ? -40 : 40), y = k.y + Math.sin(a) * 70;
      u.path = Math.hypot(x - u.x, y - u.y) > 36 ? route(this.g, u.x, u.y, x, y) : [];
      return;
    }
    const c = ts.slice().sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0], px = c.x + (c.side ? -90 : 90);
    const now = Math.hypot(u.x - px, u.y - c.y);
    if (this.t < 14 || (now < 270 && now > 70 && rand(this.rng) < 0.75)) { u.path = []; return; }
    let bd = 1e9, best: Pos | null = null;
    for (const p of this.f.cover) {
      const d = Math.hypot(p.x - px, p.y - c.y);
      if (d < 85 || d > 235) continue;
      const q = Math.hypot(p.x - u.x, p.y - u.y) + rand(this.rng) * 130;
      if (q < bd) { bd = q; best = p; }
    }
    const g = best ?? { x: px, y: c.y + (u.y > c.y ? 130 : -130) };
    u.path = route(this.g, u.x, u.y, g.x, g.y);
  }

  /** 보급 차량은 길만 따라간다. 적이 코앞이면 느려진다. */
  private truck(k: Tank, dt: number) {
    const d = k.side ? -1 : 1, near = this.units.some((u) => u.alive && u.side !== k.side && Math.hypot(u.x - k.x, u.y - k.y) < 150);
    k.x += d * (near ? 15 : 27) * dt;
    const y = this.roadY(k.x);
    k.a = Math.atan2(this.roadY(k.x + d * 20) - y, d * 20);
    k.y = y; k.ta = k.a;
    if (d > 0 ? k.x < this.f.w - 30 : k.x > 30) return;
    k.out = true; this.trucks[1]++;
    const n = this.trucks[1], own = `보급 차량이 빠져나갔습니다. (${n}/3)`, foe = `보급 차량을 놓쳤습니다. (${n}/3)`;
    this.ev({ k: 'cap', x: k.x, y: k.y, msg: k.side ? [foe, own] : [own, foe] });
  }
  /** 화살표와 재등장 위치가 따라가도록 거점을 선두 차량에 붙인다. */
  private follow() {
    const ts = this.tanks.filter((k) => k.truck && !k.out && k.hp > 0), z = this.f.zones[0];
    if (ts.length) { const k = ts[Math.floor(ts.length / 2)]; z.x = k.x; z.y = k.y; }
  }

  // ───────── 전차 ─────────
  private tank(k: Tank, dt: number) {
    if (k.still) return;
    k.cd -= dt; k.mg -= dt; k.think -= dt; k.repath -= dt;
    const control = this.s.kind === 'control', z = control ? this.f.zones[(k.id + (this.t / 50 | 0)) % 3] : this.cur, attacking = k.side === this.s.attacker, skill = this.s.sides[k.side].skill;
    if (k.think <= 0) {
      k.think = 0.3;
      let best = this.s.night ? 340 : 600; k.target = -1;
      for (const o of this.tanks) if (o.hp > 0 && !o.out && o.side !== k.side && Math.hypot(o.x - k.x, o.y - k.y) < 600 && this.sees(k.x, k.y, o.x, o.y)) { k.target = 1000 + o.id; best = 0; }
      for (const e of this.units) if (e.alive && e.side !== k.side) { const d = Math.hypot(e.x - k.x, e.y - k.y); if (d < best && this.sees(k.x, k.y, e.x, e.y)) { best = d; k.target = e.id; } }
    }
    if (k.repath <= 0) {
      k.repath = 2.5;
      const dir = this.s.attacker === 0 ? 1 : -1, off = ((k.id % 2) * 2 - 1) * 110;
      const g = this.f.gate;
      if (g && attacking && !this.breached && this.zone > 0) k.path = route(this.tg, k.x, k.y, g.x - dir * (300 + (k.id % 2) * 60), g.y + off * 0.4);
      else k.path = route(this.tg, k.x, k.y, z.x + (control ? 0 : attacking ? -dir * 60 : dir * 150), Math.max(50, Math.min(this.f.h - 50, z.y + off)));
    }
    const e = k.target >= 1000 ? this.tanks[k.target - 1000] : k.target >= 0 ? this.units[k.target] : null;
    let want = k.a;
    const gt = this.f.gate;
    if (!e && gt && attacking && !this.breached && this.zone > 0 && Math.hypot(gt.x - k.x, gt.y - k.y) < 620) {
      want = Math.atan2(gt.y - k.y, gt.x - k.x);
      if (k.cd <= 0 && Math.abs(ang(want - k.ta)) < 0.06) {
        k.cd = 6;
        this.emit(k.x + Math.cos(want) * 44, k.y + Math.sin(want) * 44, want, 1000, k.side, -2, 170, 700, true);
        this.ev({ k: 'cannon', x: k.x, y: k.y });
      }
    }
    if (e) {
      want = Math.atan2(e.y - k.y, e.x - k.x);
      const aimed = Math.abs(ang(want - k.ta)) < 0.08, d = Math.hypot(e.x - k.x, e.y - k.y);
      if (aimed && k.cd <= 0) {
        k.cd = 7.5 - skill * 1.5;
        const a = want + (rand(this.rng) - 0.5) * 0.09 * (1.5 - skill);
        this.emit(k.x + Math.cos(a) * 44, k.y + Math.sin(a) * 44, a, 1000, k.side, -2, 170, d + 12, true);
        this.ev({ k: 'cannon', x: k.x, y: k.y });
      } else if (aimed && k.mg <= 0 && k.target < 1000) {
        k.mg = rand(this.rng) < 0.14 ? 2.4 : 0.12;
        this.emit(k.x + Math.cos(want) * 30, k.y + Math.sin(want) * 30, want + (rand(this.rng) - 0.5) * 0.22, 1250, k.side, -2, 16, 600);
        this.ev({ k: 'shot', x: k.x, y: k.y, cls: 'mg' });
      }
    }
    k.ta += Math.max(-1.3 * dt, Math.min(1.3 * dt, ang(want - k.ta)));
    const p = k.path[0];
    if (!p || (e && Math.hypot(e.x - k.x, e.y - k.y) < 300)) return;
    const d = Math.hypot(p.x - k.x, p.y - k.y);
    if (d < 22) { k.path.shift(); return; }
    const da = ang(Math.atan2(p.y - k.y, p.x - k.x) - k.a);
    k.a += Math.max(-0.9 * dt, Math.min(0.9 * dt, da));
    if (Math.abs(da) > 0.6) return;
    k.x += Math.cos(k.a) * 40 * dt; k.y += Math.sin(k.a) * 40 * dt;
    // 전차는 나무와 낮은 엄폐물을 밀고 지나간다.
    const bs = this.f.blobs.filter((b) => b.kind === 'tree' && Math.hypot(b.x - k.x, b.y - k.y) <= 30).map((b) => b.id);
    if (bs.length) { this.f.blobs = this.f.blobs.filter((b) => !bs.includes(b.id)); this.net?.blobs.push(...bs); }
    const ws = this.f.walls.filter((q) => !q.tall && q.kind !== 'boat' && k.x >= q.x - 14 && k.x <= q.x + q.w + 14 && k.y >= q.y - 14 && k.y <= q.y + q.h + 14).map((q) => q.id);
    if (ws.length) this.dropWalls(ws);
  }

  // ───────── 승패 ─────────
  private tell(x: number, y: number, side: TSide, good: string, bad: string) { this.ev({ k: 'cap', x, y, msg: side ? [bad, good] : [good, bad] }); }
  private reward(z: { x: number; y: number; r: number }, side: TSide) {
    for (const h of this.humans) { const u = this.units[h.unit]; if (!h.quit && h.side === side && u.alive && Math.hypot(u.x - z.x, u.y - z.y) < z.r + 60) h.captures++; }
  }
  private capture(dt: number) {
    const K = this.s.kind, A = this.s.attacker;
    if (K === 'control') this.contest(dt);
    else if (K !== 'ambush' && this.zone < this.f.zones.length) {
      const z = this.cur;
      let a = 0, d = 0;
      for (const u of this.units) if (u.alive && Math.hypot(u.x - z.x, u.y - z.y) < z.r) { if (u.side === A) a++; else d++; }
      if (a > d) z.prog = Math.min(1, z.prog + Math.min(3, a - d) * 0.055 * dt * (d ? 0.6 : 1.25));
      else if (d > a || !a) z.prog = Math.max(0, z.prog - 0.05 * dt);
      if (z.prog >= 1) {
        z.owner = A; this.zone++;
        this.reward(z, A);
        for (const u of this.units) { u.repath = 0; u.spot = -1; u.flank = true; }
        for (const k of this.tanks) k.repath = 0;
        if (this.zone < this.f.zones.length) {
          this.time = Math.min(Math.max(280, this.s.time ?? 0), this.time + (K === 'siege' ? 110 : 85));
          const wall = K === 'siege' && !this.breached;
          this.tell(z.x, z.y, A, wall ? `${z.name} 점령! 수류탄과 로켓으로 성문을 부수십시오.` : `${z.name} 점령! 다음은 ${this.cur.name}입니다.`, `${josa(z.name, '을')} 잃었습니다. ${this.cur.name}에서 막으십시오.`);
        }
      }
    }
    // 부를 수 있는 사람이 없는 편은 봇이 포격과 폭격을 부른다.
    for (const side of [0, 1] as TSide[]) {
      if (this.shells[side] > 0 && this.shellCd[side] <= 0 && this.t > 25 && !this.humans.some((h) => !h.quit && h.side === side && h.rank >= SHELL_RANK) && rand(this.rng) < dt * [0.03, 0.06, 0.09, 0.3][this.s.sides[side].bot]) {
        const z = K === 'control' ? this.f.zones[Math.floor(rand(this.rng) * 3)] : this.cur;
        const foes = this.units.filter((u) => u.alive && u.side !== side && Math.hypot(u.x - z.x, u.y - z.y) < 330);
        if (foes.length > 2) { const e = this.crowd(foes, side); this.callShells(side, e.x, e.y); }
      }
      if (this.strikes[side] <= 0 || this.t < 45 || this.humans.some((h) => !h.quit && h.side === side && h.rank >= 4) || rand(this.rng) > dt * (this.s.sides[side].bot === 3 ? 0.3 : 0.06)) continue;
      const z = K === 'control' ? this.f.zones[Math.floor(rand(this.rng) * 3)] : this.cur;
      const foes = this.units.filter((u) => u.alive && u.side !== side && Math.hypot(u.x - z.x, u.y - z.y) < 330);
      if (foes.length > 3) { const e = this.crowd(foes, side); this.callStrike(side, e.x, e.y); }
    }
  }
  /** 포격할 적. 최강은 가장 많이 몰린 곳을 고른다. */
  private crowd(foes: Unit[], side: TSide): Unit {
    if (this.s.sides[side].bot < 3) return foes[Math.floor(rand(this.rng) * foes.length)];
    const near = (e: Unit) => foes.reduce((a, o) => a + (Math.hypot(o.x - e.x, o.y - e.y) < 95 ? 1 - this.cover(o) * 0.6 : 0), 0);
    return foes.reduce((a, e) => (near(e) > near(a) ? e : a));
  }
  /** 쟁탈전: 어느 편이든 거점을 뺏을 수 있고, 거점이 적은 편은 예비대가 줄어든다. */
  private contest(dt: number) {
    for (const z of this.f.zones) {
      const n: [number, number] = [0, 0];
      for (const u of this.units) if (u.alive && Math.hypot(u.x - z.x, u.y - z.y) < z.r) n[u.side]++;
      const lead = n[0] > n[1] ? 0 : n[1] > n[0] ? 1 : -1;
      if (lead < 0) { if (!n[0]) z.prog = Math.max(0, z.prog - 0.03 * dt); continue; }
      const side = lead as TSide, v = Math.min(3, Math.abs(n[0] - n[1])) * 0.07 * dt;
      if (z.owner === side) { z.prog = Math.max(0, z.prog - v); continue; }
      if (z.by !== side) { z.prog -= v * 1.5; if (z.prog <= 0) { z.prog = 0; z.by = side; } continue; }
      z.prog += v;
      if (z.prog < 1) continue;
      z.owner = side; z.prog = 0;
      this.reward(z, side);
      this.tell(z.x, z.y, side, `${z.name} 점령!`, `적이 ${josa(z.name, '을')} 차지했습니다.`);
    }
    if ((this.bleed -= dt) > 0) return;
    this.bleed = 5;
    const own = [0, 1].map((s) => this.f.zones.filter((z) => z.owner === s).length), d = own[0] - own[1];
    if (d) { const l = d > 0 ? 1 : 0; this.tickets[l] = Math.max(0, this.tickets[l] - Math.abs(d)); }
  }
  win(side: TSide) { return this.result(side); }
  private result(winner: TSide, quit = false): TacResult {
    return { winner, quit, losses: this.losses, humans: this.humans.map(({ pid, side, kills, deaths, captures, quit: q }) => ({ pid, side, kills, deaths, captures, quit: q, won: side === winner && !q })) };
  }
  private finish() {
    if (this.drill) return;
    const A = this.s.attacker, D = (1 - A) as TSide, K = this.s.kind;
    const gone = (s: TSide) => this.left(s) <= 0;
    let w: TSide | -1 = -1;
    if (K === 'ambush') {
      if (this.trucks[0] >= 3) w = A;
      else if (this.trucks[1] >= 3 || gone(A) || this.time < -60) w = D;
    } else if (K === 'control') {
      if (gone(0) || gone(1)) w = gone(0) ? 1 : 0;
      else if (this.time <= 0) { const v = [0, 1].map((s) => this.f.zones.filter((z) => z.owner === s).length * 1000 + this.left(s as TSide)); w = v[0] === v[1] ? D : v[0] > v[1] ? 0 : 1; }
    } else if (this.zone >= this.f.zones.length || gone(D)) w = A;
    // 시간이 다 돼도 거점을 다투는 중이면 끝나지 않는다.
    else if (gone(A) || (this.time <= 0 && this.f.zones[this.zone].prog <= 0) || this.time < -45) w = D;
    if (w !== -1) this.over = this.result(w);
  }
}
