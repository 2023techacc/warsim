import { rand, range, type RngBox } from '../sim/rng';
import type { Side } from '../sim/types';
import { makeField, makeGrid, route, type Grid } from './field';
import { GUNS, type Bullet, type Cls, type Ev, type Field, type Fx, type Incoming, type Input, type Nade, type SquadOrder, type TacResult, type TacSetup, type Tank, type Unit } from './types';

const SPEED = 92, UNIT_R = 9;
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

/** 분대 전투 한 판. 화면 없이도 돌아간다. */
export class Battle {
  f: Field; g: Grid; tg: Grid; rng: RngBox;
  units: Unit[] = []; tanks: Tank[] = []; bullets: Bullet[] = []; nades: Nade[] = []; fx: Fx[] = []; incoming: Incoming[] = [];
  corpses: { x: number; y: number; a: number; side: Side; tank?: boolean }[] = [];
  scars: { x: number; y: number; r: number }[] = [];
  events: Ev[] = [];
  tickets: [number, number]; losses: [number, number] = [0, 0]; strikes: [number, number];
  time: number; t = 0; zone = 0; over: TacResult | null = null;
  me = 0; cls: Cls = 'rifle'; order: SquadOrder = { k: 'auto' };
  kills = 0; deaths = 0; captures = 0; hitMark = 0; waves: [number, number] = [0, 0];

  constructor(public s: TacSetup, public autoplay = false) {
    this.rng = { rng: s.seed ^ 0x2f6e2b1 };
    this.f = makeField(s);
    this.g = makeGrid(this.f, 9);
    this.tg = makeGrid(this.f, 32);
    this.tickets = [s.sides[0].tickets, s.sides[1].tickets];
    this.strikes = [s.sides[0].strikes, s.sides[1].strikes];
    this.time = s.raid ? 150 : 200;
    const per = s.raid ? 5 : 6, squads = s.raid ? 2 : 3;
    for (const side of [s.playerSide, (1 - s.playerSide) as Side]) {
      const def = side !== s.attacker;
      for (let q = 0; q < squads; q++) for (let k = 0; k < per; k++) {
        const u = this.blank(side, q, k === 1 ? 'mg' : k === 2 || (k === 3 && q === 1) ? 'at' : 'rifle');
        this.units.push(u);
        this.place(u, def);
      }
      for (let k = 0; k < s.sides[side].tanks; k++) {
        const sp = this.spawnPoint(side);
        this.tanks.push({ id: this.tanks.length, side, x: sp.x, y: this.f.road[0].y + (k ? 90 : 0), a: side ? Math.PI : 0, ta: side ? Math.PI : 0, hp: 520, cd: 3, mg: 0, target: -1, think: 0, path: [], repath: 0, seen: 0 });
      }
    }
  }
  get player() { return this.units[this.me]; }
  get cur() { return this.f.zones[Math.min(this.zone, this.f.zones.length - 1)]; }

