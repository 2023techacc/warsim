import { rand, range, type RngBox } from '../sim/rng';
import type { Terrain } from '../sim/types';
import type { Box, Field, Look, Prop, Wall, Zone } from './types';

/** 거점이 놓이는 장소. 이름에 맞는 건물과 물건을 거점 둘레(가로 ±130, 세로 ±125)에 짓는다. 깃발이 서는 한가운데는 비워 둔다. */
export type PlaceId = 'station' | 'market' | 'factory' | 'church' | 'school' | 'depot' | 'plaza' | 'crossroad' | 'checkpoint' | 'bridge'
  | 'farm' | 'windmill' | 'orchard' | 'ranch' | 'lumber' | 'camp' | 'cabin' | 'hill' | 'quarry' | 'mine' | 'ruins'
  | 'post' | 'battery' | 'hq' | 'keep' | 'bunker' | 'coast' | 'village' | 'light' | 'radio' | 'ammo';
/** 차지하는 땅. road는 길이 한가운데를 지나는 곳 */
export interface Place { name: string; /** 도감 설명 */ desc: string; road?: true; /** 둘레에 모래주머니를 두르지 않는 곳 */ open?: true; build(k: Site): void }

const T = 11;
/** 장소를 짓는 도구. 좌표는 거점 한가운데가 0이고 dx, dy로 뒤집힌다. 상자는 모두 가운데 좌표로 놓는다. */
class Site {
  /** 다른 것이 들어오면 안 되는 땅 */ keep: Box[] = [];
  constructor(public f: Field, public s: RngBox, public z: Zone, private dx: 1 | -1, private dy: 1 | -1) { this.keep.push({ x: z.x - 135, y: z.y - 130, w: 270, h: 260 }); }
  private box(x: number, y: number, w: number, h: number): Box { return { x: this.z.x + x * this.dx - w / 2, y: this.z.y + y * this.dy - h / 2, w, h }; }
  prop(k: Prop['k'], x: number, y: number, w: number, h = w, c = 0) { (this.f.props ??= []).push({ ...this.box(x, y, w, h), k, c }); }
  private wall(kind: Wall['kind'], tall: boolean, b: Box, look?: Look, c?: number) { this.f.walls.push({ id: this.f.walls.length, ...b, kind, tall, hp: 0, ...(look ? { look } : {}), ...(c ? { c } : {}) }); }
  /** 낮은 엄폐물 */
  low(kind: Wall['kind'], x: number, y: number, w: number, h: number, look?: Look, c?: number) { this.wall(kind, false, this.box(x, y, w, h), look, look === 'gun' ? this.dx : c); }
  /** 총알과 시야를 모두 막는 높은 것 */
  tall(look: Look, x: number, y: number, w: number, h = w, c?: number) { this.wall('block', true, this.box(x, y, w, h), look, look === 'mine' ? this.dy : c); }
  tree(x: number, y: number, cr = 36, fruit = false) { this.f.blobs.push({ id: this.f.blobs.length, x: this.z.x + x * this.dx, y: this.z.y + y * this.dy, r: 7, kind: 'tree', cr, ...(fruit ? { fruit } : {}) }); }
  rock(x: number, y: number, r: number) { this.f.blobs.push({ id: this.f.blobs.length, x: this.z.x + x * this.dx, y: this.z.y + y * this.dy, r, kind: 'rock', cr: r }); }
  floor(x: number, y: number, w: number, h: number, tone: number) { this.f.floors.push({ ...this.box(x, y, w, h), tone }); }
  /** 지붕이 날아간 건물. doors는 문을 낼 벽(N, S, W, E). W가 공격해 오는 쪽이다. tone은 바닥: 0 널빤지, 1 타일, 2 콘크리트, 3 흙 */
  room(x: number, y: number, w: number, h: number, doors: string, tone = 0) {
    const b = this.box(x, y, w, h), flip = (c: string) => (c === 'N' || c === 'S' ? (this.dy < 0 ? (c === 'N' ? 'S' : 'N') : c) : this.dx < 0 ? (c === 'W' ? 'E' : 'W') : c), D = [...doors].map(flip);
    this.f.floors.push({ ...b, tone });
    const run = (flat: boolean, fixed: number, a: number, z: number, door: boolean) => {
      const m = (a + z) / 2 + (door ? range(this.s, -0.16, 0.16) * (z - a) : 0), put = (p: number, q: number) => this.wall('wall', true, flat ? { x: p, y: fixed, w: q - p, h: T } : { x: fixed, y: p, w: T, h: q - p });
      if (door) { put(a, m - 23); put(m + 23, z); } else put(a, z);
    };
    run(true, b.y, b.x, b.x + w, D.includes('N')); run(true, b.y + h - T, b.x, b.x + w, D.includes('S'));
    run(false, b.x, b.y, b.y + h, D.includes('W')); run(false, b.x + w - T, b.y, b.y + h, D.includes('E'));
  }
  /** 전장을 위아래로 가로지르는 길이나 개울. 가로 폭만큼 비워 둔다. */
  cross(w: number) { const b = { x: this.z.x - w / 2, y: 0, w, h: this.f.h }; this.keep.push(b); return b; }
  /** 전장을 좌우로 가로지르는 철길 */
  rail(y: number) { const b = { x: 0, y: this.z.y + y * this.dy - 22, w: this.f.w, h: 44 }; this.keep.push(b); (this.f.props ??= []).push({ ...b, k: 'rail', c: 0 }); }
}

