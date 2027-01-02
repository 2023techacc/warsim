export type Pt = [number, number];
/** 나라 번호 */
export type Side = number;
export type ModeId = 'classic' | 'tri' | 'alliance' | 'civil' | 'invasion' | 'custom';
export type ShapeId = 'continent' | 'highland' | 'isles' | 'lake' | 'steppe' | 'forest' | 'metro' | 'isthmus' | 'channel' | 'diagonal' | 'fjord' | 'pocket' | 'island' | 'horseshoe' | 'peninsula' | 'plateau' | 'wild' | 'giant' | 'wild3' | 'twoisles' | 'wild4' | 'tri' | 'tribay' | 'quad' | 'quadsea';
export type CorpsNo = 0 | 1;
/** 0 쉬움, 1 보통, 2 어려움, 3 최강 */
export type BotLevel = 0 | 1 | 2 | 3;
/** -1이면 윗단계를 따른다. */
export type LevelPick = BotLevel | -1;
export type Terrain = 'plain' | 'forest' | 'hill' | 'city';

export interface Province {
  id: number; x: number; y: number; c: number; r: number; name: string;
  terrain: Terrain; vp: number; adj: number[]; /** adj 가운데 해협 건너편 */ sea: number[]; home: Side; capital: boolean;
}
/** 직접 짠 나라 구성. 도시 번호는 지역 번호 순서 */
/** 무작위 지도의 크기: 작게, 보통, 크게, 아주 크게 */
export type MapSize = 0 | 1 | 2 | 3;
export interface World {
  /** 도시마다 주인 */ own: Side[]; /** 나라마다 수도(도시 번호). 길이가 곧 나라 수 */ cap: number[];
  /** 만든 동맹 수. 0이면 서로 모두 적 */ ally: number; /** 나라마다 든 동맹. 혼자면 -1 */ team: number[];
}
/** 시드만 있으면 다시 만들 수 있어서 저장하지 않는다. */
export interface WorldMap {
  seed: number; shape: ShapeId; /** 보통이 아닐 때만 있다. */ size?: MapSize; w: number; h: number; provs: Province[]; shapes: Pt[][];
  borders: { a: number; b: number; line: Pt[] }[];
  /** 직접 짠 나라 구성 */ world?: World; /** 수도와 끊긴 땅이 있는 채로 시작하는지 */ split?: boolean;
}

