import { rand, range } from '../sim/rng';
import { COAT, COAT_D, DOT, HELM, MARK } from '../ui/colors';
import { paintFloor, paintLand, paintLanes, paintOver, paintPaving, paintThing } from './scenery';
import type { Battle } from './sim';
import type { Human, Pos, Tank, TSide, Unit } from './types';

const GROUND = {
  plain: ['#8f9a5c', '#a5a866', '#7d8c50'], forest: ['#667a45', '#74854c', '#576b3c'],
  hill: ['#99915f', '#a89d6c', '#857f54'], city: ['#948a76', '#a39a86', '#847a68'],
} as const;
const GS = 1.2;

/** 움직이지 않는 땅은 한 번만 그려 둔다. */
export function paintGround(b: Battle): HTMLCanvasElement {
  const f = b.f, s = { rng: b.s.seed ^ 77 }, c = document.createElement('canvas');
  c.width = f.w * GS; c.height = f.h * GS;
  const g = c.getContext('2d')!;
  g.scale(GS, GS);
  const pal = GROUND[b.s.terrain];
  g.fillStyle = pal[0]; g.fillRect(0, 0, f.w, f.h);
  const blob = (x: number, y: number, r: number) => {
    g.beginPath();
    for (let i = 0; i <= 10; i++) { const a = (i / 10) * 6.283, q = r * (0.75 + 0.25 * Math.sin(a * 3 + x)); g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q * 1.3, y + Math.sin(a) * q); }
    g.fill();
  };
  const few = Math.min(1, (f.w * f.h) / 1.5e6); // 도감 그림처럼 작은 땅은 무늬도 적게
  for (let i = 0; i < 260 * few; i++) { g.globalAlpha = 0.28; g.fillStyle = pal[1 + (i & 1)]; blob(rand(s) * f.w, rand(s) * f.h, range(s, 30, 130)); }
  g.globalAlpha = 1;
  for (const q of f.farms) {
    g.fillStyle = q.a < 0.5 ? '#b9a75f' : '#7f8f4a'; g.fillRect(q.x, q.y, q.w, q.h);
    g.strokeStyle = q.a < 0.5 ? '#a08f4c' : '#6a7a3c'; g.lineWidth = 3;
    g.beginPath(); for (let y = q.y + 8; y < q.y + q.h; y += 12) { g.moveTo(q.x + 3, y); g.lineTo(q.x + q.w - 3, y); } g.stroke();
  }
  if (f.water) {
    const q = f.water, d = q.x > 0 ? -1 : 1, edge = d > 0 ? q.x + q.w : q.x;
    g.fillStyle = '#d3c18b'; g.beginPath(); g.moveTo(edge, 0);
    for (let y = 0; y <= f.h; y += 20) g.lineTo(edge + d * (235 + Math.sin(y / 90) * 22 + Math.sin(y / 31) * 8), y);
    g.lineTo(edge, f.h); g.fill();
    for (let i = 0; i < 60; i++) { g.globalAlpha = 0.5; g.fillStyle = i & 1 ? '#c4b079' : '#dccb9a'; blob(edge + d * range(s, 20, 190), rand(s) * f.h, range(s, 14, 40)); }
    g.globalAlpha = 1;
    for (const [w, col] of [[26, '#efe6c4'], [12, '#8fb9bd'], [-26, '#6f9eaa'], [-90, '#5b8b9a'], [-190, '#4c7a8b']] as const) {
      const e = edge + d * w;
      g.fillStyle = col; g.beginPath(); g.moveTo(d > 0 ? 0 : f.w, 0);
      for (let y = 0; y <= f.h; y += 20) g.lineTo(e + Math.sin(y / 47 + w) * 7 + Math.sin(y / 19) * 3, y);
      g.lineTo(d > 0 ? 0 : f.w, f.h); g.fill();
    }
  }
  const sc = { rng: b.s.seed ^ 913 };
  paintLand(g, f, sc); paintLanes(g, f);
  const road = (w: number, col: string) => { g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); f.road.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x, p.y)); g.stroke(); };
  if (!f.water) { road(58, '#857852'); road(50, '#b5a57a'); road(30, '#a8986d'); road(22, '#b5a57a'); }
  for (let i = 0; i < 5200 * few; i++) {
    const x = rand(s) * f.w, y = rand(s) * f.h;
    if (f.water && Math.abs(x - f.water.x - f.water.w / 2) < 430) continue;
    g.strokeStyle = rand(s) < 0.5 ? 'rgba(50,58,28,.35)' : 'rgba(225,220,160,.25)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + range(s, -3, 3), y - range(s, 3, 7)); g.stroke();
  }
  paintPaving(g, f, sc);
  for (const k of f.craters) {
    g.fillStyle = 'rgba(70,58,38,.35)'; blob(k.x, k.y, k.r * 1.15);
    g.fillStyle = '#6d5b3e'; blob(k.x, k.y, k.r * 0.85); g.fillStyle = '#55462f'; blob(k.x - 2, k.y - 2, k.r * 0.6);
  }
  for (const [grow, col] of [[7, '#a08a5c'], [0, '#4b3d28']] as const) { g.fillStyle = col; for (const t of f.trenches) g.fillRect(t.x - grow, t.y - grow, t.w + grow * 2, t.h + grow * 2); }
  g.fillStyle = '#6b573a'; for (const t of f.trenches) for (let y = t.y + 6; y < t.y + t.h - 4; y += 11) g.fillRect(t.x + 5, y, t.w - 10, 5);
  for (const r of f.floors) {
    g.fillStyle = 'rgba(30,26,18,.3)'; g.fillRect(r.x + 9, r.y + 11, r.w, r.h);
    if (r.tone !== undefined) { paintFloor(g, r, r.tone); continue; }
    g.fillStyle = b.s.terrain === 'city' || b.s.kind === 'siege' ? '#77695a' : '#8a6b48'; g.fillRect(r.x, r.y, r.w, r.h);
    g.strokeStyle = 'rgba(0,0,0,.16)'; g.lineWidth = 1.5; g.beginPath();
    for (let y = r.y + 14; y < r.y + r.h; y += 14) { g.moveTo(r.x, y); g.lineTo(r.x + r.w, y); } g.stroke();
    for (let i = 0; i < 9; i++) { g.fillStyle = i & 1 ? '#5b4f43' : '#a2937f'; const z = range(s, 3, 9); g.fillRect(r.x + 14 + rand(s) * (r.w - 34), r.y + 14 + rand(s) * (r.h - 34), z, z * 0.8); }
  }
  paintOver(g, f);
  return c;
}

