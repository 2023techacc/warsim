import { hostile, newState } from '../sim/engine';
import { quickSetup } from '../sim/bridge';
import { makeMap } from '../sim/map';
import type { ModeId, ShapeId, State, WorldMap } from '../sim/types';
import { PLACES, buildPlace, type PlaceId } from '../tac/places';
import { draw, minimap, paintGround } from '../tac/render';
import { Battle } from '../tac/sim';
import { CLASSES, type Cls, type Field, type TacKind, type Unit, type Wall } from '../tac/types';
import { GROUPS, PAGES, inField, type Entry, type Group, type Page } from './codexData';
import { MapView } from './mapView';

/** 그림 한 장의 크기 */
const W = 320, H = 180, R = 2;

// ───────── 전장 그림: 작은 전장을 만들어 전투 화면과 똑같이 그린다 ─────────
interface Scene { men?: [x: number, y: number, a: number, cls?: Cls, side?: 0 | 1, crouch?: boolean][]; z?: number; set?: (f: Field) => void; then?: (b: Battle) => void; /** 내 눈으로 보기. 없으면 관전 시점 */ own?: boolean }
const CX = 300, CY = 200;
function paintScene(c: HTMLCanvasElement, q: Scene) {
  const f: Field = { w: CX * 2, h: CY * 2, walls: [], blobs: [], trenches: [], floors: [], farms: [], craters: [], zones: [], road: [{ x: -90, y: -400 }, { x: 900, y: -400 }], water: null, gate: null, cover: [] };
  q.set?.(f);
  const men = q.men ?? [], t = quickSetup('control', f.water || f.farms.length ? 'plain' : 'forest', 0, 11, [0, 0]);
  t.sides.forEach((s, i) => { s.tanks = 0; s.squads = [{ lv: 0, men: men.filter((m) => (m[4] ?? 0) === i).map((m) => m[3] ?? 'rifle') }]; });
  // 그리는 기준이 되는 병사 하나는 화면 밖에 세워 둔다. 가까이 있으면 나뭇잎이 비쳐 보인다.
  t.sides[0].squads![0].men!.push('rifle');
  const b = new Battle(t, f), of = [b.units.filter((u) => !u.side), b.units.filter((u) => u.side)], n = [0, 0];
  b.drill = true;
  for (const [x, y, a, , side = 0, crouch = false] of men) Object.assign(of[side][n[side]++], { x: CX + x, y: CY + y, a, crouch });
  const away: Unit = Object.assign(of[0][of[0].length - 1], { x: -900, y: -900 });
  q.then?.(b);
  if (q.own) b.join('me', '', 0, 0);
  draw(c.getContext('2d')!, b, paintGround(b), { x: CX, y: CY, z: q.z ?? 1.5, shake: 0 }, W, H, R, null, q.own ? 0 : -1, null, q.own ? null : away);
}
const wall = (kind: Wall['kind'], x: number, y: number, w: number, h: number) => (f: Field) => { f.walls.push({ id: f.walls.length, x: CX + x, y: CY + y, w, h, kind, tall: kind === 'wall' || kind === 'fort' || kind === 'gate', hp: 0 }); };
const all = (...a: ((f: Field) => void)[]) => (f: Field) => a.forEach((g) => g(f));
const blob = (kind: 'tree' | 'rock', x: number, y: number, r: number, cr = r) => (f: Field) => { f.blobs.push({ id: f.blobs.length, x: CX + x, y: CY + y, r, kind, cr }); };
const put = (kind: Wall['kind'], x: number, y: number, w: number, h: number, look?: Wall['look'], c?: number) => (f: Field) => { wall(kind, x, y, w, h)(f); Object.assign(f.walls[f.walls.length - 1], { look, c, tall: kind === 'block' }); };
/** 장소 하나를 통째로 짓는다. 바닷가 장소는 땅을 모래로 둔다. */
const place = (id: PlaceId) => (f: Field) => { const z: Field['zones'][number] = { x: CX, y: CY, r: 120, name: '', owner: -1, by: 0, prog: 0, spots: [] }; f.zones.push(z); if (PLACES[id].road) f.road = [{ x: -20, y: CY }, { x: CX * 2 + 20, y: CY }]; buildPlace(f, { rng: 7 }, z, id, 1, 1); f.zones = []; };
const beach = (f: Field) => { f.w = 900; f.water = { x: 0, y: 0, w: CX - 30, h: 400 }; };
const UP = -Math.PI / 2;
const SCENES: Record<string, Scene> = {
  trench: { z: 1.35, set: (f) => { for (let k = 0; k < 4; k++) { const y = CY - 148 + k * 74, off = k % 2 ? 22 : 0; f.trenches.push({ x: CX - 26 + off, y, w: 30, h: 78 }); if (k < 3) f.trenches.push({ x: CX - 26, y: y + 58, w: 52, h: 28 }); } }, men: [[-10, -40, 0], [12, 30, 0, 'mg', 0, true]] },
  crater: { z: 1.9, set: (f) => { f.craters.push({ x: CX, y: CY, r: 36 }); }, men: [[2, 2, 0, 'rifle', 0, true]] },
  sandbag: { z: 1.9, set: all(wall('sandbag', 4, -44, 14, 54), wall('sandbag', -44, 24, 54, 14)), men: [[-15, -18, 0, 'rifle', 0, true]] },
  log: { z: 1.9, set: all(wall('log', 4, -36, 13, 76)), men: [[-14, 0, 0, 'rifle', 0, true]] },
  hedge: { z: 1.6, set: all(wall('hedge', -80, -8, 160, 16)), men: [[-10, 24, UP, 'rifle', 0, true]] },
  steel: { z: 1.9, set: all((f) => { f.w = 900; f.water = { x: 0, y: 0, w: CX - 140, h: 400 }; }, wall('steel', 2, -32, 34, 30), wall('steel', 10, 26, 34, 30)), men: [[-16, -16, 0, 'rifle', 0, true]] },
  boat: { z: 1.5, set: all(beach, wall('boat', -62, -20, 80, 40)), men: [[36, -6, Math.PI, 'rifle', 1], [-20, 36, 0]] },
  stone: { z: 1.5, set: all(put('stone', 2, -60, 13, 62), put('stone', -66, 34, 46, 11, 'bench'), put('stone', 44, 20, 20, 10, 'grave'), put('stone', 38, -44, 46, 18, 'planter')), men: [[-15, -28, 0, 'rifle', 0, true]] },
  crate: { z: 1.9, set: all(put('crate', 2, -26, 24, 24), put('crate', 6, 4, 22, 22, 'shell'), put('crate', 44, -14, 20, 20, 'barrel'), put('crate', -60, 20, 20, 20, 'sack')), men: [[-14, -14, 0, 'rifle', 0, true]] },
  wreck: { z: 1.5, set: all(put('wreck', 6, -36, 28, 58, 'car'), put('wreck', -76, 24, 46, 24, 'cart')), men: [[-10, -8, 0, 'rifle', 0, true]] },
  gun: { z: 1.6, set: all(put('gun', -20, -12, 52, 24, 'gun', -1), put('sandbag', 46, -30, 14, 58)), men: [[-50, 16, 0, 'rifle', 0, true]] },
  hay: { z: 1.9, set: all(put('hay', 0, -22, 30, 30), put('hay', 34, 14, 28, 28)), men: [[-14, -7, 0, 'rifle', 0, true]] },
  stall: { z: 1.6, set: all(put('stall', -54, -14, 50, 24, 'stall', 0), put('stall', 14, -14, 50, 24, 'stall', 1)), men: [[-30, 24, UP, 'rifle', 0, true]] },
  fence: { z: 1.6, set: all(put('fence', -80, -4, 160, 7)), men: [[-10, 18, UP, 'rifle', 0, true]] },
  block: { z: 1, set: all(put('block', -120, -46, 84, 32, 'container', 1), put('block', -10, -48, 56, 42, 'tent', 1), put('block', 84, -40, 38, 38, 'tower'), put('block', -96, 30, 92, 34, 'engine')), men: [[-26, 16, 0], [40, 24, 0.2]] },
  high: { z: 0.62, set: place('hill'), men: [[10, 10, 0], [30, 30, 0.3]] },
  shallow: { z: 0.7, set: place('bridge'), men: [[-20, 10, 0], [0, 78, 0], [-10, -76, 0]] },
  rock: { z: 1.9, set: all(blob('rock', 10, -6, 23), blob('rock', 62, 34, 14)), men: [[-24, -4, 0, 'rifle', 0, true]] },
  tree: { z: 1.35, set: all(blob('tree', -44, -6, 8, 44), blob('tree', 62, 22, 7, 36)), men: [[14, -44, 0.4]] },
  house: { z: 1.1, set: all((f) => { f.floors.push({ x: CX - 84, y: CY - 58, w: 168, h: 116 }); }, wall('wall', -84, -58, 70, 11), wall('wall', 28, -58, 56, 11), wall('wall', -84, 47, 100, 11), wall('wall', 58, 47, 26, 11), wall('wall', -84, -58, 11, 116), wall('wall', 73, -58, 11, 40), wall('wall', 73, 20, 11, 38)), men: [[-20, 10, UP], [50, 2, 0, 'mg']] },
  scar: { z: 1.9, then: (b) => { b.scars.push({ x: CX - 26, y: CY - 4, r: 34 }, { x: CX + 46, y: CY + 20, r: 24 }); } },
  sea: { z: 1.2, set: beach, men: [[-90, -20, 0], [-72, 24, 0, 'mg'], [50, 0, 0]] },
  gate: { z: 1.2, set: all(wall('fort', -14, -226, 28, 90), wall('fort', -14, -136, 28, 90), wall('gate', -14, -46, 28, 92), wall('fort', -14, 46, 28, 90)), men: [[-90, 20, -0.2, 'at']] },
  fort: { z: 1.2, set: all(wall('fort', -14, -226, 28, 90), wall('fort', -14, -136, 28, 90), wall('fort', -14, -46, 28, 90), wall('fort', -14, 44, 28, 90)), men: [[54, 10, Math.PI, 'rifle', 1]] },
  tank: { z: 1.5, then: (b) => { b.addTank(0, CX, CY, false); Object.assign(b.tanks[0], { a: -0.25, ta: 0.1 }); }, men: [[-70, 30, 0]] },
  truck: { z: 1.5, set: (f) => { f.road = [{ x: -20, y: CY }, { x: CX * 2 + 20, y: CY }]; }, then: (b) => { b.addTank(1, CX - 54, CY, true); b.addTank(1, CX + 54, CY, true); for (const k of b.tanks) k.a = Math.PI; } },
  me: { z: 1.6, own: true, set: (f) => { f.zones.push({ x: CX, y: CY, r: 300, name: '', owner: 0, by: 0, prog: 0, spots: [] }); }, men: [[-44, 14, 0], [30, -26, 0.3, 'mg'], [62, 30, -0.2, 'at']] },
  zone: { z: 0.66, set: (f) => { f.zones.push({ x: CX, y: CY, r: 120, name: '', owner: 1, by: 0, prog: 0.4, spots: [] }); }, men: [[-40, 20, 0], [-60, -30, 0], [20, 50, 0, 'mg'], [60, -50, 2.6, 'rifle', 1]] },
  incoming: { z: 0.66, then: (b) => { b.incoming.push({ x: CX - 110, y: CY, t: 1, n: 4, side: 1, gun: true }, { x: CX + 110, y: CY, t: 1, n: 7, side: 0 }); }, men: [[-120, 10, 3.1], [-90, -30, 2.6], [110, 20, 3.1, 'rifle', 1], [140, -30, 3.1, 'rifle', 1]] },
  nade: { z: 2, then: (b) => { b.nades.push({ x: CX + 20, y: CY, sx: CX + 120, sy: CY, tx: CX + 20, ty: CY, t: 1, dur: 1.35, side: 1, by: 0 }); }, men: [[-50, 6, Math.PI]] },
  lob: { z: 1.1, then: (b) => { b.nades.push({ x: CX + 26, y: CY + 10, sx: CX + 300, sy: CY, tx: CX, ty: CY + 20, t: 1.8, dur: 2.1, side: 1, by: 0, lob: true }); }, men: [[-100, 30, Math.PI]] },
  shots: { z: 1.3, then: (b) => { const s = (x: number, y: number, v: number, side: 0 | 1) => b.bullets.push({ x: CX + x, y: CY + y, vx: v, vy: 0, side, by: 0, dmg: 0, left: 1, gone: 99, skip: new Set(), rocket: false }); s(-10, -24, 1250, 0); s(40, -22, 1250, 0); s(-20, 26, -1250, 1); s(30, 29, -1250, 1); }, men: [[-94, -24, 0], [94, 28, Math.PI, 'rifle', 1]] },
  ...Object.fromEntries((Object.keys(PLACES) as PlaceId[]).map((k) => [`p-${k}`, { z: 0.64, set: place(k), men: [[-6, 6, 0], [-22, -14, 0.2]] } as Scene])),
  ...Object.fromEntries(CLASSES.map((c) => [c, { z: 3.2, men: [[-5, 0, -0.35, c]] } as Scene])),
};