export type Level = 'S' | 'C' | 'D';
/** 자리 하나. 사람이든 봇이든 같은 자리에 앉고 같은 명령만 쓸 수 있다. */
export interface Seat {
  id: number; side: Side; level: Level; idx: number;
  name: string; aggr: number; loyal: number; skill: number; human: boolean;
}
export interface DivOrder { kind: 'attack' | 'hold'; target: number; since: number }
/** 보병, 기갑, 포병사단 */
export type DivKind = 'inf' | 'armor' | 'art';
export interface Div {
  /** 세부 설정으로 바꾼 공격력과 방어력 배율 */ ak?: number; dk?: number;
  /** 최강 사단장이 정해 둔 움직임. lock 시각까지 lockTo로 간다. */ lock?: number; lockTo?: number;
  id: number; side: Side; corps: CorpsNo; num: number; kind: DivKind; /** 편제 번호 */ tpl?: number; seat: number;
  loc: number; men: number; tanks: number; guns: number; org: number; dig: number;
  supplied: boolean; outH: number; cutUntil: number;
  moveTo: number; prog: number; path: number[];
  order: DivOrder | null; excuse: string; pressedUntil: number;
  alive: boolean; rebuildAt: number; lastFight: number; lastAttack: number; /** 마지막으로 밀려난 시각과 그때 버린 지역 */ fled?: number; fledFrom?: number;
  /** 포격 중인 이웃 지역. man이면 사람이 정한 표적이라 봇이 바꾸지 않는다. */ gun?: { to: number; man: boolean } | null; /** 다음에 쏠 수 있는 시각 */ gunAt?: number; /** 포격당했다는 보고를 다시 할 시각 */ hitAt?: number; /** 이때까지는 봇이 습격하지 않는다. */ raidRest?: number;
}
/** 봇 사단이 벌이는 습격이나 매복. 사람이 막으러 나갈 수 있게 at까지 기다린다. */
export interface Raid { op: 'raid' | 'ambush'; by: number; to: number; at: number }
export interface Objective { target: number; stance: 'attack' | 'defend' }
/** 어려움 봇의 작전 */
export type OpKind = 'break' | 'pincer' | 'feint' | 'landing' | 'capital' | 'counter';
export interface Wing { divs: number[]; /** 차례로 차지할 지역 */ path: number[]; /** 미끼 */ bait?: boolean }
export interface WarPlan { k: OpKind; aim: number; /** 양동의 거짓 목표 */ fake: number; /** 가둘 적이 있는 지역 */ bag: number[]; wings: Wing[]; /** 공격 개시 시각 */ go: number; until: number; on: boolean }
/** 동맹끼리의 부탁. on이면 받아들여 corps 군단이 가고 있다. until은 답을 기다리거나 돕는 기한 */
export interface Pact { id: number; by: Side; to: Side; prov: number; kind: 'attack' | 'defend'; at: number; until: number; on: boolean; corps: CorpsNo | -1 }
export interface SideState {
  /** 동맹마다 다시 부탁할 수 있는 시각, 고마움이 남은 시각 */ askAt?: Record<number, number>; thanks?: Record<number, number>; /** 생산의 일부를 받는 동맹 */ aid?: Side; /** 봇이 다시 부탁할 시각 */ begAt?: number;
  /** 봇이 다음 습격이나 매복을 벌일 시각 */ nextRaid?: number;
  op?: WarPlan | null; lastOp?: OpKind; /** 지금까지 쓴 작전 */ ops?: OpKind[];
  prod: [number, number, number]; stock: [number, number, number];
  prio: CorpsNo | null; air: number; airAt: number;
  obj: [Objective | null, Objective | null];
  plan: [{ target: number; until: number } | null, { target: number; until: number } | null];
}
export interface Battle {
  prov: number; atkSide: Side; atk: number[]; def: number[]; since: number; ratio: number;
}
export interface LogItem {
  id: number; h: number; side: Side | -1; kind: 'radio' | 'front' | 'order' | 'career' | 'chat' | 'ally';
  from: string; text: string; corps: CorpsNo | -1; div: number; prov: number; /** 한 사람에게만 보이는 소식 */ to: string;
}
export interface Player {
  id: string; name: string; side: Side; seat: number; // -1이면 병사
  /** 병사와 사단장의 사단. 없으면 -1 */ div: number; merit: number; trust: number; rank: number;
  kills: number; deaths: number; battles: number; wins: number;
  raidAt: number; battleAt: number; offer: Level | null; judgedAt: number; /** 관전하는 사람. 나라도 자리도 없다(side는 -1). */ watch?: true;
}
/** 사단 하나의 대대 수 */
export interface Tpl { inf: number; arm: number; art: number }
/** 편제 하나와, 그 편제로 만들 사단 수 */
export interface Unit extends Tpl { n: number }
/** 지휘관 한 사람. 성격과 능력은 0~100이고 -1이면 무작위 */
export interface SeatRules { lv: LevelPick; aggr: number; loyal: number; skill: number }
/** men은 차례로 소총병, 기관총병, 대전차병, 박격포병 수. job은 0 알아서, 1 정면, 2 우회, 3 후방 */
export interface SquadRules { lv: LevelPick; men: [number, number, number, number]; job: number }
export interface PlatoonRules { lv: LevelPick; squads: SquadRules[] }
/** 세부 설정: 나라마다 다르게 정할 수 있는 것 */
export interface NationRules {
  army: Unit[];
  /** 생산력 % */ prod: number; /** 시작 재고 0 없음, 1 보통, 2 넉넉 */ stock: number; /** 폭격기 한도 */ air: number; /** 지휘관 능력 0 서투름, 1 보통, 2 정예 */ staff: number;
  /** 이 나라 봇의 난이도 */ bot: LevelPick;
  /** 모두 %. 공격력, 방어력, 이동 속도, 조직력 회복 속도 */ atk: number; def: number; speed: number; heal: number;
  /** 모두 %. 시작할 때의 조직력, 병력과 장비, 참호 */ org: number; fill: number; dig: number;
  /** 모두 %. 전투에서 병사 체력과 다시 나오는 데 걸리는 시간 */ hp: number; wait: number;
  /** 따로 정한 지휘관. 번호는 seatNo */ seats: Record<number, SeatRules>; /** 따로 짠 소대. 번호는 사단 차례 */ plats: Record<number, PlatoonRules>;
}
export interface Rules {
  days: number; nations: NationRules[];
  /** 습격과 매복 0 없음, 1 드물게, 2 보통, 3 자주 */ raids: number;
  /** 모두 %. 지도 포격의 세기, 직접 싸우는 전투의 예비대와 제한 시간 */ shell: number; men: number; time: number;
}
/** 통째로 JSON이라 그대로 저장하고 전송한다. */
/** 캠페인 지도 임무의 목표. take는 모두 점령, hold는 기한까지 지키기, link는 갇힌 사단까지 보급 잇기, cut은 적 보급을 하루 동안 끊거나 빼앗기 */
export interface Goal { t: 'take' | 'hold' | 'link' | 'cut'; provs: number[]; /** 구할 사단 */ divs?: number[]; /** 기한(시각) */ by: number; /** 지킬 곳을 빼앗긴 시각 */ lost?: number; /** 무너진 우리 사단 수 */ fell: number }
export interface State {
  pacts?: Pact[]; pactId?: number; /** 혼자 하는 전쟁에서 관전으로 바꿀 수 있는지 */ open?: true; goal?: Goal; /** 캠페인 임무 이름 */ camp?: string;
  v: 2; /** 상대 봇의 난이도 */ level: BotLevel; /** 사람이 있는 편 봇의 난이도. 없으면 보통 */ ally?: BotLevel; /** 지휘 훈련: hold는 봇 전원 정지, mine은 0번 나라 사단장만 움직임 */ lesson?: 'hold' | 'mine';
  /** 직접 정한 세부 설정. 없으면 기본값 */ rules?: Rules; /** 직접 짠 나라 구성 */ world?: World;
  seed: number; rng: number; hour: number; mode: ModeId; shape: ShapeId; /** 지도 크기. 없으면 보통 */ size?: MapSize;
  team: number[]; names: { name: string; short: string }[]; out: boolean[]; endHour: number;
  owner: Side[]; divs: Div[]; seats: Seat[]; sides: SideState[];
  battles: Battle[]; /** 다가오는 습격과 매복 */ raids?: Raid[]; /** 방금 쏜 포격. 화면에 그리는 데만 쓴다. */ shells?: { from: number; to: number; side: Side; h: number }[]; log: LogItem[]; logId: number;
  players: Player[]; /** 이긴 편(team). 무승부는 -1 */ winner: number | null; endReason: string;
}
export type Cmd =
  /** 동맹에게 부탁하기, 받은 부탁에 답하기(-1은 거절), 생산 나눠 보내기(-1은 멈춤) */
  | { t: 'ask'; to: Side; prov: number; kind: 'attack' | 'defend' }
  | { t: 'answer'; id: number; corps: CorpsNo | -1 }
  | { t: 'aid'; to: Side | -1 }
  | { t: 'prod'; prod: [number, number, number] }
  | { t: 'prio'; corps: CorpsNo | null }
  | { t: 'objective'; corps: CorpsNo; target: number; stance: 'attack' | 'defend' }
  | { t: 'air'; prov: number }
  | { t: 'askAir'; prov: number }
  | { t: 'fire'; div: number }
  | { t: 'press'; div: number }
  | { t: 'order'; div: number; kind: 'attack' | 'hold'; target: number }
  | { t: 'move'; div: number; target: number }
  | { t: 'halt'; div: number }
  /** 이웃 지역을 계속 포격하거나 그만둔다. */
  | { t: 'shell'; div: number; prov: number; on: boolean };