function soldier(g: CanvasRenderingContext2D, u: Unit, n: number, me: boolean, mySquad: boolean, t: number) {
  g.save(); g.translate(u.x, u.y);
  g.fillStyle = 'rgba(20,18,10,.32)'; g.beginPath(); g.ellipse(4, 5, 11, 8, 0.5, 0, 7); g.fill();
  if (me) { g.strokeStyle = '#ffd23e'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 17, 0, 7); g.stroke(); }
  g.rotate(u.a);
  if (u.crouch) g.scale(0.9, 0.9);
  const sw = Math.hypot(u.vx, u.vy) > 12 ? Math.sin(u.step / 7) * 6 : 0;
  g.fillStyle = '#332c20';
  g.beginPath(); g.ellipse(sw, -4.5, 5, 2.8, 0, 0, 7); g.ellipse(-sw, 4.5, 5, 2.8, 0, 0, 7); g.fill();
  g.fillStyle = '#4b4331'; g.fillRect(-11, -5, 6, 10); // 배낭
  g.fillStyle = COAT_D[n]; g.beginPath(); g.ellipse(0, 0, 6.5, 10.5, 0, 0, 7); g.fill();
  g.fillStyle = COAT[n]; g.beginPath(); g.ellipse(-0.6, -1, 5.6, 9.2, 0, 0, 7); g.fill();
  g.strokeStyle = COAT[n]; g.lineWidth = 4.2; g.lineCap = 'round';
  const kick = t - u.lastShot < 0.07 ? -2.5 : 0;
  g.beginPath(); g.moveTo(1, 8); g.lineTo(9 + kick, 4); g.moveTo(1, -7); g.lineTo(15 + kick, 1.5); g.stroke();
  g.strokeStyle = '#231f19'; g.lineWidth = u.cls === 'mg' ? 3.6 : 2.5; g.lineCap = 'butt';
  g.beginPath(); g.moveTo(4 + kick, 3.5); g.lineTo((u.cls === 'at' ? 20 : u.cls === 'mortar' ? 16 : 25) + kick, 3); g.stroke();
  g.strokeStyle = '#6e4a2b'; g.lineWidth = 3; g.beginPath(); g.moveTo(2 + kick, 3.6); g.lineTo(13 + kick, 3.3); g.stroke();
  if (u.cls === 'mortar') { g.fillStyle = '#2b2d22'; g.fillRect(-16, -9, 5, 18); g.strokeStyle = '#5c6147'; g.lineWidth = 6; g.beginPath(); g.moveTo(-14, -7); g.lineTo(-9, 9); g.stroke(); }
  if (u.cls === 'at') { g.strokeStyle = '#4d5138'; g.lineWidth = 4.5; g.beginPath(); g.moveTo(-15, -6); g.lineTo(9, -6); g.stroke(); }
  g.fillStyle = COAT_D[n]; g.beginPath(); g.arc(0, 0, 6.6, 0, 7); g.fill();
  g.fillStyle = HELM[n]; g.beginPath(); g.arc(-0.6, -0.8, 5.4, 0, 7); g.fill();
  g.restore();
  if (mySquad && !me) { g.fillStyle = '#ffd23e'; g.beginPath(); g.moveTo(u.x, u.y - 17); g.lineTo(u.x - 4, u.y - 23); g.lineTo(u.x + 4, u.y - 23); g.fill(); }
}