  private blank(side: Side, squad: number, cls: Cls): Unit {
    const g = GUNS[cls];
    return {
      id: this.units.length, side, squad, cls, x: 0, y: 0, vx: 0, vy: 0, a: side ? Math.PI : 0, hp: 100, alive: true, respawn: 0,
      mag: g.mag, reload: 0, cd: 0, special: g.count, spCd: 4, supp: 0, crouch: false, heat: 0, lastHurt: -9, lastShot: -9, seen: side === this.s.playerSide ? 1e9 : 0, step: 0, prot: 0,
      target: -1, tTank: false, react: 0, burst: 0, pause: 0, hold: 0, think: rand(this.rng) * 0.2, goal: null, path: [], repath: 0, spot: -1, flank: true,
    };
  }
  /** 공격 쪽은 방금 뺏은 거점 뒤, 수비 쪽은 다음 거점 뒤에서 나온다. */
  private spawnPoint(side: Side) {
    const dir = this.s.attacker === 0 ? 1 : -1, z = this.f.zones, W = this.f.w;
    const edge = (d: number) => (d > 0 ? 50 : W - 50);
    if (side === this.s.attacker) { const p = z[this.zone - 1]; return { x: p ? p.x - dir * 120 : edge(dir), y: p ? p.y : this.f.h / 2 }; }
    const n = z[this.zone + 1];
    return { x: n ? n.x + dir * 90 : edge(-dir), y: n ? n.y : this.f.h / 2 };
  }
  private place(u: Unit, atZone = false) {
    const sp = atZone ? { x: this.cur.x + (this.s.attacker === 0 ? 120 : -120), y: this.cur.y } : this.spawnPoint(u.side);
    for (let i = 0; i < 30; i++) {
      u.x = Math.max(20, Math.min(this.f.w - 20, sp.x + range(this.rng, -40, 40)));
      u.y = Math.max(20, Math.min(this.f.h - 20, sp.y + (u.squad - 1) * 150 + range(this.rng, -60, 60)));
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
    for (const t of this.f.trenches) if (u.x > t.x && u.x < t.x + t.w && u.y > t.y && u.y < t.y + t.h) return u.crouch ? 0.7 : 0.5;
    for (const c of this.f.craters) if (Math.hypot(u.x - c.x, u.y - c.y) < c.r) return u.crouch ? 0.5 : 0.25;
    return u.crouch ? 0.22 : 0;
  }

  update(dt: number, inp: Input) {
    if (this.over) return;
    this.t += dt;
    this.time -= dt;
    this.hitMark = Math.max(0, this.hitMark - dt);
    for (const u of this.units) {
      if (!u.alive) { this.reviveLater(u, dt); continue; }
      u.cd -= dt; u.spCd -= dt; u.supp = Math.max(0, u.supp - dt * 0.35); u.heat = Math.max(0, u.heat - dt * 1.6);
      if (u.reload > 0 && (u.reload -= dt) <= 0) u.mag = GUNS[u.cls].mag;
      if (this.t - u.lastHurt > 5) u.hp = Math.min(100, u.hp + dt * 14);
      if (u.id === this.me && !this.autoplay) this.drive(u, inp, dt); else this.bot(u, dt);
      this.move(u, dt);
    }
    for (const k of this.tanks) if (k.hp > 0) this.tank(k, dt);
    this.fly(dt);
    this.capture(dt);
    for (const f of this.fx) f.t += dt;
    if (this.fx.length) this.fx = this.fx.filter((f) => f.t < (f.k === 'flash' ? 0.06 : f.k === 'dust' ? 0.5 : f.k === 'boom' ? 0.7 : 6));
    if (((this.t * 6) | 0) !== (((this.t - dt) * 6) | 0)) this.spot();
    this.finish();
  }

  /** 아군 누구든 보고 있는 적만 화면에 나온다. */
  private spot() {
    const me = this.s.playerSide, eyes = this.units.filter((u) => u.alive && u.side === me), R = this.s.night ? 330 : 640;
    const look = (x: number, y: number, lim: number) => eyes.some((f) => Math.hypot(f.x - x, f.y - y) < lim && this.sees(f.x, f.y, x, y));
    for (const e of this.units) if (e.alive && e.side !== me && look(e.x, e.y, this.t - e.lastShot < 1 ? 900 : R)) e.seen = this.t + 0.8;
    for (const k of this.tanks) if (k.side === me || look(k.x, k.y, 900)) k.seen = this.t + 1.5;
  }

  private reviveLater(u: Unit, dt: number) {
    u.respawn -= dt;
    if (u.respawn > 0 || this.tickets[u.side] <= 0) return;
    this.tickets[u.side]--;
    const cls = u.id === this.me && !this.autoplay ? this.cls : u.cls;
    Object.assign(u, { ...this.blank(u.side, u.squad, cls), id: u.id });
    this.place(u);
  }

  // ───────── 사람 ─────────
  private drive(u: Unit, i: Input, dt: number) {
    const L = Math.hypot(i.mx, i.my), k = L > 1 ? 1 / L : 1;
    const sprint = i.sprint && !i.crouch && L > 0.3;
    u.crouch = i.crouch && !sprint;
    const v = SPEED * GUNS[u.cls].speed * (sprint ? 1.65 : u.crouch ? 0.5 : 1.08);
    u.vx += (i.mx * k * v - u.vx) * Math.min(1, dt * 12);
    u.vy += (i.my * k * v - u.vy) * Math.min(1, dt * 12);
    u.a = Math.atan2(i.ay - u.y, i.ax - u.x);
    if (i.reload && u.mag < GUNS[u.cls].mag && u.reload <= 0) this.load(u);
    if (i.fire && !sprint) this.shoot(u, u.a, 1);
    if (i.special) this.special(u, i.ax, i.ay);
    if (i.strike && this.s.rank >= 4 && this.strikes[u.side] > 0) this.callStrike(u.side, i.ax, i.ay);
  }
  private load(u: Unit) {
    u.reload = GUNS[u.cls].reload / (0.6 + 0.4 * this.s.sides[u.side].ammo);
    if (u.id === this.me) this.events.push({ k: 'reload', x: u.x, y: u.y });
  }
  callStrike(side: Side, x: number, y: number) {
    this.strikes[side]--;
    this.incoming.push({ x, y, t: 3.2, n: 7, side });
    this.events.push({ k: 'cap', x, y, text: side === this.s.playerSide ? '폭격 요청 승인. 3초 뒤 착탄합니다.' : '적 포격이 떨어집니다! 표시된 곳에서 벗어나십시오.' });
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
    this.emit(u.x + Math.cos(a) * 17, u.y + Math.sin(a) * 17, b, 1250, u.side, u.id, g.dmg * (u.id === this.me && !this.autoplay ? 1 : 0.6), g.range * 1.25);
    this.events.push({ k: 'shot', x: u.x, y: u.y, cls: u.cls, mine: u.id === this.me });
    if (u.mag === 0) this.load(u);
    return true;
  }
  private emit(x: number, y: number, a: number, v: number, side: Side, by: number, dmg: number, left: number, rocket = false) {
    this.bullets.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, side, by, dmg, left, gone: 0, skip: new Set(), rocket });
    this.fx.push({ k: 'flash', x, y, a, t: 0 });
  }
  private special(u: Unit, tx: number, ty: number) {
    if (u.spCd > 0 || u.special <= 0) return;
    u.special--; u.spCd = 1.1; u.lastShot = this.t;
    const d = Math.hypot(tx - u.x, ty - u.y), a = Math.atan2(ty - u.y, tx - u.x);
    if (GUNS[u.cls].special === 'rocket') {
      this.emit(u.x + Math.cos(a) * 20, u.y + Math.sin(a) * 20, a + (rand(this.rng) - 0.5) * 0.04, 560, u.side, u.id, 190, Math.max(60, Math.min(620, d + 20)), true);
      this.events.push({ k: 'cannon', x: u.x, y: u.y });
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
        if (b.skip.has(-1 - i)) continue;
        const t = segRect(b.x, b.y, nx, ny, q.x, q.y, q.w, q.h);
        if (t < 0 || t >= best) continue;
        if (!q.tall) {
          // 낮은 엄폐물: 바로 뒤에서 쏘면 넘어가고, 멀리서 날아오면 절반 넘게 막힌다.
          b.skip.add(-1 - i);
          if (b.gone < 48 || b.rocket || rand(this.rng) > (q.kind === 'hedge' ? 0.3 : 0.6)) continue;
        }
        best = t; kind = 1;
      }
      for (const o of this.f.blobs) {
        const t = segCircle(b.x, b.y, nx, ny, o.x, o.y, o.r);
        if (t < 0 || t >= best || (o.kind === 'rock' && b.gone < 48)) continue;
        best = t; kind = 1;
      }
      for (const k of this.tanks) {
        if (k.hp <= 0 || k.side === b.side) continue;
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
        else this.fx.push({ k: 'dust', x: hx, y: hy, t: 0, c: kind === 3 ? '#ffe9a8' : '#b9ab8c' });
      } else { b.x = nx; b.y = ny; if (b.left <= 0 && b.rocket) this.explode(nx, ny, 58, 95, b.side, b.by, null, 0); }
    }
    this.bullets = this.bullets.filter((b) => b.left > 0);
    for (const n of this.nades) {
      n.t += dt;
      const k = Math.min(1, n.t / (n.dur * 0.62));
      n.x = n.sx + (n.tx - n.sx) * k; n.y = n.sy + (n.ty - n.sy) * k;
      if (n.t >= n.dur) this.explode(n.x, n.y, 74, 115, n.side, n.by, null, 0);
    }
    this.nades = this.nades.filter((n) => n.t < n.dur);
    for (const s of this.incoming) {
      s.t -= dt;
      if (s.t > 0) continue;
      this.explode(s.x + range(this.rng, -85, 85), s.y + range(this.rng, -85, 85), 82, 120, s.side, -1, null, 0);
      s.n--; s.t = 0.22;
    }
    this.incoming = this.incoming.filter((s) => s.n > 0);
  }
  private explode(x: number, y: number, r: number, dmg: number, side: Side, by: number, direct: Tank | null, dd: number) {
    this.fx.push({ k: 'boom', x, y, r, t: 0 }, { k: 'smoke', x, y, r: r * 0.7, t: 0 });
    this.scars.push({ x, y, r: r * 0.5 });
    if (this.scars.length > 90) this.scars.shift();
    this.events.push({ k: 'boom', x, y });
    for (const u of this.units) {
      if (!u.alive || (u.side === side && u.id !== by)) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < r * 2.2) u.supp = Math.min(1, u.supp + 0.5);
      if (d < r && this.sees(x, y, u.x, u.y)) this.hurt(u, dmg * (1 - (d / r) * 0.65) * (1 - this.cover(u) * 0.5), side, by);
    }
    for (const k of this.tanks) {
      if (k.hp <= 0 || k.side === side) continue;
      if (k === direct) this.dent(k, dd, by); else if (Math.hypot(k.x - x, k.y - y) < r) this.dent(k, 55, by);
    }
  }
  private dent(k: Tank, d: number, by: number) {
    k.hp -= d;
    if (by === this.me) this.hitMark = 0.18;
    if (k.hp > 0) return;
    this.corpses.push({ x: k.x, y: k.y, a: k.a, side: k.side, tank: true });
    this.fx.push({ k: 'boom', x: k.x, y: k.y, r: 110, t: 0 });
    this.events.push({ k: 'boom', x: k.x, y: k.y }, { k: 'cap', x: k.x, y: k.y, text: k.side === this.s.playerSide ? '아군 전차가 파괴됐습니다.' : '적 전차를 파괴했습니다!' });
    if (by === this.me) this.kills += 4;
  }
  private hurt(u: Unit, dmg: number, side: Side, by: number) {
    if (!u.alive) return;
    const human = u.id === this.me && !this.autoplay;
    u.hp -= dmg * (human ? 0.62 : 1);
    u.lastHurt = this.t; u.supp = Math.min(1, u.supp + 0.3);
    if (by === this.me && u.side !== side) { this.hitMark = 0.18; this.events.push({ k: 'hit', x: u.x, y: u.y }); }
    if (human) this.events.push({ k: 'hurt', x: u.x, y: u.y });
    if (u.hp > 0) return;
    u.alive = false; u.respawn = human ? 4 : range(this.rng, 6, 10);
    this.losses[u.side]++;
    this.corpses.push({ x: u.x, y: u.y, a: u.a, side: u.side });
    if (this.corpses.length > 110) this.corpses.shift();
    if (by === this.me && u.side !== this.s.playerSide) { this.kills++; this.events.push({ k: 'kill', x: u.x, y: u.y }); }
    if (u.id === this.me) { this.deaths++; this.events.push({ k: 'dead', x: u.x, y: u.y }); }
  }

  // ───────── 이동 ─────────
  private move(u: Unit, dt: number) {
    let slow = 1;
    for (const q of this.f.walls) if (!q.tall && u.x > q.x - 4 && u.x < q.x + q.w + 4 && u.y > q.y - 4 && u.y < q.y + q.h + 4) { slow = 0.5; break; }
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
    for (const k of this.tanks) push(k.x, k.y, 34, 1);
    for (const o of this.units) if (o !== u && o.alive) push(o.x, o.y, 17, 0.4);
    u.x = Math.max(10, Math.min(this.f.w - 10, u.x)); u.y = Math.max(10, Math.min(this.f.h - 10, u.y));
  }

  // ───────── 봇 병사 ─────────
  private bot(u: Unit, dt: number) {
    const skill = this.s.sides[u.side].skill, attacking = u.side === this.s.attacker;
    u.think -= dt; u.repath -= dt; u.hold -= dt; u.pause -= dt;
    if (u.think <= 0) { u.think = 0.2 + rand(this.rng) * 0.08; this.think(u, attacking, skill); }

    const tx = u.tTank ? this.tanks[u.target] : this.units[u.target];
    const ok = u.target >= 0 && (u.tTank ? (tx as Tank).hp > 0 : (tx as Unit).alive);
    if (ok) {
      const want = Math.atan2(tx.y - u.y, tx.x - u.x);
      u.a += ang(want - u.a) * Math.min(1, dt * 9);
      u.react -= dt;
      const d = Math.hypot(tx.x - u.x, tx.y - u.y);
      if (u.tTank) { if (u.react <= 0 && u.special > 0 && u.spCd <= 0 && d < 420) { this.special(u, tx.x, tx.y); u.spCd = 4; } }
      else if (u.react <= 0 && u.pause <= 0 && Math.abs(ang(want - u.a)) < 0.25) {
        const foe = tx as Unit;
        const err = 3.3 - skill * 1.3 + Math.hypot(foe.vx, foe.vy) / 260 + (foe.crouch ? 0.25 : 0);
        const a = want + (rand(this.rng) + rand(this.rng) - 1) * 0.11 * err;
        if (this.shoot(u, a, err) && --u.burst <= 0) {
          u.burst = u.cls === 'rifle' ? 2 : u.cls === 'mg' ? 9 : 4;
          u.pause = range(this.rng, 0.8, 2) * (1.5 - skill * 0.6);
        }
      }
    } else if (Math.hypot(u.vx, u.vy) > 15) u.a += ang(Math.atan2(u.vy, u.vx) - u.a) * Math.min(1, dt * 7);

    let gx = 0, gy = 0, v = 0;
    const halted = (ok && u.hold > 0) || u.supp > 0.85;
    const p = u.path[0];
    if (p && !halted) {
      const d = Math.hypot(p.x - u.x, p.y - u.y);
      if (d < 12) u.path.shift(); else { gx = (p.x - u.x) / d; gy = (p.y - u.y) / d; v = SPEED * GUNS[u.cls].speed * (ok ? 0.95 : 1.2); }
      for (const b of this.f.blobs) { const bx = u.x - b.x, by = u.y - b.y, bd = Math.hypot(bx, by); if (bd < b.r + 22 && bx * gx + by * gy < 0) { const s = Math.sign(gx * by - gy * bx) || 1; gx += -gy * s * 0.9; gy += gx * s * 0.9; break; } }
    }
    u.crouch = v === 0 && (ok || !attacking || u.supp > 0.3);
    const L = Math.hypot(gx, gy) || 1;
    u.vx += ((gx / L) * v - u.vx) * Math.min(1, dt * 9);
    u.vy += ((gy / L) * v - u.vy) * Math.min(1, dt * 9);
  }

  private think(u: Unit, attacking: boolean, skill: number) {
    // 표적
    const R = this.s.night ? 340 : 560;
    let best = R, tgt = -1, tank = false;
    if (u.cls === 'at' && u.special > 0) for (const k of this.tanks) {
      const d = Math.hypot(k.x - u.x, k.y - u.y);
      if (k.hp > 0 && k.side !== u.side && d < 430 && this.sees(u.x, u.y, k.x, k.y)) { tgt = k.id; tank = true; best = 0; }
    }
    if (!tank) for (const e of this.units) {
      if (!e.alive || e.side === u.side) continue;
      const d = Math.hypot(e.x - u.x, e.y - u.y) * (e.id === u.target ? 0.75 : 1) * (e.crouch ? 1.15 : 1);
      if (d < best && this.sees(u.x, u.y, e.x, e.y)) { best = d; tgt = e.id; }
    }
    if (tgt !== u.target || tank !== u.tTank) {
      if (tgt >= 0 && u.target < 0) { u.react = range(this.rng, 0.3, 0.75) * (1.5 - skill * 0.7); u.hold = attacking ? range(this.rng, 1, 2.4) : 4; }
      u.target = tgt; u.tTank = tank;
    } else if (tgt >= 0 && u.hold < -range(this.rng, 1.2, 3)) u.hold = attacking ? range(this.rng, 0.9, 2.2) : 4;
    if (tgt >= 0 && !tank && u.cls !== 'at' && u.special > 0 && u.spCd <= 0 && best > 95 && best < 250 && rand(this.rng) < 0.025 + this.cover(this.units[tgt]) * 0.05) {
      const e = this.units[tgt];
      this.special(u, e.x + range(this.rng, -26, 26), e.y + range(this.rng, -26, 26)); u.spCd = 9;
    }

    // 갈 곳
    if (u.repath > 0) return;
    u.repath = 1.1 + rand(this.rng) * 0.7;
    const mySquad = u.side === this.s.playerSide && u.squad === 0 && !this.autoplay && this.s.rank >= 4;
    if (mySquad && this.order.k !== 'auto') {
      const c = this.order.k === 'go' ? this.order : this.player;
      const k = u.id * 1.9, r = 34 + (u.id % 3) * 16;
      if (Math.hypot(c.x - u.x, c.y - u.y) > r + 24) u.path = route(this.g, u.x, u.y, c.x + Math.cos(k) * r, c.y + Math.sin(k) * r); else u.path = [];
      u.spot = -1; return;
    }
    const def = !attacking, zi = def && u.squad === 2 && this.zone + 1 < this.f.zones.length && this.cur.prog < 0.3 ? this.zone + 1 : Math.min(this.zone, this.f.zones.length - 1);
    const z = this.f.zones[zi];
    const dz = Math.hypot(z.x - u.x, z.y - u.y);
    if (attacking && u.flank && dz > 420 && u.squad !== 1) {
      const wy = Math.max(60, Math.min(this.f.h - 60, z.y + (u.squad === 0 ? -250 : 250)));
      const wx = z.x - (this.s.attacker === 0 ? 1 : -1) * 260;
      if (Math.hypot(wx - u.x, wy - u.y) < 110) u.flank = false;
      else { u.path = route(this.g, u.x, u.y, wx, wy + ((u.id % 5) - 2) * 26); u.spot = -1; return; }
    }
    if (dz < 380) u.flank = false;
    const mate = (i: number) => this.units.some((o) => o !== u && o.alive && o.side === u.side && o.spot === zi * 1000 + i);
    const at = u.spot >= 0 && Math.floor(u.spot / 1000) === zi ? z.spots[u.spot % 1000] : null;
    const contested = this.cur.prog > 0 && zi === this.zone;
    const rush = attacking ? dz < 300 : contested;
    if (at && Math.hypot(at.x - u.x, at.y - u.y) < 16 && !(rush && rand(this.rng) < 0.5)) { u.path = []; return; }
    if (!at || rush && rand(this.rng) < 0.4) {
      let bs = -1, bd = 1e9;
      z.spots.forEach((p, i) => {
        const inz = Math.hypot(p.x - z.x, p.y - z.y) < z.r;
        const s = Math.hypot(p.x - u.x, p.y - u.y) + rand(this.rng) * 160 + (rush && !inz ? 260 : 0);
        if (s < bd && !mate(i)) { bd = s; bs = i; }
      });
      u.spot = bs < 0 ? -1 : zi * 1000 + bs;
    }
    const s = u.spot >= 0 ? z.spots[u.spot % 1000] : z;
    u.path = route(this.g, u.x, u.y, s.x, s.y);
  }

  // ───────── 전차 ─────────
  private tank(k: Tank, dt: number) {
    k.cd -= dt; k.mg -= dt; k.think -= dt; k.repath -= dt;
    const z = this.cur, attacking = k.side === this.s.attacker, skill = this.s.sides[k.side].skill;
    if (k.think <= 0) {
      k.think = 0.3;
      let best = this.s.night ? 340 : 600; k.target = -1;
      for (const o of this.tanks) if (o.hp > 0 && o.side !== k.side && Math.hypot(o.x - k.x, o.y - k.y) < 600 && this.sees(k.x, k.y, o.x, o.y)) { k.target = 1000 + o.id; best = 0; }
      for (const e of this.units) if (e.alive && e.side !== k.side) { const d = Math.hypot(e.x - k.x, e.y - k.y); if (d < best && this.sees(k.x, k.y, e.x, e.y)) { best = d; k.target = e.id; } }
    }
    if (k.repath <= 0) {
      k.repath = 2.5;
      const dir = this.s.attacker === 0 ? 1 : -1, off = ((k.id % 2) * 2 - 1) * 110;
      k.path = route(this.tg, k.x, k.y, z.x + (attacking ? -dir * 60 : dir * 150), Math.max(50, Math.min(this.f.h - 50, z.y + off)));
    }
    const e = k.target >= 1000 ? this.tanks[k.target - 1000] : k.target >= 0 ? this.units[k.target] : null;
    let want = k.a;
    if (e) {
      want = Math.atan2(e.y - k.y, e.x - k.x);
      const aimed = Math.abs(ang(want - k.ta)) < 0.08, d = Math.hypot(e.x - k.x, e.y - k.y);
      if (aimed && k.cd <= 0) {
        k.cd = 7.5 - skill * 1.5;
        const a = want + (rand(this.rng) - 0.5) * 0.09 * (1.5 - skill);
        this.emit(k.x + Math.cos(a) * 44, k.y + Math.sin(a) * 44, a, 1000, k.side, -2, 170, d + 12, true);
        this.events.push({ k: 'cannon', x: k.x, y: k.y });
      } else if (aimed && k.mg <= 0 && k.target < 1000) {
        k.mg = rand(this.rng) < 0.14 ? 2.4 : 0.12;
        this.emit(k.x + Math.cos(want) * 30, k.y + Math.sin(want) * 30, want + (rand(this.rng) - 0.5) * 0.22, 1250, k.side, -2, 16, 600);
        this.events.push({ k: 'shot', x: k.x, y: k.y, cls: 'mg' });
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
    this.f.blobs = this.f.blobs.filter((b) => b.kind === 'rock' || Math.hypot(b.x - k.x, b.y - k.y) > 30);
    this.f.walls = this.f.walls.filter((q) => q.tall || k.x < q.x - 14 || k.x > q.x + q.w + 14 || k.y < q.y - 14 || k.y > q.y + q.h + 14);
  }

  // ───────── 승패 ─────────
  private capture(dt: number) {
    const z = this.cur, A = this.s.attacker;
    if (this.zone >= this.f.zones.length) return;
    let a = 0, d = 0;
    for (const u of this.units) if (u.alive && Math.hypot(u.x - z.x, u.y - z.y) < z.r) { if (u.side === A) a++; else d++; }
    if (a > d) z.prog = Math.min(1, z.prog + Math.min(3, a - d) * 0.065 * dt * (d ? 0.6 : 1.25));
    else if (d > a || !a) z.prog = Math.max(0, z.prog - 0.05 * dt);
    if (z.prog >= 1) {
      z.owner = A; this.zone++;
      const mine = A === this.s.playerSide, p = this.player;
      if (mine && p.alive && Math.hypot(p.x - z.x, p.y - z.y) < z.r + 60) this.captures++;
      for (const u of this.units) { u.repath = 0; u.spot = -1; u.flank = true; }
      for (const k of this.tanks) k.repath = 0;
      if (this.zone < this.f.zones.length) {
        this.time = Math.min(260, this.time + 85);
        this.events.push({ k: 'cap', x: z.x, y: z.y, side: A, text: mine ? `${z.name} 점령! 다음은 ${this.cur.name}입니다.` : `${z.name}을 잃었습니다. ${this.cur.name}에서 막으십시오.`.replace('지휘소을', '지휘소를') });
      }
    } else if (d && !a && !this.s.raid && this.s.playerSide !== A && this.time < 1 && this.player.alive) this.captures = Math.max(this.captures, 1);
    // 봇의 폭격 요청
    for (const side of [0, 1] as Side[]) {
      const bot = side !== this.s.playerSide || this.s.rank < 4 || this.autoplay;
      if (!bot || this.strikes[side] <= 0 || this.t < 45 || rand(this.rng) > dt * 0.06) continue;
      const foes = this.units.filter((u) => u.alive && u.side !== side && Math.hypot(u.x - z.x, u.y - z.y) < 330);
      if (foes.length > 3) { const e = foes[Math.floor(rand(this.rng) * foes.length)]; this.callStrike(side, e.x, e.y); }
    }
  }
  private result(won: boolean, quit = false): TacResult {
    return { won, quit, kills: this.kills, deaths: this.deaths, captures: this.captures, losses: this.losses };
  }
  quit() { this.over ??= this.result(false, true); }
  private finish() {
    const A = this.s.attacker, D = (1 - A) as Side;
    const gone = (s: Side) => this.tickets[s] <= 0 && !this.units.some((u) => u.side === s && u.alive);
    const z = this.f.zones[this.zone];
    let w: Side | -1 = -1;
    if (this.zone >= this.f.zones.length || gone(D)) w = A;
    // 시간이 다 돼도 거점을 다투는 중이면 끝나지 않는다.
    else if (gone(A) || (this.time <= 0 && z.prog <= 0) || this.time < -45) w = D;
    if (w !== -1) this.over = this.result(w === this.s.playerSide);
  }
}
