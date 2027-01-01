import type { Side, Terrain } from '../sim/types';

export interface TacSideSetup { label: string; tickets: number; skill: number; tanks: number; strikes: number; ammo: number }
export interface TacSetup {
  raid: boolean; seed: number; terrain: Terrain; place: string; prov: number;
  playerSide: Side; attacker: Side; sides: [TacSideSetup, TacSideSetup];
  trench: number; rank: number; night: boolean;
}
export interface TacResult { won: boolean; quit: boolean; kills: number; deaths: number; captures: number; losses: [number, number] }

export type Cls = 'rifle' | 'mg' | 'at';
export interface Gun { name: string; mag: number; gap: number; spread: number; dmg: number; reload: number; range: number; special: 'grenade' | 'rocket'; count: number; speed: number }
export const GUNS: Record<Cls, Gun> = {
  rifle: { name: '소총병', mag: 8, gap: 0.36, spread: 0.02, dmg: 58, reload: 1.9, range: 680, special: 'grenade', count: 3, speed: 1 },
  mg: { name: '기관총병', mag: 50, gap: 0.095, spread: 0.06, dmg: 27, reload: 3.8, range: 620, special: 'grenade', count: 1, speed: 0.86 },
  at: { name: '대전차병', mag: 20, gap: 0.13, spread: 0.055, dmg: 28, reload: 2, range: 460, special: 'rocket', count: 3, speed: 0.95 },
};

export interface Wall { x: number; y: number; w: number; h: number; tall: boolean; kind: 'wall' | 'sandbag' | 'hedge' | 'log' }
export interface Blob { x: number; y: number; r: number; kind: 'tree' | 'rock'; cr: number }
export interface Box { x: number; y: number; w: number; h: number }
export interface Zone { x: number; y: number; r: number; name: string; owner: Side; prog: number; spots: { x: number; y: number }[] }
export interface Field {
  w: number; h: number; walls: Wall[]; blobs: Blob[]; trenches: Box[]; floors: Box[]; farms: (Box & { a: number })[];
  craters: { x: number; y: number; r: number }[]; zones: Zone[]; road: { x: number; y: number }[];
}

export interface Unit {
  id: number; side: Side; squad: number; cls: Cls; x: number; y: number; vx: number; vy: number; a: number;
  hp: number; alive: boolean; respawn: number; mag: number; reload: number; cd: number; special: number; spCd: number;
  supp: number; crouch: boolean; heat: number; lastHurt: number; lastShot: number; seen: number; step: number; prot: number;
  // 봇의 판단
  target: number; tTank: boolean; react: number; burst: number; pause: number; hold: number; think: number;
  goal: { x: number; y: number } | null; path: { x: number; y: number }[]; repath: number; spot: number; flank: boolean;
}
export interface Tank { id: number; side: Side; x: number; y: number; a: number; ta: number; hp: number; cd: number; mg: number; target: number; think: number; path: { x: number; y: number }[]; repath: number; seen: number }
export interface Bullet { x: number; y: number; vx: number; vy: number; side: Side; by: number; dmg: number; left: number; gone: number; skip: Set<number>; rocket: boolean }
export interface Nade { x: number; y: number; sx: number; sy: number; tx: number; ty: number; t: number; dur: number; side: Side; by: number }
export type Fx =
  | { k: 'flash'; x: number; y: number; a: number; t: number }
  | { k: 'boom'; x: number; y: number; r: number; t: number }
  | { k: 'dust'; x: number; y: number; t: number; c: string }
  | { k: 'smoke'; x: number; y: number; t: number; r: number };
export interface Incoming { x: number; y: number; t: number; n: number; side: Side }
export interface Input { mx: number; my: number; ax: number; ay: number; fire: boolean; sprint: boolean; crouch: boolean; reload: boolean; special: boolean; strike: boolean }
export type SquadOrder = { k: 'auto' } | { k: 'follow' } | { k: 'go'; x: number; y: number };
/** 화면과 소리가 가져다 쓰는 사건 */
export type Ev = { k: 'shot' | 'boom' | 'hit' | 'hurt' | 'kill' | 'cap' | 'dead' | 'reload' | 'cannon'; x: number; y: number; text?: string; side?: Side; cls?: Cls; mine?: boolean };