function truck(g: CanvasRenderingContext2D, k: Pos & { a: number }, n: number, dead: boolean) {
  g.save(); g.translate(k.x, k.y);
  const A = dead ? '#3a352c' : COAT[n], D = dead ? '#26221b' : COAT_D[n], C = dead ? '#4a443a' : '#b3a57c';
  g.save(); g.translate(5, 7); g.rotate(k.a); g.fillStyle = 'rgba(20,18,10,.35)'; g.fillRect(-35, -16, 70, 32); g.restore();
  g.rotate(k.a);
  g.fillStyle = '#26231c'; for (const x of [-26, -14, 18]) { g.fillRect(x, -17, 10, 5); g.fillRect(x, 12, 10, 5); }
  g.fillStyle = D; g.fillRect(-34, -14, 68, 28);
  g.fillStyle = C; g.fillRect(-33, -14, 42, 28); g.strokeStyle = 'rgba(40,32,16,.45)'; g.lineWidth = 2; g.beginPath(); for (let x = -23; x < 8; x += 10) { g.moveTo(x, -14); g.lineTo(x, 14); } g.stroke();
  g.fillStyle = A; g.fillRect(12, -13, 22, 26); g.fillStyle = dead ? '#1d1a15' : '#26343c'; g.fillRect(21, -11, 5, 22);
  g.restore();
}
function tank(g: CanvasRenderingContext2D, k: Pick<Tank, 'x' | 'y' | 'a' | 'ta'>, n: number, dead: boolean) {
  g.save(); g.translate(k.x, k.y);
  const A = dead ? '#3a352c' : COAT[n], D = dead ? '#26221b' : COAT_D[n], H = dead ? '#4a443a' : HELM[n];
  g.save(); g.translate(6, 8); g.rotate(k.a); g.fillStyle = 'rgba(20,18,10,.35)'; g.fillRect(-36, -24, 72, 48); g.restore();
  g.save(); g.rotate(k.a);
  g.fillStyle = '#2c2820'; g.fillRect(-36, -25, 72, 12); g.fillRect(-36, 13, 72, 12);
  g.fillStyle = '#4a4436'; for (let x = -34; x < 34; x += 7) { g.fillRect(x, -24, 3, 10); g.fillRect(x, 14, 3, 10); }
  g.fillStyle = D; g.fillRect(-34, -16, 69, 32); g.fillStyle = A; g.fillRect(-32, -15, 60, 28);
  g.fillStyle = D; g.fillRect(-30, -10, 12, 18); g.restore();
  g.rotate(k.ta);
  g.fillStyle = '#2b2820'; g.fillRect(12, -3, 40, 6); g.fillRect(48, -4.5, 7, 9);
  g.fillStyle = D; g.beginPath(); g.ellipse(-1, 0, 19, 15.5, 0, 0, 7); g.fill();
  g.fillStyle = H; g.beginPath(); g.ellipse(-3, -1.5, 15, 12, 0, 0, 7); g.fill();
  g.fillStyle = D; g.beginPath(); g.arc(-6, -4, 4.5, 0, 7); g.fill();
  g.restore();
}

export interface Cam { x: number; y: number; z: number; shake: number }

