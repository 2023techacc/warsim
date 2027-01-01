import type { Battle, Delta } from './sim';
import { CLASSES as CL, type Human, type Incoming, type Input, type TSide } from './types';

const r1 = (v: number) => Math.round(v * 10) / 10, r2 = (v: number) => Math.round(v * 100) / 100;
/** 초당 20번 보내는 전투 상황. 크기를 줄이려고 숫자 배열로 편다. */
export interface Snap {
  t: number; tm: number; z: number; tk: [number, number]; st: [number, number]; /** 남은 포격과 다음 포격까지 */ sh: number[]; tr: [number, number]; br: boolean; ls: [number, number];
  u: number[]; k: number[]; b: number[]; n: number[]; i: Incoming[]; zs: number[]; h: Omit<Human, 'inp'>[]; d: Delta;
}
const UN = 12, KN = 7, BN = 6, NN = 8;

export function takeSnap(b: Battle): Snap {
  const s = { u: [] as number[], k: [] as number[], b: [] as number[], n: [] as number[], zs: [] as number[] };
  for (const u of b.units) s.u.push(r1(u.x), r1(u.y), r2(u.a), Math.round(u.hp), (u.alive ? 1 : 0) | (u.crouch ? 2 : 0) | (u.seen[0] > b.t ? 4 : 0) | (u.seen[1] > b.t ? 8 : 0) | (u.reload > 0 ? 16 : 0), u.mag, u.special, CL.indexOf(u.cls), u.hu, Math.round(u.vx), Math.round(u.vy), r2(u.heat));
  for (const k of b.tanks) s.k.push(r1(k.x), r1(k.y), r2(k.a), r2(k.ta), Math.round(k.hp), (k.out ? 1 : 0) | (k.seen[0] > b.t ? 4 : 0) | (k.seen[1] > b.t ? 8 : 0), 0);
  for (const q of b.bullets) s.b.push(r1(q.x), r1(q.y), Math.round(q.vx), Math.round(q.vy), q.side | (q.rocket ? 2 : 0), Math.round(q.gone));
  for (const q of b.nades) s.n.push(r1(q.x), r1(q.y), r2(q.t), r2(q.dur), q.side, q.lob ? 1 : 0, Math.round(q.tx), Math.round(q.ty));
  for (const z of b.f.zones) s.zs.push(r1(z.x), r1(z.y), z.owner, z.by, r2(z.prog));
  return {
    t: r2(b.t), tm: r1(b.time), z: b.zone, tk: b.tickets, st: b.strikes, sh: [...b.shells, r1(b.shellCd[0]), r1(b.shellCd[1])], tr: b.trucks, br: b.breached, ls: b.losses, ...s, i: b.incoming,
    h: b.humans.map(({ inp, ...h }) => { void inp; return { ...h, hit: r2(h.hit) }; }), d: b.drain(),
  };
}