export const PLACES: Record<PlaceId, Place> = {
  station: { name: '기차역', desc: '철길이 전장을 가로지르고, 승강장 앞에 기관차와 화차가 서 있습니다. 화차 사이 틈으로만 철길 너머를 쏠 수 있습니다.', open: true, build(k) {
    k.rail(80); k.prop('platform', 0, 42, 240, 30);
    k.tall('engine', 84, 80, 92, 34); k.tall('wagon', -14, 80, 80, 34, 1); k.tall('wagon', -108, 80, 76, 34, 2);
    k.room(0, -76, 180, 76, 'SW', 1); for (const x of [-48, 0, 48]) k.prop('bench', x, -92, 34, 10);
    k.low('crate', -92, 38, 22, 22); k.low('crate', -66, 42, 20, 20); k.low('crate', 74, 40, 24, 22); k.low('stone', 36, 20, 44, 12, 'bench'); k.low('sandbag', -108, -6, 14, 54);
  } },
  market: { name: '시장', desc: '색색의 천막을 친 좌판이 줄지어 있습니다. 숨을 곳은 많지만 좌판은 총알을 잘 막지 못합니다.', open: true, build(k) {
    k.prop('pave', 0, 0, 262, 244);
    [-94, -32, 32, 94].forEach((x, i) => { k.low('stall', x, -84, 50, 24, 'stall', i % 4); k.low('stall', x, 84, 50, 24, 'stall', (i + 2) % 4); });
    k.low('stall', -92, 0, 24, 50, 'stall', 1); k.low('stall', 92, 4, 24, 50, 'stall', 3);
    k.low('crate', -60, -50, 20, 20, 'sack'); k.low('crate', 62, 46, 22, 22); k.low('crate', 44, -48, 20, 20, 'barrel'); k.low('crate', -46, 50, 20, 20); k.low('wreck', 4, 44, 46, 22, 'cart');
  } },
  factory: { name: '공장', desc: '넓은 작업장 안에 기계가 늘어서 있고 높은 굴뚝 두 개가 서 있습니다. 기계 사이에서 가까이 마주치게 됩니다.', build(k) {
    k.room(14, -66, 206, 108, 'SWE', 2); for (const x of [-44, 14, 72]) k.tall('machine', x, -78, 30, 26); k.prop('belt', 14, -46, 150, 12);
    k.tall('chimney', -112, -92, 30); k.tall('chimney', -112, -46, 30);
    k.tall('container', 86, 78, 76, 30, 1); k.low('crate', -74, 78, 26, 26); k.low('crate', -44, 84, 22, 22); k.low('crate', 22, 88, 20, 20, 'barrel'); k.low('crate', 0, 92, 20, 20, 'barrel');
  } },
  church: { name: '성당', desc: '긴 의자가 놓인 본당과 종탑이 있고, 앞마당은 묘지입니다. 묘비는 작아서 한 사람만 겨우 숨습니다.', open: true, build(k) {
    k.room(-16, -74, 196, 84, 'SW', 1); for (let i = 0; i < 5; i++) for (const y of [-92, -58]) k.prop('bench', -78 + i * 28, y, 9, 26); k.prop('altar', 60, -74, 14, 34);
    k.tall('spire', 106, -74, 46, 46);
    for (const y of [46, 80]) for (const x of [-92, -58, 26, 60, 94]) k.low('stone', x, y, 20, 10, 'grave');
    k.low('stone', -60, 118, 120, 9); k.low('stone', 76, 118, 90, 9); k.low('stone', -126, 62, 9, 100); k.tree(-22, 92, 34);
  } },
  school: { name: '학교', desc: '책상이 놓인 교실 두 개와 넓은 운동장이 있습니다. 운동장에는 숨을 곳이 거의 없습니다.', open: true, build(k) {
    k.prop('ground', 0, 50, 256, 140); k.room(-62, -80, 120, 78, 'SE', 0); k.room(62, -80, 120, 78, 'SW', 0);
    for (const x of [-92, -62, -32, 34, 64, 94]) for (const y of [-94, -70]) k.prop('desk', x, y, 16, 11);
    k.low('stone', -60, -30, 46, 11, 'bench'); k.low('stone', 60, -30, 46, 11, 'bench'); k.low('hedge', -50, 122, 130, 14); k.low('hedge', 88, 122, 70, 14); k.low('sandbag', -96, 30, 14, 54); k.low('sandbag', 98, 62, 14, 54);
  } },
  depot: { name: '화물 창고', desc: '커다란 화물 상자가 미로처럼 쌓여 있습니다. 모퉁이마다 갑자기 마주치기 쉽습니다.', open: true, build(k) {
    k.prop('slab', 0, 0, 264, 250);
    k.tall('container', -82, -92, 84, 32, 1); k.tall('container', 20, -72, 84, 32, 2); k.tall('container', 110, -70, 32, 84, 3); k.tall('container', -106, 2, 32, 84, 4);
    k.tall('container', -50, 92, 84, 32, 3); k.tall('container', 62, 66, 84, 32, 1); k.tall('container', 84, 104, 84, 32, 4);
    k.low('crate', -56, -38, 24, 24); k.low('crate', 62, 8, 24, 24); k.low('crate', 62, -18, 20, 20); k.low('crate', -58, 48, 22, 22);
  } },
  plaza: { name: '중앙 광장', desc: '돌을 깐 둥근 광장에 분수와 동상이 있습니다. 화단이 사방에 있어 어느 쪽에서 와도 숨을 수 있습니다.', open: true, build(k) {
    k.prop('disc', 0, 0, 250); k.low('stone', -62, -62, 50, 50, 'fountain'); k.tall('statue', 64, 64, 26);
    k.low('stone', 66, -66, 56, 18, 'planter'); k.low('stone', -66, 66, 56, 18, 'planter'); k.low('stone', -104, 8, 16, 50, 'planter'); k.low('stone', 104, -8, 16, 50, 'planter');
    k.low('stone', 0, 88, 44, 11, 'bench'); k.low('stone', 0, -92, 44, 11, 'bench');
  } },
  crossroad: { name: '교차로', desc: '두 길이 만나는 곳입니다. 길 위에는 숨을 곳이 없지만 부서진 차와 수레를 방패로 쓸 수 있습니다.', road: true, build(k) {
    (k.f.lanes ??= []).push(k.cross(56)); k.prop('sign', 40, -40, 10);
    k.low('wreck', -8, -84, 28, 58, 'car'); k.low('wreck', 72, 4, 58, 28, 'car'); k.low('wreck', -74, 40, 46, 24, 'cart'); k.low('crate', -104, 46, 22, 22);
  } },
  checkpoint: { name: '검문소', desc: '콘크리트 턱과 차단기로 길을 막고 초소와 망루를 세운 곳입니다. 턱이 어긋나게 놓여 지그재그로 지나야 합니다.', road: true, build(k) {
    k.low('stone', -72, -18, 15, 42, 'block'); k.low('stone', -32, 22, 15, 42, 'block'); k.low('stone', 34, -22, 15, 42, 'block'); k.low('stone', 74, 18, 15, 42, 'block');
    k.tall('booth', 2, -62, 38, 34); k.prop('bar', 30, -46, 62, 7); k.tall('tower', -62, 84, 38); k.tall('tent', 74, 92, 62, 44); k.low('crate', 20, 92, 22, 22); k.low('crate', -104, -64, 22, 22);
  } },
  bridge: { name: '다리', desc: '얕은 개울 위로 놓인 돌다리입니다. 개울은 걸어서 건널 수 있지만 느려집니다. 다리 난간은 좋은 엄폐물입니다.', road: true, open: true, build(k) {
    (k.f.shallow ??= []).push(k.cross(92)); k.prop('deck', 0, 0, 128, 78);
    k.low('stone', 0, -42, 132, 10); k.low('stone', 0, 42, 132, 10); k.low('sandbag', -90, -24, 14, 46); k.low('sandbag', 90, 24, 14, 46); k.low('sandbag', -92, 70, 14, 54); k.low('sandbag', 92, -70, 14, 54);
    k.rock(-76, 104, 14); k.rock(78, 106, 17); k.rock(-80, -100, 16); k.tree(104, -112, 34);
  } },
  farm: { name: '농가', desc: '살림집과 붉은 헛간, 둥근 곡식 창고가 있습니다. 건초 더미와 텃밭 울타리도 급할 때 몸을 가려 줍니다.', build(k) {
    k.room(-62, -80, 112, 82, 'SE', 0); k.prop('desk', -84, -88, 26, 18); k.room(66, -78, 104, 92, 'SW', 3); k.prop('straw', 74, -92, 50, 40);
    k.tall('silo', 110, 4, 40); k.prop('garden', 52, 88, 116, 56); k.low('fence', 52, 56, 116, 7); k.low('fence', 113, 88, 7, 60);
    k.low('hay', -92, 72, 30, 30); k.low('hay', -64, 94, 30, 30); k.low('hay', -96, 104, 26, 26); k.low('wreck', -40, 52, 46, 22, 'cart');
  } },
  windmill: { name: '풍차', desc: '밀밭 한가운데 커다란 풍차가 돌고 있습니다. 멀리서도 눈에 띄고, 둥근 몸통 뒤는 안전합니다.', build(k) {
    k.f.farms.push({ x: k.z.x - 170, y: k.z.y - 150, w: 340, h: 300, a: 0.2 }); k.prop('dirt', 0, 0, 190); k.tall('mill', 26, -74, 62);
    k.room(-70, 82, 92, 70, 'NE', 0); k.low('crate', -30, -56, 20, 20, 'sack'); k.low('crate', -52, -66, 20, 20, 'sack'); k.low('crate', -42, -82, 20, 20, 'sack'); k.low('hay', 84, 62, 30, 30); k.low('hay', 60, 88, 30, 30); k.low('wreck', 88, 2, 24, 48, 'cart');
  } },
  orchard: { name: '과수원', desc: '열매 나무가 줄을 맞춰 서 있습니다. 줄 사이로는 멀리까지 보이지만 비스듬히는 줄기에 가립니다.', open: true, build(k) {
    for (const y of [-96, -48, 48, 96]) k.prop('furrow', 0, y, 250, 20);
    for (const x of [-100, -50, 0, 50, 100]) for (const y of [-96, -48, 48, 96]) if (rand(k.s) > 0.08) k.tree(x, y, 25, true);
    k.low('crate', -26, 72, 20, 20, 'fruit'); k.low('crate', 76, -72, 20, 20, 'fruit'); k.low('crate', -74, -22, 20, 20, 'fruit'); k.low('wreck', 72, 6, 46, 22, 'cart'); k.low('fence', -128, 0, 7, 240); k.low('fence', 128, -70, 7, 100); k.low('stone', -72, 22, 40, 12);
  } },
  ranch: { name: '목장', desc: '나무 울타리를 두른 풀밭과 축사가 있습니다. 울타리는 걸음만 늦출 뿐 총알을 거의 못 막으니 건초 뒤로 가십시오.', open: true, build(k) {
    k.prop('grass', 0, 24, 250, 180); k.room(40, -86, 150, 72, 'SW', 3); k.prop('straw', 76, -96, 56, 30);
    k.low('fence', -66, -50, 110, 7); k.low('fence', -60, 118, 120, 7); k.low('fence', 76, 118, 96, 7); k.low('fence', -124, -8, 7, 80); k.low('fence', -124, 92, 7, 50); k.low('fence', 124, 40, 7, 150);
    k.low('hay', -66, 20, 30, 30); k.low('hay', -78, 54, 28, 28); k.low('hay', 66, 62, 30, 30); k.low('hay', 82, 14, 28, 28); k.low('hay', -8, 76, 28, 28); k.low('stone', 30, -34, 56, 14, 'trough');
  } },
  lumber: { name: '벌목장', desc: '베어 낸 통나무가 층층이 쌓여 있고 톱질하는 작업장이 있습니다. 통나무 더미 뒤가 든든합니다.', open: true, build(k) {
    k.prop('dirt', 0, 0, 230); k.room(66, -80, 118, 80, 'SW', 0); k.prop('saw', 66, -84, 70, 22); k.prop('planks', 86, 24, 60, 32);
    for (const [x, y] of [[-76, -82], [-84, 62], [34, 88]]) for (let i = 0; i < 3; i++) k.low('log', x, y + i * 14, 84 - i * 4, 13);
    for (const [x, y] of [[-34, -34], [-112, 4], [112, 74], [-20, 116], [44, 46]]) k.prop('stump', x, y, 18);
    k.low('wreck', 92, 64, 50, 24, 'cart');
  } },
  camp: { name: '야영지', desc: '모닥불을 둘러싸고 천막이 서 있습니다. 천막은 시야를 가려 주고, 사이사이로 빠르게 드나들 수 있습니다.', build(k) {
    k.prop('dirt', 0, 0, 210); k.prop('fire', -44, 40, 26); k.low('log', -44, 72, 50, 13); k.low('log', -82, 40, 13, 46);
    for (const [x, y, c] of [[-86, -72, 1], [0, -98, 2], [86, -74, 1], [104, 22, 2], [66, 96, 1]]) k.tall('tent', x, y, 56, 42, c);
    k.low('crate', -18, -58, 22, 22); k.low('crate', 54, 40, 22, 22); k.low('crate', 32, 52, 20, 20, 'barrel');
  } },
  cabin: { name: '사냥꾼 오두막', desc: '숲속 작은 집입니다. 장작더미와 울타리가 둘러 있고, 나무가 가까워 몰래 다가가기 쉽습니다.', build(k) {
    k.room(8, -76, 128, 84, 'SE', 0); k.prop('desk', -18, -88, 30, 18); k.prop('straw', 46, -92, 30, 22);
    k.low('log', -88, -60, 13, 56); k.low('log', -102, -60, 13, 50); k.low('fence', -62, 112, 110, 7); k.low('fence', 72, 112, 90, 7); k.low('fence', 122, 62, 7, 90);
    k.prop('stump', 54, 30, 18); k.prop('stump', -52, 46, 16); k.tree(-98, 84, 42); k.tree(92, 46, 38); k.tree(112, -40, 40); k.rock(-104, 14, 15);
  } },
  hill: { name: '언덕', desc: '둘레보다 높은 곳입니다. 위에 서면 적을 더 멀리서 알아봅니다. 꼭대기 바위 뒤가 좋은 자리입니다.', open: true, build(k) {
    k.prop('mound', 0, 0, 330, 300); (k.f.high ??= []).push({ x: k.z.x, y: k.z.y, r: 125 });
    for (const [x, y, r] of [[-62, -40, 20], [-44, 62, 17], [66, -58, 22], [74, 46, 16], [-98, 18, 14], [14, -92, 15]]) k.rock(x, y, r);
    k.low('sandbag', -74, 4, 14, 50); k.low('sandbag', 48, 2, 14, 50); k.low('sandbag', 0, 84, 54, 14); k.low('sandbag', -18, -62, 54, 14); k.tree(104, -96, 32);
  } },
  quarry: { name: '채석장', desc: '땅을 층층이 파 들어간 곳입니다. 잘라 놓은 돌덩이와 바위가 널려 있어 숨을 곳이 가장 많습니다.', open: true, build(k) {
    k.prop('pit', 0, 0, 268, 246); k.tall('crane', 96, -90, 34);
    for (const [x, y, w, h] of [[-70, -52, 40, 24], [-44, 66, 24, 40], [62, 54, 44, 26], [52, -40, 26, 34], [-100, 30, 26, 34], [10, 96, 46, 22]]) k.low('stone', x, y, w, h, 'cut');
    for (const [x, y, r] of [[-96, -88, 20], [20, -92, 17], [108, 8, 18], [-88, 92, 16], [102, 98, 21]]) k.rock(x, y, r);
    k.low('wreck', -14, -50, 40, 22, 'cart');
  } },
  mine: { name: '광산', desc: '산비탈에 뚫린 갱도 입구로 광차 선로가 이어집니다. 광석을 실은 광차와 나무 상자가 엄폐물이 됩니다.', build(k) {
    k.prop('scree', 0, -96, 268, 70); k.tall('mine', 0, -100, 104, 46); k.prop('track', 0, 8, 26, 170); k.low('wreck', 0, 62, 26, 38, 'ore'); k.low('wreck', 0, -52, 26, 38, 'ore');
    k.room(-82, 74, 84, 72, 'NE', 0); k.low('crate', 64, -40, 24, 24); k.low('crate', 90, -36, 22, 22); k.low('crate', 76, 70, 24, 24, 'barrel'); k.low('log', 84, 98, 70, 13); k.rock(-96, -58, 18); k.rock(100, -72, 20);
  } },
  ruins: { name: '옛 성터', desc: '무너진 돌벽과 기둥이 남은 오래된 성터입니다. 높은 벽은 다 막아 주고, 허물어진 벽은 넘어갈 수 있습니다.', open: true, build(k) {
    k.prop('flag', 0, 0, 236, 220);
    k.tall('ruin', -90, -100, 70, 20); k.tall('ruin', -116, -66, 20, 50); k.tall('ruin', 74, -100, 90, 20); k.tall('ruin', 116, 70, 20, 80); k.tall('ruin', 70, 102, 74, 20);
    k.low('stone', -14, -100, 62, 16, 'rubble'); k.low('stone', 114, -40, 16, 74, 'rubble'); k.low('stone', -116, 34, 16, 84, 'rubble'); k.low('stone', -56, 102, 110, 16, 'rubble');
    for (const [x, y] of [[-54, -46], [54, -46], [-54, 48], [54, 48]]) k.tall('column', x, y, 20);
  } },
  post: { name: '전방 진지', desc: '참호 뒤에 탄약 상자와 기관총 자리를 둔 첫 방어선입니다.', build(k) {
    k.prop('dirt', 10, 0, 200); k.tall('tent', 72, -88, 60, 44); k.low('crate', 44, 34, 22, 22, 'shell'); k.low('crate', 70, 42, 24, 22, 'shell'); k.low('crate', 34, -48, 22, 22); k.low('log', -48, 0, 13, 60);
  } },
  battery: { name: '포 진지', desc: '야포 세 문이 모래주머니 안에서 전선을 겨누고 있습니다. 쓸 수는 없지만 포신 뒤에 숨을 수 있습니다.', open: true, build(k) {
    k.prop('dirt', 0, 0, 240);
    for (const [x, y] of [[-46, -82], [-60, 0], [-46, 82]]) { k.low('gun', x, y, 52, 24, 'gun'); k.low('sandbag', x - 42, y, 14, 58); k.low('sandbag', x - 4, y - 32, 62, 13); }
    k.low('crate', 32, -72, 22, 22, 'shell'); k.low('crate', 58, -66, 22, 22, 'shell'); k.low('crate', 36, 66, 22, 22, 'shell'); k.low('crate', 60, 76, 24, 24, 'shell'); k.tall('tent', 92, 4, 46, 60);
  } },
  hq: { name: '지휘소', desc: '작전 지도를 편 건물과 무전 안테나가 있는 마지막 거점입니다. 방이 둘이라 안에서도 싸움이 이어집니다.', build(k) {
    k.room(-52, -78, 110, 88, 'SE', 0); k.room(56, -78, 106, 88, 'SW', 1); k.prop('maptable', -56, -84, 46, 26); for (const x of [34, 76]) k.prop('desk', x, -92, 22, 13);
    k.tall('mast', 104, 20, 24); k.tall('tent', 70, 88, 66, 46, 1); k.low('crate', -72, 78, 24, 24); k.low('crate', -46, 86, 20, 20); k.low('wreck', -96, 24, 30, 58, 'car');
  } },
  keep: { name: '사령부', desc: '돌바닥을 깐 큰 건물입니다. 방 세 개가 문으로 이어져 있어 한 방씩 뺏어야 합니다.', build(k) {
    k.prop('pave', 0, 30, 250, 190); k.room(-80, -76, 92, 96, 'SE', 1); k.room(0, -76, 92, 96, 'SWE', 1); k.room(80, -76, 92, 96, 'SW', 1);
    k.prop('maptable', 0, -86, 46, 26); k.prop('desk', -84, -88, 24, 14); k.prop('desk', 84, -88, 24, 14);
    k.low('stone', -62, 74, 60, 18, 'planter'); k.low('stone', 62, 74, 60, 18, 'planter'); k.tall('statue', 0, 92, 24); k.tall('mast', 112, 24, 22);
  } },
  bunker: { name: '해변 진지', desc: '바다를 바라보는 콘크리트 벙커 두 채가 있습니다. 앞쪽은 낮은 총안이라 쏠 수 있고, 뒤로 돌아가면 뚫려 있습니다.', build(k) {
    for (const y of [-78, 78]) { k.floor(-36, y, 92, 76, 2); k.low('stone', -76, y, 16, 60, 'slit'); k.tall('concrete', -44, y - 36, 80, 14); k.tall('concrete', -44, y + 36, 80, 14); k.low('crate', -6, y + 10, 20, 20, 'shell'); }
    k.low('crate', 72, 26, 24, 24, 'shell'); k.tall('tent', 96, 74, 50, 44);
  } },
  coast: { name: '해안 도로', desc: '바다를 따라 난 길입니다. 바다 쪽 돌난간과 멈춰 선 차들이 엄폐물이 됩니다.', open: true, build(k) {
    (k.f.lanes ??= []).push(k.cross(58)); for (const y of [-98, -34, 34, 98]) k.low('stone', -44, y, 13, 52);
    k.low('wreck', 6, -70, 28, 58, 'car'); k.low('wreck', -6, 66, 28, 58, 'car'); k.low('wreck', 74, 36, 58, 28, 'car'); k.tall('booth', 84, -62, 40, 36); k.low('sandbag', 70, 84, 54, 14); k.low('sandbag', 76, -14, 14, 54); k.low('crate', 104, 92, 22, 22);
  } },
  village: { name: '어촌', desc: '작은 집 두 채와 뭍에 끌어 올린 고깃배, 널어 둔 그물이 있습니다.', open: true, build(k) {
    k.room(66, -76, 104, 78, 'SW', 0); k.room(74, 78, 96, 74, 'NW', 0); k.low('boat', -82, -66, 72, 32, 'skiff', 1); k.low('boat', -74, 62, 72, 32, 'skiff', 2);
    k.prop('net', -30, -92, 54, 40); k.prop('net', -18, 98, 50, 36); k.low('crate', -100, 6, 20, 20, 'barrel'); k.low('crate', -78, 2, 20, 20, 'barrel'); k.low('crate', -10, -52, 22, 22, 'fish'); k.low('crate', 20, 50, 22, 22, 'fish');
  } },
  light: { name: '등대', desc: '붉고 흰 등대가 해안을 내려다봅니다. 언덕처럼 높아서 위에 서면 적을 더 멀리서 알아봅니다.', open: true, build(k) {
    k.prop('mound', 0, 0, 290, 270); (k.f.high ??= []).push({ x: k.z.x, y: k.z.y, r: 115 }); k.tall('light', 30, -72, 54); k.room(84, 64, 84, 74, 'NW', 0);
    k.low('stone', -76, -40, 13, 70); k.low('stone', -76, 44, 13, 70); k.low('stone', -32, 90, 70, 13); k.low('crate', -28, -66, 22, 22); k.low('crate', -50, -76, 20, 20, 'barrel'); k.rock(-104, -90, 20); k.rock(-106, 84, 17); k.rock(90, -92, 18);
  } },
  radio: { name: '통신소', desc: '높은 안테나 탑과 접시 안테나가 서 있고, 무전기가 가득한 건물이 있습니다.', build(k) {
    k.prop('slab', 0, 0, 220, 200); k.room(-24, -80, 150, 84, 'SWE', 2); for (const x of [-64, -24, 16]) k.prop('radio', x, -98, 26, 13); k.tall('mast', 92, -66, 38); k.tall('dish', 72, 70, 40); k.tall('dish', -74, 84, 34);
    k.low('crate', -14, 78, 22, 22); k.low('crate', 104, 10, 22, 22); k.low('fence', 0, 120, 200, 7);
  } },
  ammo: { name: '탄약고', desc: '포탄 상자를 천장까지 쌓은 창고입니다. 상자 뒤는 안전하지만 어두운 안쪽에서 적이 기다릴 수 있습니다.', build(k) {
    k.room(8, -76, 196, 90, 'SWE', 2); for (const x of [-54, -28, 44, 70]) k.low('crate', x, -94, 24, 24, 'shell'); for (const x of [-10, 16]) k.low('crate', x, -66, 24, 24, 'shell');
    k.low('crate', -76, 72, 24, 24, 'shell'); k.low('crate', -50, 78, 24, 24, 'shell'); k.low('crate', 64, 66, 24, 24, 'barrel'); k.low('crate', 88, 58, 22, 22, 'barrel'); k.low('crate', 78, 86, 22, 22, 'barrel'); k.low('wreck', 0, 92, 58, 28, 'car');
  } },
};