/** 지금 가야 할 곳. 쟁탈전에서는 가장 가까운 남의 거점이다. */
function goal(b: Battle, h: Human, p: Unit): Pos {
  if (b.mark) return b.mark;
  if (b.s.kind === 'control') {
    const d = (z: Pos) => Math.hypot(z.x - p.x, z.y - p.y), open = b.f.zones.filter((z) => z.owner !== h.side || z.prog > 0);
    return (open.length ? open : b.f.zones).slice().sort((x, y) => d(x) - d(y))[0];
  }
  if (b.s.kind === 'siege' && b.f.gate && !b.breached && b.zone > 0 && h.side === b.s.attacker) return b.f.gate;
  return b.cur;
}
const GHOST = { side: 0, rank: 0, order: { k: 'auto' }, hit: 0 } as unknown as Human;
export function draw(g: CanvasRenderingContext2D, b: Battle, ground: HTMLCanvasElement, cam: Cam, W: number, H: number, dpr: number, aim: Pos | null, hu: number, lob: Pos | null = null, /** 관전(hu가 -1)에서 따라가는 병사 */ pin: Unit | null = null) {
  const spy = hu < 0, f = b.f, h = spy ? GHOST : b.humans[hu], p = spy ? pin ?? { ...b.units[0], x: cam.x, y: cam.y, alive: false } : b.body(hu), nat = [b.s.sides[0].nation, b.s.sides[1].nation];
  if (!h || !p) return;
  /** 관전자는 양쪽을 다 본다. */
  const sees = (o: { side: TSide; seen: [number, number] }) => spy || o.side === me || o.seen[me] > b.t;
  const me = h.side, control = b.s.kind === 'control', ambush = b.s.kind === 'ambush';
  /** 주인 없는 거점은 회색 */
  const own = (pal: string[], o: TSide | -1) => (o < 0 ? '#b9b39a' : pal[nat[o]]);
  const sh = cam.shake;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#22241a'; g.fillRect(0, 0, W, H);
  const ox = W / 2 - cam.x * cam.z + Math.sin(b.t * 71) * sh, oy = H / 2 - cam.y * cam.z + Math.cos(b.t * 57) * sh;
  g.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, ox * dpr, oy * dpr);
  const L = -ox / cam.z - 70, T = -oy / cam.z - 70, R = L + W / cam.z + 140, B = T + H / cam.z + 140;
  const vis = (x: number, y: number) => x > L && x < R && y > T && y < B;
  const sx = Math.max(0, L), sy = Math.max(0, T), sw = Math.min(f.w, R) - sx, shh = Math.min(f.h, B) - sy;
  if (sw > 0 && shh > 0) g.drawImage(ground, sx * GS, sy * GS, sw * GS, shh * GS, sx, sy, sw, shh);

  for (const s of b.scars) if (vis(s.x, s.y)) { g.fillStyle = 'rgba(45,36,24,.55)'; g.beginPath(); g.ellipse(s.x, s.y, s.r, s.r * 0.85, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(25,20,14,.5)'; g.beginPath(); g.arc(s.x, s.y, s.r * 0.5, 0, 7); g.fill(); }
  // 거점
  if (!ambush) f.zones.forEach((z, i) => {
    if (i < b.zone - 1) return;
    const on = control || i === b.zone, col = own(MARK, z.owner);
    g.strokeStyle = col; g.globalAlpha = on ? 0.9 : 0.35; g.lineWidth = on ? 3 : 2; g.setLineDash([14, 10]);
    g.beginPath(); g.arc(z.x, z.y, z.r, 0, 7); g.stroke(); g.setLineDash([]);
    if (on && z.prog > 0) { g.strokeStyle = own(HELM, z.by); g.globalAlpha = 1; g.lineWidth = 7; g.beginPath(); g.arc(z.x, z.y, z.r, -1.57, -1.57 + z.prog * 6.283); g.stroke(); }
    g.globalAlpha = 1;
    g.strokeStyle = '#3b3222'; g.lineWidth = 3; g.beginPath(); g.moveTo(z.x, z.y); g.lineTo(z.x, z.y - 46); g.stroke();
    const wv = Math.sin(b.t * 4) * 3;
    g.fillStyle = own(COAT, z.owner); g.beginPath(); g.moveTo(z.x, z.y - 46); g.quadraticCurveTo(z.x + 16, z.y - 50 + wv, z.x + 32, z.y - 44); g.lineTo(z.x + 32, z.y - 25); g.quadraticCurveTo(z.x + 16, z.y - 31 + wv, z.x, z.y - 27); g.fill();
  });
  for (const c of b.corpses) {
    if (!vis(c.x, c.y)) continue;
    if (c.tank) { if (c.tank === 2) truck(g, c, nat[c.side], true); else tank(g, { x: c.x, y: c.y, a: c.a, ta: c.a + 0.7 }, nat[c.side], true); continue; }
    g.save(); g.translate(c.x, c.y); g.rotate(c.a + 1.2); g.globalAlpha = 0.75;
    g.fillStyle = COAT_D[nat[c.side]]; g.beginPath(); g.ellipse(0, 0, 12, 5, 0, 0, 7); g.fill();
    g.fillStyle = HELM[nat[c.side]]; g.beginPath(); g.arc(11, 1, 4.5, 0, 7); g.fill(); g.restore();
  }
  // 낮은 엄폐물
  for (const q of f.walls) {
    if (q.tall || !vis(q.x, q.y) && !vis(q.x + q.w, q.y + q.h)) continue;
    if (paintThing(g, q, b.t)) continue;
    g.fillStyle = 'rgba(20,18,10,.3)'; g.fillRect(q.x + 4, q.y + 5, q.w, q.h);
    if (q.kind === 'steel') {
      g.lineCap = 'round';
      for (const [w, c] of [[9, '#3b332a'], [4, '#7d6a55']] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(q.x + 2, q.y + 3); g.lineTo(q.x + q.w - 2, q.y + q.h - 3); g.moveTo(q.x + q.w - 2, q.y + 3); g.lineTo(q.x + 2, q.y + q.h - 3); g.moveTo(q.x + q.w / 2, q.y - 3); g.lineTo(q.x + q.w / 2, q.y + q.h + 3); g.stroke(); }
      continue;
    }
    if (q.kind === 'boat') {
      g.fillStyle = '#4a4f45'; g.fillRect(q.x, q.y, q.w, q.h); g.fillStyle = '#6d7365'; g.fillRect(q.x + 4, q.y + 4, q.w - 8, q.h - 8); g.fillStyle = '#3c4139'; g.fillRect(q.x + 10, q.y + 9, q.w - 20, q.h - 18);
      continue;
    }
    const v = q.h > q.w, len = v ? q.h : q.w;
    if (q.kind === 'log') { g.fillStyle = '#5b4128'; g.fillRect(q.x, q.y, q.w, q.h); g.fillStyle = '#7c5b39'; if (v) g.fillRect(q.x + 2, q.y, q.w * 0.45, q.h); else g.fillRect(q.x, q.y + 2, q.w, q.h * 0.45); continue; }
    const n = Math.max(1, Math.round(len / (q.kind === 'hedge' ? 13 : 15)));
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n, x = v ? q.x + q.w / 2 : q.x + k * q.w, y = v ? q.y + k * q.h : q.y + q.h / 2;
      if (q.kind === 'hedge') { g.fillStyle = '#3f5329'; g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill(); g.fillStyle = '#5a7138'; g.beginPath(); g.arc(x - 2.5, y - 3, 7, 0, 7); g.fill(); }
      else { g.fillStyle = '#8a7a55'; g.beginPath(); g.ellipse(x, y, v ? 7.5 : 8.5, v ? 8.5 : 7.5, 0, 0, 7); g.fill(); g.fillStyle = '#b8a67b'; g.beginPath(); g.ellipse(x - 1.5, y - 1.8, v ? 5.4 : 6.4, v ? 6.4 : 5.4, 0, 0, 7); g.fill(); }
    }
  }
  for (const k of f.blobs) if (k.kind === 'rock' && vis(k.x, k.y)) {
    g.fillStyle = 'rgba(20,18,10,.3)'; g.beginPath(); g.ellipse(k.x + 5, k.y + 6, k.r, k.r * 0.85, 0, 0, 7); g.fill();
    g.fillStyle = '#6e6a5e'; g.beginPath(); for (let i = 0; i < 7; i++) { const a = i * 0.9 + k.x; g.lineTo(k.x + Math.cos(a) * k.r, k.y + Math.sin(a) * k.r * 0.9); } g.fill();
    g.fillStyle = '#949080'; g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * 1.047 + k.y; g.lineTo(k.x - 3 + Math.cos(a) * k.r * 0.6, k.y - 4 + Math.sin(a) * k.r * 0.5); } g.fill();
  }
  for (const k of b.tanks) if (k.hp > 0 && !k.out && vis(k.x, k.y) && sees(k)) { if (k.truck) truck(g, k, nat[k.side], false); else tank(g, k, nat[k.side], false); }
  for (const u of b.units) if (u.alive && vis(u.x, u.y) && sees(u)) soldier(g, u, b.s.sides[u.side].squads?.[u.squad]?.nation ?? nat[u.side], u === p, !spy && u.side === me && u.squad === p.squad && u.hu < 0, b.t);
  for (const q of f.walls) {
    if (!q.tall || !vis(q.x, q.y) && !vis(q.x + q.w, q.y + q.h)) continue;
    if (paintThing(g, q, b.t)) continue;
    g.fillStyle = 'rgba(20,18,10,.28)'; g.fillRect(q.x + 5, q.y + 7, q.w, q.h);
    if (q.kind === 'fort') {
      g.fillStyle = '#4b463d'; g.fillRect(q.x, q.y, q.w, q.h); g.fillStyle = '#8d8676'; g.fillRect(q.x + 2, q.y, q.w - 7, q.h);
      g.fillStyle = '#6f695b'; for (let y = q.y + 6; y < q.y + q.h - 6; y += 18) { g.fillRect(q.x + 2, y, 6, 9); g.fillRect(q.x + q.w - 11, y, 6, 9); }
      continue;
    }
    if (q.kind === 'gate') {
      g.fillStyle = '#3a2a19'; g.fillRect(q.x, q.y, q.w, q.h); g.fillStyle = '#7a5733'; g.fillRect(q.x + 3, q.y + 3, q.w - 9, q.h / 2 - 5); g.fillRect(q.x + 3, q.y + q.h / 2 + 2, q.w - 9, q.h / 2 - 5);
      g.fillStyle = '#2b2b2b'; for (const k of [0.14, 0.36, 0.64, 0.86]) g.fillRect(q.x, q.y + q.h * k - 2, q.w, 5);
      continue;
    }
    g.fillStyle = '#5f5547'; g.fillRect(q.x, q.y, q.w, q.h); g.fillStyle = '#c0b296'; g.fillRect(q.x, q.y, Math.max(3, q.w - 4), Math.max(3, q.h - 4));
  }
  for (const n of b.nades) {
    if (n.lob) {
      // 떨어질 자리는 우리 것이면 내내, 적 것이면 떨어지기 직전에 보인다.
      const k = Math.min(1, n.t / n.dur), up = Math.sin(k * Math.PI) * 150, c = n.side === me ? '#ffd23e' : '#ff5a36';
      if (vis(n.tx, n.ty) && (spy || n.side === me || n.dur - n.t < 1.3)) { g.strokeStyle = c; g.lineWidth = 2.5; g.setLineDash([7, 6]); g.beginPath(); g.arc(n.tx, n.ty, 68 - 34 * k, 0, 7); g.stroke(); g.setLineDash([]); }
      if (vis(n.x, n.y)) { g.fillStyle = 'rgba(20,18,10,.35)'; g.beginPath(); g.ellipse(n.x + 3, n.y + 4, 5, 3.5, 0, 0, 7); g.fill(); g.fillStyle = '#262a1c'; g.beginPath(); g.ellipse(n.x, n.y - up, 4 + up / 50, 6 + up / 40, 0, 0, 7); g.fill(); }
      continue;
    }
    const up = Math.sin(Math.min(1, n.t / (n.dur * 0.62)) * Math.PI) * 26;
    g.fillStyle = 'rgba(20,18,10,.35)'; g.beginPath(); g.arc(n.x + 3, n.y + 4, 4, 0, 7); g.fill();
    g.fillStyle = '#2f3323'; g.beginPath(); g.arc(n.x, n.y - up, 4.5, 0, 7); g.fill();
    if (n.side !== me && n.t > 0.5) { g.strokeStyle = '#ff5a36'; g.lineWidth = 2; g.beginPath(); g.arc(n.x, n.y, 16 + Math.sin(n.t * 30) * 3, 0, 7); g.stroke(); }
  }
  // 예광탄
  for (const q of b.bullets) {
    if (!vis(q.x, q.y)) continue;
    const k = q.rocket ? 0.018 : Math.min(0.03, q.gone / 1250);
    g.strokeStyle = q.rocket ? '#ffb347' : q.side === me ? '#fff3b8' : '#ffb59a'; g.lineWidth = q.rocket ? 5 : 2;
    g.beginPath(); g.moveTo(q.x - q.vx * k, q.y - q.vy * k); g.lineTo(q.x, q.y); g.stroke();
  }
  for (const k of b.fx) {
    if (!vis(k.x, k.y)) continue;
    if (k.k === 'flash') { g.fillStyle = '#ffe9a0'; g.beginPath(); g.ellipse(k.x + Math.cos(k.a) * 9, k.y + Math.sin(k.a) * 9, 11, 4.5, k.a, 0, 7); g.fill(); }
    else if (k.k === 'dust') { g.globalAlpha = 1 - k.t * 2; g.fillStyle = k.c; g.beginPath(); g.arc(k.x, k.y - k.t * 12, 3 + k.t * 16, 0, 7); g.fill(); }
    else if (k.k === 'boom') {
      const q = k.t / 0.7;
      g.globalAlpha = 1 - q; g.fillStyle = '#ff9a3c'; g.beginPath(); g.arc(k.x, k.y, k.r * (0.35 + q * 0.6), 0, 7); g.fill();
      g.fillStyle = '#fff2b0'; g.beginPath(); g.arc(k.x, k.y, k.r * 0.45 * (1 - q), 0, 7); g.fill();
      g.strokeStyle = '#5b4630'; g.lineWidth = 3; for (let i = 0; i < 8; i++) { const a = i * 0.785 + k.x; g.beginPath(); g.moveTo(k.x + Math.cos(a) * k.r * q, k.y + Math.sin(a) * k.r * q); g.lineTo(k.x + Math.cos(a) * k.r * (q + 0.16), k.y + Math.sin(a) * k.r * (q + 0.16)); g.stroke(); }
    } else { g.globalAlpha = 0.34 * (1 - k.t / 6); g.fillStyle = '#4c473d'; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(k.x + i * 14 - 14 + k.t * 9, k.y - k.t * 7 + (i % 2) * 12, k.r * (0.4 + k.t * 0.1), 0, 7); g.fill(); } }
    g.globalAlpha = 1;
  }
  // 나뭇잎: 내 머리 위는 비친다
  for (const k of f.blobs) if (k.kind === 'tree' && vis(k.x, k.y)) {
    const near = Math.hypot(k.x - p.x, k.y - p.y) < k.cr + 46;
    g.globalAlpha = near ? 0.28 : spy && !b.drill ? 0.55 : 0.93;
    if (!near) { g.fillStyle = 'rgba(20,24,10,.3)'; g.beginPath(); g.arc(k.x + 9, k.y + 12, k.cr, 0, 7); g.fill(); }
    const dark = b.s.terrain === 'city';
    g.fillStyle = dark ? '#4c5335' : '#39512a'; g.beginPath(); for (let i = 0; i < 5; i++) { const a = i * 1.257 + k.x; g.moveTo(k.x + 99, k.y); g.arc(k.x + Math.cos(a) * k.cr * 0.4, k.y + Math.sin(a) * k.cr * 0.4, k.cr * 0.62, 0, 7); } g.fill();
    g.fillStyle = dark ? '#68704a' : '#54713a'; g.beginPath(); g.arc(k.x - k.cr * 0.2, k.y - k.cr * 0.25, k.cr * 0.55, 0, 7); g.fill();
    g.fillStyle = dark ? '#7d8459' : '#6f8d49'; g.beginPath(); g.arc(k.x - k.cr * 0.32, k.y - k.cr * 0.38, k.cr * 0.26, 0, 7); g.fill();
    if (k.fruit) { g.fillStyle = '#c8452f'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * 2.4 + k.x, r = k.cr * (0.25 + (i % 3) * 0.24), x = k.x + Math.cos(a) * r, y = k.y + Math.sin(a) * r; g.moveTo(x + 2.6, y); g.arc(x, y, 2.6, 0, 7); } g.fill(); }
    g.globalAlpha = 1; g.fillStyle = '#4e3a24'; if (near) { g.beginPath(); g.arc(k.x, k.y, k.r, 0, 7); g.fill(); }
  }
  for (const s of b.incoming) {
    g.strokeStyle = s.side === me ? '#ffd23e' : '#ff5a36'; g.lineWidth = 3; g.setLineDash([10, 8]); g.beginPath(); g.arc(s.x, s.y, s.gun ? 100 : 120, 0, 7); g.stroke(); g.setLineDash([]);
  }
  if (lob) { g.strokeStyle = p.special > 0 ? '#ffd23e' : '#b9b39a'; g.lineWidth = 2; g.setLineDash([4, 7]); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(lob.x, lob.y); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(lob.x, lob.y, 30, 0, 7); g.moveTo(lob.x - 7, lob.y); g.lineTo(lob.x + 7, lob.y); g.moveTo(lob.x, lob.y - 7); g.lineTo(lob.x, lob.y + 7); g.stroke(); }
  if (b.mark) {
    const m = b.mark, r = m.r + Math.sin(b.t * 5) * 3;
    g.strokeStyle = '#20231a'; g.lineWidth = 7; g.beginPath(); g.arc(m.x, m.y, r, 0, 7); g.stroke(); g.strokeStyle = '#ffd23e'; g.lineWidth = 4; g.stroke();
  }
  const od = h.order;
  if (od.k === 'go' && h.rank >= 4) { g.strokeStyle = '#ffd23e'; g.lineWidth = 2.5; g.beginPath(); g.arc(od.x, od.y, 12, 0, 7); g.moveTo(od.x, od.y - 18); g.lineTo(od.x, od.y + 18); g.moveTo(od.x - 18, od.y); g.lineTo(od.x + 18, od.y); g.stroke(); }

  // 거점 이름과 함께 싸우는 사람의 이름
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.font = `700 ${13 / cam.z}px "IBM Plex Sans KR", "Apple SD Gothic Neo", sans-serif`; g.lineJoin = 'round';
  if (!ambush) f.zones.forEach((z, i) => { if (z.name && (control || i === b.zone) && vis(z.x, z.y)) { g.lineWidth = 4 / cam.z; g.strokeStyle = '#20231a'; g.strokeText(z.name, z.x + 12, z.y - 56); g.fillStyle = '#fff6d6'; g.fillText(z.name, z.x + 12, z.y - 56); } });
  for (const o of b.humans) { const u = b.units[o.unit]; if (o.quit || o === h || (!spy && o.side !== me) || !u?.alive || !vis(u.x, u.y)) continue; g.lineWidth = 4 / cam.z; g.strokeStyle = '#20231a'; g.strokeText(o.name, u.x, u.y - 20); g.fillStyle = '#ffe48a'; g.fillText(o.name, u.x, u.y - 20); }

  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (b.s.night && spy) { g.fillStyle = 'rgba(12,18,40,.34)'; g.fillRect(0, 0, W, H); }
  else if (b.s.night) {
    const cx = p.x * cam.z + ox, cy = p.y * cam.z + oy, r = 360 * cam.z, q = g.createRadialGradient(cx, cy, r * 0.25, cx, cy, r);
    q.addColorStop(0, 'rgba(12,18,40,.28)'); q.addColorStop(1, 'rgba(10,14,32,.74)'); g.fillStyle = q; g.fillRect(0, 0, W, H);
  }
  if (spy) return;
  if (p.alive && p.hp < 70) { const q = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.65); q.addColorStop(0, 'rgba(140,20,10,0)'); q.addColorStop(1, `rgba(140,20,10,${(1 - p.hp / 100) * 0.7})`); g.fillStyle = q; g.fillRect(0, 0, W, H); }
  // 거점 방향
  const z = goal(b, h, p), zx = z.x * cam.z + ox, zy = z.y * cam.z + oy;
  if (zx < 20 || zy < 70 || zx > W - 20 || zy > H - 40) {
    const a = Math.atan2(zy - H / 2, zx - W / 2), k = Math.min((W / 2 - 34) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - 96) / Math.abs(Math.sin(a) || 1e-6));
    g.save(); g.translate(W / 2 + Math.cos(a) * k, H / 2 + Math.sin(a) * k); g.rotate(a);
    g.fillStyle = '#ffd23e'; g.strokeStyle = '#22241a'; g.lineWidth = 3; g.beginPath(); g.moveTo(15, 0); g.lineTo(-9, -11); g.lineTo(-4, 0); g.lineTo(-9, 11); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
  if (aim && p.alive) {
    const x = aim.x, y = aim.y, r = 9 + p.heat * 16 + Math.hypot(p.vx, p.vy) * 0.05;
    for (const [w, c] of [[4, '#22241a'], [2, h.hit ? '#ff5a36' : '#fff6d6']] as const) {
      g.strokeStyle = c; g.lineWidth = w; g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(x + dx * r, y + dy * r); g.lineTo(x + dx * (r + 8), y + dy * (r + 8)); }
      if (h.hit) for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { g.moveTo(x + dx * 5, y + dy * 5); g.lineTo(x + dx * 11, y + dy * 11); }
      g.stroke();
    }
  }
}