/** 손님 쪽: 받은 상황을 목표로 삼고, 화면에서는 advance가 부드럽게 따라간다. */
export class Mirror {
  private goal: number[] = []; private fresh = false;
  constructor(public b: Battle, private hu: () => number) {}
  apply(s: Snap) {
    const b = this.b;
    b.t = s.t; b.time = s.tm; b.zone = s.z; b.tickets = s.tk; b.strikes = s.st; b.shells = [s.sh[0], s.sh[1]]; b.shellCd = [s.sh[2], s.sh[3]]; b.trucks = s.tr; b.breached = s.br; b.losses = s.ls;
    b.humans = s.h.map((h) => ({ ...h, inp: null as unknown as Input }));
    this.goal = s.u;
    b.units.forEach((u, i) => {
      const o = i * UN, a = s.u, f = a[o + 4], alive = (f & 1) > 0;
      const own = a[o + 8] === this.hu() && this.hu() >= 0, far = Math.hypot(a[o] - u.x, a[o + 1] - u.y) > 70;
      if (!this.fresh || far || (alive && !u.alive)) { u.x = a[o]; u.y = a[o + 1]; }
      if (!own) { u.a = a[o + 2]; u.vx = a[o + 9]; u.vy = a[o + 10]; u.crouch = (f & 2) > 0; }
      u.hp = a[o + 3]; u.alive = alive; u.reload = f & 16 ? 1 : 0; u.mag = a[o + 5]; u.special = a[o + 6]; u.cls = CL[a[o + 7]]; u.hu = a[o + 8]; u.heat = a[o + 11];
      u.seen = [f & 4 ? s.t + 1 : 0, f & 8 ? s.t + 1 : 0];
    });
    b.tanks.forEach((k, i) => {
      const o = i * KN, a = s.k;
      if (!this.fresh || Math.hypot(a[o] - k.x, a[o + 1] - k.y) > 12) { k.x = a[o]; k.y = a[o + 1]; }
      k.a = a[o + 2]; k.ta = a[o + 3]; k.hp = a[o + 4]; k.out = (a[o + 5] & 1) > 0; k.seen = [a[o + 5] & 4 ? s.t + 2 : 0, a[o + 5] & 8 ? s.t + 2 : 0];
    });
    b.bullets = [];
    for (let o = 0; o < s.b.length; o += BN) b.bullets.push({ x: s.b[o], y: s.b[o + 1], vx: s.b[o + 2], vy: s.b[o + 3], side: (s.b[o + 4] & 1) as TSide, rocket: (s.b[o + 4] & 2) > 0, gone: s.b[o + 5], by: -2, dmg: 0, left: 1, skip: new Set() });
    b.nades = [];
    for (let o = 0; o < s.n.length; o += NN) b.nades.push({ x: s.n[o], y: s.n[o + 1], t: s.n[o + 2], dur: s.n[o + 3], side: s.n[o + 4] as TSide, lob: s.n[o + 5] > 0, tx: s.n[o + 6], ty: s.n[o + 7], sx: 0, sy: 0, by: -2 });
    b.incoming = s.i;
    b.f.zones.forEach((z, i) => { const o = i * 5; z.x = s.zs[o]; z.y = s.zs[o + 1]; z.owner = s.zs[o + 2] as TSide | -1; z.by = s.zs[o + 3] as TSide; z.prog = s.zs[o + 4]; });
    b.fx.push(...s.d.fx); b.events.push(...s.d.ev);
    b.corpses.push(...s.d.dead); if (b.corpses.length > 110) b.corpses.splice(0, b.corpses.length - 110);
    b.scars.push(...s.d.scars); if (b.scars.length > 90) b.scars.splice(0, b.scars.length - 90);
    if (s.d.walls.length) b.f.walls = b.f.walls.filter((q) => !s.d.walls.includes(q.id));
    if (s.d.blobs.length) b.f.blobs = b.f.blobs.filter((q) => !s.d.blobs.includes(q.id));
    this.fresh = true;
  }
  /** 다음 소식이 올 때까지 이어 그린다. 내 병사는 입력대로 먼저 움직여 지연을 감춘다. */
  advance(dt: number, inp: Input) {
    const b = this.b;
    if (!this.fresh) return;
    b.units.forEach((u, i) => {
      const o = i * UN;
      if (!u.alive) return;
      const own = u.hu === this.hu() && u.hu >= 0;
      if (own) { b.steer(u, inp, dt); b.move(u, dt); } else { u.x += u.vx * dt; u.y += u.vy * dt; u.step += Math.hypot(u.vx, u.vy) * dt; this.goal[o] += u.vx * dt; this.goal[o + 1] += u.vy * dt; }
      const still = own && Math.hypot(u.vx, u.vy) < 8, k = Math.min(1, dt * (own ? (still ? 6 : 1.6) : 12));
      u.x += (this.goal[o] - u.x) * k; u.y += (this.goal[o + 1] - u.y) * k;
      if (own) { this.goal[o] += u.vx * dt; this.goal[o + 1] += u.vy * dt; }
    });
    for (const q of b.bullets) { q.x += q.vx * dt; q.y += q.vy * dt; q.gone += Math.hypot(q.vx, q.vy) * dt; }
    for (const q of b.nades) q.t += dt;
    b.age(dt);
  }
}
/** 남이 보낸 입력은 믿지 않고 숫자만 추려 쓴다. */
export function cleanInput(x: unknown): Input | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const n = (v: unknown, lim: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
  return { mx: n(o.mx, 1), my: n(o.my, 1), ax: n(o.ax, 9999), ay: n(o.ay, 9999), fire: o.fire === true, sprint: o.sprint === true, crouch: o.crouch === true, reload: o.reload === true, special: o.special === true, strike: o.strike === true, shell: o.shell === true };
}