// ───────── 지도 그림: 실제 지도에서 그 자리를 오려 낸다 ─────────
interface World { M: WorldMap; S: State; v: MapView }
const worlds = new Map<string, World>();
function world(shape: ShapeId, mode: ModeId): World {
  let w = worlds.get(shape);
  if (!w) {
    const M = makeMap(21, shape), v = new MapView(document.createElement('canvas'), M, false);
    v.destroy(); // 크기는 여기서 직접 정한다.
    worlds.set(shape, w = { M, S: newState(M, 21, mode), v });
  }
  return w;
}
interface Shot { shape?: ShapeId; mode?: ModeId; z?: number; /** 가운데에 놓을 지역을 돌려준다. */ set: (S: State, M: WorldMap, v: MapView) => number | { x: number; y: number } }
const bare = (S: State) => { for (const d of S.divs) d.alive = false; };
const land = (t: string) => (S: State, M: WorldMap, v: MapView) => { bare(S); const mid = (p: { x: number; y: number }) => Math.hypot(p.x - M.w / 2, p.y - M.h / 2); return v.sel = M.provs.filter((p) => p.terrain === t && !p.capital && (t === 'city') === p.vp > 0).sort((a, b) => mid(a) - mid(b))[0].id; };
/** 사단 하나만 도시가 아닌 땅에 세운다. */
const lone = (kind: string, more: Partial<State['divs'][number]> = {}) => (S: State, M: WorldMap) => {
  const d = S.divs.find((x) => x.side === 0 && x.kind === kind)!; bare(S);
  d.loc = M.provs.find((p) => p.home === 0 && p.terrain === 'plain' && !p.vp)!.id;
  Object.assign(d, { alive: true, moveTo: -1, path: [] }, more); return d.loc;
};
/** 맞닿은 두 나라의 땅에 사단을 하나씩 세운다. */
const face = (S: State, M: WorldMap) => {
  const a = S.divs.find((x) => x.side === 0)!, e = S.divs.find((x) => x.side === 1)!; bare(S);
  const l = M.borders.filter((b) => b.b >= 0 && hostile(S, S.owner[b.a], S.owner[b.b]) && !M.provs[b.a].sea.includes(b.b) && !M.provs[b.a].vp && !M.provs[b.b].vp && b.line.length > 3)[0], own = S.owner[l.a] === 0;
  Object.assign(a, { alive: true, loc: own ? l.a : l.b, moveTo: -1, path: [] }); Object.assign(e, { alive: true, loc: own ? l.b : l.a, moveTo: -1, path: [] });
  const p = M.provs[a.loc], q = M.provs[e.loc];
  return { a, e, at: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } };
};
const SHOTS: Record<string, Shot> = {
  plain: { set: land('plain') }, forest: { set: land('forest') }, hill: { set: land('hill') }, city: { set: land('city') },
  capital: { set: (S, M, v) => { bare(S); return v.sel = M.provs.find((p) => p.capital)!.id; } },
  strait: { shape: 'channel', z: 0.95, set: (S, M) => { bare(S); const p = M.provs.find((x) => x.sea.length)!, q = M.provs[p.sea[0]]; return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; } },
  inf: { z: 2.1, set: lone('inf') }, armor: { z: 2.1, set: lone('armor') }, art: { z: 2.1, set: lone('art') },
  bars: { z: 2.6, set: lone('inf', { org: 70, men: 20 }) }, cut: { z: 2.1, set: lone('inf', { supplied: false, org: 40 }) },
  mine: { z: 2.1, set: (S, M, v) => { const at = lone('inf')(S, M); v.mine = S.divs.find((d) => d.alive)!.id; return at; } },
  front: { z: 1, set: (S, M) => face(S, M).at },
  march: { z: 1, set: (S, M) => { const at = lone('armor')(S, M), d = S.divs.find((x) => x.alive)!, next = (p: number, not: number[]) => M.provs[p].adj.find((n) => S.owner[n] === 0 && !not.includes(n) && !M.provs[p].sea.includes(n))!; d.moveTo = next(at, [at]); d.path = [next(d.moveTo, [at, d.moveTo])]; const a = M.provs[at], b = M.provs[d.moveTo]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 20 }; } },
  attack: { z: 1.3, set: (S, M) => { const { a, e, at } = face(S, M); a.moveTo = e.loc; return at; } },
  battle: { z: 1.3, set: (S, M) => { const { a, e, at } = face(S, M); a.moveTo = e.loc; S.battles = [{ prov: e.loc, atkSide: 0, atk: [a.id], def: [e.id], since: 0, ratio: 1.4 }]; return at; } },
  shelling: { z: 1.3, set: (S, M) => { const { a, e, at } = face(S, M); S.shells = [{ from: a.loc, to: e.loc, side: 0, h: S.hour }]; return at; } },
  goal: { set: (S, M) => { const { a, e, at } = face(S, M); S.sides[0].obj = [{ target: e.loc, stance: 'attack' }, { target: a.loc, stance: 'defend' }]; a.alive = e.alive = false; return at; } },
  ally: { shape: 'quad', mode: 'alliance', set: (S, M) => { const { e, a, at } = face(S, M), i = S.team.findIndex((t, n) => n > 0 && t === S.team[0]); a.alive = e.alive = false; S.sides[i].obj = [{ target: e.loc, stance: 'attack' }, null]; S.pacts = [{ id: 1, by: 0, to: i, prov: a.loc, kind: 'defend', at: 0, until: 99, on: true, corps: 0 }]; return at; } },
  quest: { set: (S, M, v) => { bare(S); const p = M.provs.find((x) => x.vp && x.home === 1 && !x.capital)!; v.goals = [p.id]; return p.id; } },
  fog: { z: 0.8, set: (S, M) => { const { at } = face(S, M); return { x: at.x + 90, y: at.y }; } },
};
function paintShot(c: HTMLCanvasElement, q: Shot) {
  const { M, S: S0, v } = world(q.shape ?? 'continent', q.mode ?? 'classic'), S = structuredClone(S0);
  Object.assign(v, { sel: -1, mine: -1, goals: [], t: 0.35 });
  const at = q.set(S, M, v), p = typeof at === 'number' ? M.provs[at] : at;
  c.width = W * R; c.height = H * R;
  v.cv.width = W * R; v.cv.height = H * R;
  Object.assign(v, { W, H, dpr: R, z: q.z ?? 1.15, x: p.x, y: p.y });
  (v as unknown as { pos: Map<number, unknown> }).pos.clear();
  v.draw(S, 0, 0);
  c.getContext('2d')!.drawImage(v.cv, 0, 0);
}
/** 전투 종류는 전장 전체를 작은 지도로 보여 준다. */
function paintKind(c: HTMLCanvasElement, k: TacKind) {
  const t = quickSetup(k, k === 'control' ? 'plain' : k === 'ambush' ? 'forest' : 'plain', 0, 5, [0, 0]), m = document.createElement('canvas');
  m.width = W * R; minimap(m, new Battle(t), -1);
  const s = Math.max(c.width / m.width, c.height / m.height);
  c.getContext('2d')!.drawImage(m, (c.width - m.width * s) / 2, (c.height - m.height * s) / 2, m.width * s, m.height * s);
}
/** 그림이 있는 항목인지 */
export const pictured = (id: string) => id in SCENES || id in SHOTS || id.startsWith('k-');
function paint(c: HTMLCanvasElement) {
  const id = c.dataset.pic!;
  c.width = W * R; c.height = H * R;
  if (SCENES[id]) paintScene(c, SCENES[id]); else if (SHOTS[id]) paintShot(c, SHOTS[id]); else paintKind(c, id.slice(2) as TacKind);
}