export function minimap(c: HTMLCanvasElement, b: Battle, hu: number, pin: Pos | null = null, view: { x: number; y: number; w: number; h: number } | null = null) {
  const spy = hu < 0, h = spy ? GHOST : b.humans[hu], p = spy ? { ...b.units[0], ...pin, alive: !!pin } : b.body(hu), nat = [b.s.sides[0].nation, b.s.sides[1].nation], control = b.s.kind === 'control';
  if (!h || !p) return;
  const g = c.getContext('2d')!, k = c.width / b.f.w, me = h.side;
  c.height = Math.round(b.f.h * k);
  g.fillStyle = GROUND[b.s.terrain][2]; g.fillRect(0, 0, c.width, c.height);
  if (b.f.water) { g.fillStyle = '#5b8b9a'; g.fillRect(b.f.water.x * k, 0, b.f.water.w * k, c.height); }
  g.fillStyle = '#5b8b9a'; for (const q of b.f.shallow ?? []) g.fillRect(q.x * k, 0, q.w * k, c.height);
  g.fillStyle = '#b5a57a'; for (const q of b.f.lanes ?? []) g.fillRect((q.x + q.w / 2) * k - 2, 0, 4, c.height);
  g.fillStyle = '#5a4f3e'; for (const q of b.f.props ?? []) if (q.k === 'rail') g.fillRect(0, (q.y + q.h / 2) * k - 1.5, c.width, 3);
  g.strokeStyle = '#b5a57a'; g.lineWidth = 4; g.beginPath(); b.f.road.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x * k, p.y * k)); g.stroke();
  g.fillStyle = '#d8ccb0'; for (const r of b.f.floors) g.fillRect(r.x * k, r.y * k, r.w * k, r.h * k);
  g.fillStyle = '#6d6655'; for (const q of b.f.walls) if (q.kind === 'block') g.fillRect(q.x * k, q.y * k, q.w * k, q.h * k); else if (q.kind === 'fort') g.fillRect(q.x * k - 1, q.y * k, q.w * k + 2, q.h * k); else if (q.kind === 'gate') { g.fillStyle = '#c99a5b'; g.fillRect(q.x * k - 1, q.y * k, q.w * k + 2, q.h * k); g.fillStyle = '#6d6655'; }
  if (b.s.kind !== 'ambush') b.f.zones.forEach((z, i) => { const on = control || i === b.zone; g.strokeStyle = on ? '#ffd23e' : '#fff8'; g.lineWidth = on ? 3 : 1.5; g.fillStyle = (z.owner < 0 ? '#b9b39a' : COAT[nat[z.owner]]) + '99'; g.beginPath(); g.arc(z.x * k, z.y * k, z.r * k, 0, 7); g.fill(); g.stroke(); });
  const dot = (x: number, y: number, r: number, col: string) => { g.fillStyle = '#1c1c14'; g.beginPath(); g.arc(x * k, y * k, r + 1, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(x * k, y * k, r, 0, 7); g.fill(); };
  for (const u of b.units) if (u.alive && (spy || u.side === me || u.seen[me] > b.t)) dot(u.x, u.y, 2.4, DOT[b.s.sides[u.side].squads?.[u.squad]?.nation ?? nat[u.side]]);
  for (const u of b.tanks) if (u.hp > 0 && !u.out && (spy || u.side === me || u.seen[me] > b.t)) dot(u.x, u.y, 4, u.truck ? '#ffe9a8' : DOT[nat[u.side]]);
  for (const o of b.humans) { const u = b.units[o.unit]; if (!o.quit && (spy || o.side === me) && u?.alive && u !== p) dot(u.x, u.y, 3.2, '#fff6d6'); }
  if (p.alive) dot(p.x, p.y, 4, '#ffd23e');
  if (view) { g.strokeStyle = '#fff6d6'; g.lineWidth = 2; g.strokeRect(view.x * k, view.y * k, view.w * k, view.h * k); }
}
