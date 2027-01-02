import type { BotLevel, Terrain } from '../sim/types';
import type { PlaceId } from './places';

/** 전투 안의 편. 0은 서쪽, 1은 동쪽에서 나온다. 나라 번호와는 다르다. */
export type TSide = 0 | 1;
export type TacKind = 'assault' | 'siege' | 'landing' | 'control' | 'ambush' | 'raid';
/** 제한 시간(초) */
export const TIME: Record<TacKind, number> = { raid: 150, ambush: 200, control: 240, siege: 230, landing: 220, assault: 200 };
export const KINDS: Record<TacKind, { name: string; desc: string; atk: string; def: string }> = {
  assault: { name: '진지전', desc: '거점 세 곳을 차례로 뚫는 정면 공격', atk: '거점 세 곳을 앞에서부터 차례로 점령하십시오.', def: '시간이 다 될 때까지 거점을 지키십시오.' },
  siege: { name: '공성전', desc: '폭발물로 성벽을 부수고 안으로 돌입', atk: '바깥 진지를 빼앗고, 수류탄과 로켓으로 성문이나 성벽을 부순 뒤 사령부를 점령하십시오.', def: '성벽이 버티는 동안 시간을 끄십시오. 성문이 뚫리면 시가지에서 막아야 합니다.' },
  landing: { name: '상륙전', desc: '숨을 곳 없는 해변을 가로질러 돌격', atk: '바다를 건너 해변의 진지를 빼앗고 내륙으로 진격하십시오.', def: '적을 바다로 밀어내십시오. 해변에 있을 때가 가장 약합니다.' },
  control: { name: '쟁탈전', desc: '세 거점을 동시에 다투는 조우전과 시가전', atk: '더 많은 거점을 차지하십시오. 거점이 적은 쪽은 병력이 계속 줄어듭니다.', def: '더 많은 거점을 차지하십시오. 거점이 적은 쪽은 병력이 계속 줄어듭니다.' },
  ambush: { name: '게릴라 매복', desc: '숲에 숨어 지나가는 보급 차량을 습격', atk: '보급 차량 다섯 대 중 세 대를 파괴하십시오. 로켓과 수류탄이 잘 듣습니다.', def: '보급 차량 세 대를 길 끝까지 무사히 보내십시오.' },
  raid: { name: '야간 습격', desc: '소수 정예로 어둠 속 탄약고를 노림', atk: '어둠을 틈타 적 탄약고를 점령하십시오.', def: '적 습격대로부터 탄약고를 지키십시오.' },
};

/** men이 없으면 전투 종류에 맞춘 기본 병과. job은 0 알아서, 1 정면, 2 우회, 3 후방 */
export interface TacSquad { lv: BotLevel; /** 동맹이 섞여 싸울 때 이 분대의 나라 */ nation?: number; men?: Cls[]; job?: number }
export interface TacSideSetup { label: string; nation: number; short: string; tickets: number; skill: number; tanks: number; strikes: number; /** 포격을 부를 수 있는 횟수 */ shells: number; ammo: number; bot: BotLevel;
  /** 분대마다 따로 정한 것. 없으면 기본 세 분대 */ squads?: TacSquad[]; /** 병사 체력과 다시 나오는 시간의 배율 */ hp?: number; wait?: number }
export interface TacSetup { /** 직접 정한 제한 시간(초) */ time?: number;
  kind: TacKind; seed: number; terrain: Terrain; place: string; prov: number;
  attacker: TSide; sides: [TacSideSetup, TacSideSetup]; trench: number; night: boolean;
  /** 전략 지도의 사단 번호. 바로 전투면 비어 있다. */ atk: number[]; def: number[]; op: 'battle' | 'raid' | 'ambush' | 'quick' | 'drill'; /** 봇이 걸어온 습격이나 매복 */ bot?: boolean;
}
export interface HumanResult { pid: string; side: TSide; kills: number; deaths: number; captures: number; quit: boolean; won: boolean }
export interface TacResult { winner: TSide; quit: boolean; losses: [number, number]; humans: HumanResult[] }

export type Cls = 'rifle' | 'mg' | 'at' | 'mortar';
export const CLASSES: Cls[] = ['rifle', 'mg', 'at', 'mortar'];
export interface Gun { name: string; mag: number; gap: number; spread: number; dmg: number; reload: number; range: number; special: 'grenade' | 'rocket' | 'mortar'; count: number; speed: number }
export const GUNS: Record<Cls, Gun> = {
  rifle: { name: '소총병', mag: 8, gap: 0.36, spread: 0.02, dmg: 58, reload: 1.9, range: 680, special: 'grenade', count: 3, speed: 1 },
  mg: { name: '기관총병', mag: 50, gap: 0.095, spread: 0.06, dmg: 27, reload: 3.8, range: 620, special: 'grenade', count: 1, speed: 0.86 },
  at: { name: '대전차병', mag: 20, gap: 0.13, spread: 0.055, dmg: 28, reload: 2, range: 460, special: 'rocket', count: 3, speed: 0.95 },
  mortar: { name: '박격포병', mag: 8, gap: 0.22, spread: 0.05, dmg: 34, reload: 1.6, range: 400, special: 'mortar', count: 6, speed: 0.9 },
};
/** 박격포가 닿는 가장 가까운 곳과 먼 곳. 바로 앞에는 못 쏜다. */
export const LOB: [number, number] = [130, 640];