/** 쟁탈전의 바깥 거점과, 진지전 가운데 거점에 쓰는 곳 */
export const AROUND: Record<Terrain, PlaceId[]> = {
  city: ['station', 'market', 'factory', 'church', 'school', 'depot'], plain: ['farm', 'windmill', 'orchard', 'ranch', 'hill'],
  forest: ['lumber', 'camp', 'cabin', 'ruins', 'hill'], hill: ['hill', 'quarry', 'mine', 'ruins', 'camp'],
};
/** 쟁탈전 가운데, 길이 지나는 거점 */
export const MIDDLE: Record<Terrain, PlaceId[]> = { city: ['plaza', 'crossroad', 'checkpoint', 'bridge'], plain: ['crossroad', 'bridge', 'checkpoint'], forest: ['crossroad', 'bridge', 'checkpoint'], hill: ['crossroad', 'checkpoint', 'bridge'] };

/** 전장의 세 거점이 어떤 장소인지 정한다. 철길은 참호와 겹치므로 쟁탈전에만 놓는다. */
export function pickPlaces(s: RngBox, kind: string, terrain: Terrain): PlaceId[] {
  const some = (a: PlaceId[]) => a[Math.floor(rand(s) * a.length)], side = AROUND[terrain];
  if (kind === 'raid') return ['ammo'];
  if (kind === 'control') { const a = some(side); return [a, some(MIDDLE[terrain]), some(side.filter((x) => x !== a))]; }
  if (kind === 'siege') return [some(['post', 'battery']), some(['plaza', 'market', 'church', 'depot']), 'keep'];
  if (kind === 'landing') return ['bunker', some(['coast', 'village', 'light', 'battery']), some(['radio', 'hq'])];
  return ['post', some([...side.filter((x) => x !== 'station'), 'battery']), some(['hq', 'hq', 'radio'])];
}
/** 거점 하나를 짓고, 다른 것이 들어오면 안 되는 땅을 돌려준다. dir은 공격이 나아가는 방향 */
export function buildPlace(f: Field, s: RngBox, z: Zone, id: PlaceId, dir: 1 | -1, flip: 1 | -1 = rand(s) < 0.5 ? 1 : -1): Box[] {
  const k = new Site(f, s, z, dir, flip), p = PLACES[id];
  z.place = id; p.build(k);
  return k.keep;
}