// ───────── 화면 ─────────
let box: HTMLElement | null = null, shut: (() => void) | null = null, last: Page = 'field';
export const codexOpen = () => box !== null;
export const closeCodex = () => shut?.();
const card = (e: Entry) => `<article>${pictured(e.id) ? `<canvas data-pic="${e.id}" role="img" aria-label="${e.name} 그림"></canvas>` : ''}<div><h4>${e.name}</h4><p>${e.text}</p>${e.facts ? `<p class="fact">${e.facts}</p>` : ''}</div></article>`;
/** 도감을 연다. 전투 중이면 지금 전장에 있는 것부터 보여 준다. */
export function openCodex(page: Page = last, b: Battle | null = null, done?: () => void) {
  closeCodex();
  const el = box = document.createElement('section'), from = document.activeElement as HTMLElement | null, here = b && inField(b.f, b.tanks);
  el.className = 'codex'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', '도감');
  el.innerHTML = '<header><h2>도감</h2><nav class="tabs"></nav><button class="go" data-x="close">닫기</button></header><div class="pages" tabindex="-1"></div>';
  document.body.append(el);
  const body = el.querySelector<HTMLElement>('.pages')!;
  // 그림은 화면에 들어올 때 그려서 열 때 끊기지 않게 한다.
  const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); paint(e.target as HTMLCanvasElement); } }, { root: body, rootMargin: '200px' });
  const show = (p: Page) => {
    last = p;
    const near: Group[] = here && p === 'field' ? [{ name: '이 전장에 있는 것', list: GROUPS.field.flatMap((g) => g.list).filter((e) => here.has(e.id)) }] : [];
    const rest = GROUPS[p].map((g) => ({ ...g, list: near.length ? g.list.filter((e) => !here!.has(e.id)) : g.list })).filter((g) => g.list.length);
    el.querySelector('.tabs')!.innerHTML = PAGES.map(([k, n]) => `<button data-p="${k}" aria-pressed="${k === p}">${n}</button>`).join('');
    const gs = [...near, ...rest];
    body.innerHTML = `<div class="jump">${gs.map((g, i) => `<button data-j="${i}">${g.name}</button>`).join('')}</div>` + gs.map((g) => `<section><h3>${g.name}</h3><div class="cards${p === 'word' ? ' words' : ''}">${g.list.map(card).join('')}</div></section>`).join('');
    body.scrollTop = 0; io.disconnect();
    for (const c of body.querySelectorAll('canvas')) io.observe(c);
  };
  const key = (e: KeyboardEvent) => {
    // 뒤에 있는 전투나 지도가 키를 받지 않게 한다.
    e.stopPropagation();
    if (e.code === 'Escape' || (e.code === 'KeyH' && !e.repeat)) { e.preventDefault(); shut?.(); }
    if (e.key === 'Tab') {
      const bs = [...el.querySelectorAll<HTMLElement>('button')], i = bs.indexOf(document.activeElement as HTMLElement);
      e.preventDefault(); bs[(i + (e.shiftKey ? -1 : 1) + bs.length) % bs.length].focus();
    }
  };
  addEventListener('keydown', key, true);
  el.onclick = (e) => {
    const t = (e.target as HTMLElement).closest('button');
    if (t?.dataset.x) shut?.();
    if (t?.dataset.j) body.querySelectorAll('section')[Number(t.dataset.j)].scrollIntoView();
    if (t?.dataset.p) { show(t.dataset.p as Page); el.querySelector<HTMLElement>(`[data-p=${t.dataset.p}]`)?.focus({ preventScroll: true }); }
  };
  shut = () => { shut = null; box = null; removeEventListener('keydown', key, true); io.disconnect(); el.remove(); if (from?.isConnected) from.focus({ preventScroll: true }); done?.(); };
  show(page); el.querySelector<HTMLElement>('[data-x]')!.focus({ preventScroll: true });
}