export interface Wall { id: number; x: number; y: number; w: number; h: number; tall: boolean; kind: 'wall' | 'sandbag' | 'hedge' | 'log' | 'steel' | 'boat' | 'fort' | 'gate' | 'crate' | 'hay' | 'stone' | 'fence' | 'stall' | 'wreck' | 'gun' | /** 총알과 시야를 막는 높은 것 */ 'block'; hp: number; /** 생김새와 색 */ look?: Look; c?: number }
export type Look = 'engine' | 'wagon' | 'machine' | 'chimney' | 'container' | 'spire' | 'statue' | 'booth' | 'tower' | 'tent' | 'silo' | 'mill' | 'crane' | 'mine' | 'ruin' | 'column' | 'mast' | 'concrete' | 'light' | 'dish'
  | 'bench' | 'grave' | 'fountain' | 'planter' | 'block' | 'trough' | 'cut' | 'rubble' | 'slit' | 'stall' | 'sack' | 'barrel' | 'shell' | 'fruit' | 'fish' | 'car' | 'cart' | 'ore' | 'gun' | 'skiff';
/** 땅에 그려지기만 하는 것 */
export interface Prop extends Box { k: 'rail' | 'track' | 'platform' | 'pave' | 'slab' | 'disc' | 'flag' | 'dirt' | 'grass' | 'ground' | 'garden' | 'furrow' | 'mound' | 'pit' | 'scree' | 'deck' | 'bench' | 'altar' | 'desk' | 'maptable' | 'radio' | 'belt' | 'straw' | 'saw' | 'planks' | 'stump' | 'fire' | 'net' | 'sign' | 'bar'; c: number }
export interface Blob { id: number; x: number; y: number; r: number; kind: 'tree' | 'rock'; cr: number; /** 열매 나무 */ fruit?: boolean }
export interface Box { x: number; y: number; w: number; h: number }
export interface Pos { x: number; y: number }
/** owner -1은 주인 없는 거점. by는 지금 점령을 진행하는 편 */
export interface Zone { x: number; y: number; r: number; name: string; owner: TSide | -1; by: TSide; prog: number; spots: Pos[]; /** 어떤 장소인지 */ place?: PlaceId }
export interface Field {
  /** 바닥 그림, 세로로 난 길, 걸어서 건너는 개울, 멀리 보이는 높은 곳 */ props?: Prop[]; lanes?: Box[]; shallow?: Box[]; high?: { x: number; y: number; r: number }[];
  w: number; h: number; walls: Wall[]; blobs: Blob[]; trenches: Box[]; floors: (Box & { /** 바닥재 */ tone?: number })[]; farms: (Box & { a: number })[];
  craters: { x: number; y: number; r: number }[]; zones: Zone[]; road: Pos[]; water: Box | null; gate: Pos | null; cover: Pos[];
}

export interface Unit {
  id: number; side: TSide; squad: number; /** 봇일 때의 난이도 */ lv: BotLevel; cls: Cls; x: number; y: number; vx: number; vy: number; a: number;
  /** 조종하는 사람 번호. 봇은 -1 */ hu: number;
  hp: number; alive: boolean; respawn: number; mag: number; reload: number; cd: number; special: number; spCd: number; /** 박격포탄 보충까지 모은 시간 */ supply: number;
  supp: number; crouch: boolean; heat: number; lastHurt: number; lastShot: number; /** 편마다 언제까지 보이는지 */ seen: [number, number]; step: number;
  target: number; tTank: boolean; react: number; burst: number; pause: number; hold: number; think: number;
  path: Pos[]; repath: number; spot: number; flank: boolean; /** 가까운 엄폐물로 뛰는 중, 폭발을 피해 달아나는 중인 남은 시간 */ dash: number; flee: number; /** 물러나 회복하는 중이면 그만둘 시각 */ heal: number; /** 훈련용 허수아비 */ still?: boolean;
}
export interface Tank { id: number; side: TSide; truck: boolean; out: boolean; x: number; y: number; a: number; ta: number; hp: number; cd: number; mg: number; target: number; think: number; path: Pos[]; repath: number; seen: [number, number]; still?: boolean }
export interface Bullet { x: number; y: number; vx: number; vy: number; side: TSide; by: number; dmg: number; left: number; gone: number; skip: Set<number>; rocket: boolean }
export interface Nade { x: number; y: number; sx: number; sy: number; tx: number; ty: number; t: number; dur: number; side: TSide; by: number; /** 박격포탄 */ lob?: boolean }
export type Fx =
  | { k: 'flash'; x: number; y: number; a: number; t: number }
  | { k: 'boom'; x: number; y: number; r: number; t: number }
  | { k: 'dust'; x: number; y: number; t: number; c: string }
  | { k: 'smoke'; x: number; y: number; t: number; r: number };
export interface Incoming { x: number; y: number; t: number; n: number; side: TSide; /** 포병의 포격. 없으면 폭격기 */ gun?: boolean }
export interface Corpse { x: number; y: number; a: number; side: TSide; tank?: 1 | 2 }
export interface Input { mx: number; my: number; ax: number; ay: number; fire: boolean; sprint: boolean; crouch: boolean; reload: boolean; special: boolean; strike: boolean; shell: boolean }
export const IDLE: Input = { mx: 0, my: 0, ax: 0, ay: 0, fire: false, sprint: false, crouch: false, reload: false, special: false, strike: false, shell: false };
export type SquadOrder = { k: 'auto' } | { k: 'follow' } | { k: 'go'; x: number; y: number };
export interface Human { pid: string; name: string; side: TSide; rank: number; unit: number; cls: Cls; order: SquadOrder; inp: Input; kills: number; deaths: number; captures: number; quit: boolean; hit: number; /** 들어온 시각 */ since: number }
/** 화면과 소리가 가져다 쓰는 사건. hu가 있으면 그 사람에게만, msg는 편마다 다른 문장 */
export interface Ev { k: 'shot' | 'boom' | 'hit' | 'hurt' | 'kill' | 'cap' | 'dead' | 'reload' | 'cannon'; x: number; y: number; msg?: [string, string]; cls?: Cls; hu?: number }
