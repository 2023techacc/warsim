import type { TacKind, TacResult, TacSetup } from '../tac/types';
import { quickSetup, withQuick, baseQuick, type QuickRules } from './bridge';
import { capitalOf, divsOf, newPlayer, newState, takeSeat } from './engine';
import { makeMap } from './map';
import { modeOf } from './modes';
import { PLATOONS } from './platoon';
import { armyCount, baseRules, cleanLevel, cleanRules } from './rules';
import type { BotLevel, Goal, ModeId, Rules, ShapeId, State, Terrain, WorldMap } from './types';

/**
 * 캠페인 '벨로아 전기'. 이병으로 시작해 총사령관까지 오르는 열다섯 임무다.
 * 전투 임무는 바로 전투로, 지도 임무는 목표가 정해진 짧은 전쟁으로 돌아간다. 사람은 늘 0번 나라 벨로아다.
 */
export type Bonus =
  | { k: 'deaths' | 'kills' | 'fast' | 'losses'; n: number }
  | { k: 'day' | 'wins' | 'fell' | 'keep'; n: number };
interface Base { id: string; /** 몇 번째 임무인지. 같은 번호가 둘이면 갈림길 */ step: number; name: string; brief: string; /** 깬 뒤의 이야기 */ after: string; aim: string; bonus: [Bonus, Bonus]; /** 깨면 다음 임무에 생기는 이점 */ perk?: string }
export interface BattleMission extends Base { t: 'battle'; kind: TacKind; terrain: Terrain; atk: boolean; rank: number; seed: number; /** 지도 배경 */ shape: ShapeId; set(q: QuickRules, won: (id: string) => boolean): void }
export interface WarMission extends Base { t: 'war'; mode: ModeId; shape: ShapeId; seed: number; role: 'D' | 'C' | 'S'; days: number; rules(r: Rules, won: (id: string) => boolean): void; stage(S: State, M: WorldMap): { goal: Pick<Goal, 't' | 'provs' | 'divs'>; idx: number } }
export type Mission = BattleMission | WarMission;
export const PARTS = [
  { from: 1, name: '1부 국경의 병사', rank: '병사' }, { from: 5, name: '2부 사단장', rank: '사단장' },
  { from: 8, name: '3부 군단장', rank: '군단장' }, { from: 10, name: '4부 총사령관', rank: '총사령관' },
];
export const partOf = (step: number) => PARTS.filter((p) => p.from <= step).at(-1)!;

const gap = (M: WorldMap, a: number, b: number) => Math.hypot(M.provs[a].x - M.provs[b].x, M.provs[a].y - M.provs[b].y);
/** 그 나라 도시를 상대 땅에 가까운 차례로. 수도는 뺀다. */
function cities(S: State, M: WorldMap, side: number): number[] {
  const foe = M.provs.filter((p) => S.owner[p.id] !== side), near = (i: number) => Math.min(...foe.map((p) => gap(M, p.id, i)));
  return M.provs.filter((p) => S.owner[p.id] === side && p.vp && !p.capital).map((p) => p.id).sort((a, b) => near(a) - near(b) || a - b);
}
const closest = (S: State, M: WorldMap, at: number) => divsOf(S, 0).slice().sort((a, b) => gap(M, a.loc, at) - gap(M, b.loc, at) || a.id - b.id)[0];

export const MISSIONS: Mission[] = [
  {
    t: 'battle', id: 'dawn', step: 1, name: '새벽의 포성', kind: 'assault', terrain: 'plain', atk: false, rank: 0, seed: 11, shape: 'continent',
    brief: '선전 포고는 없었습니다. 동이 트기 전, 카르덴 제국군이 국경을 넘었습니다. 당신은 어제 배치된 이병입니다. 증원이 올 때까지 초소를 지켜야 합니다.',
    after: '날이 밝자 증원이 도착했습니다. 초소는 반쯤 무너졌지만 깃발은 그대로입니다. 당신은 일병이 되었습니다.',
    aim: '시간이 다 될 때까지 거점을 지키십시오.', bonus: [{ k: 'deaths', n: 2 }, { k: 'kills', n: 8 }],
    set(q) { q.sides[0].tickets = 44; q.sides[1].tickets = 34; q.sides[1].tanks = 0; q.sides[1].shells = 1; q.trench = 70; },
  },
  {
    t: 'battle', id: 'forest', step: 2, name: '숲길의 보급대', kind: 'ambush', terrain: 'forest', atk: true, rank: 1, seed: 12, shape: 'forest',
    brief: '초소는 지켰지만 전선은 밀렸습니다. 소대는 적 뒤편 숲에 남겨졌습니다. 마침 적 보급 차량이 이 길을 지납니다. 빈손으로 돌아갈 수는 없습니다.',
    after: '불타는 차량 너머로 아군 전선이 보입니다. 소대는 사흘을 걸어 부대로 돌아왔습니다.',
    aim: '보급 차량 다섯 대 중 세 대를 부수십시오.', bonus: [{ k: 'deaths', n: 2 }, { k: 'losses', n: 14 }],
    set(q) { q.sides[0].tickets = 12; },
  },
  {
    t: 'battle', id: 'depot', step: 3, name: '탄약고의 불꽃', kind: 'raid', terrain: 'hill', atk: true, rank: 2, seed: 13, shape: 'highland',
    brief: '적 포병이 회색 고지에서 아군을 두들기고 있습니다. 고지를 치기 전에 탄약고를 없애면 포가 조용해집니다. 밤에 소수만 움직입니다.',
    after: '탄약고가 새벽까지 탔습니다. 다음 날 아침, 회색 고지의 포는 한 발도 쏘지 못했습니다.',
    aim: '제한 시간 안에 탄약고를 점령하십시오.', bonus: [{ k: 'deaths', n: 1 }, { k: 'fast', n: 75 }], perk: '회색 고지의 적이 포격을 못 합니다',
    set(q) { q.sides[0].tickets = 13; },
  },
  {
    t: 'battle', id: 'bridge', step: 3, name: '다리목 쟁탈', kind: 'control', terrain: 'city', atk: true, rank: 2, seed: 14, shape: 'lake',
    brief: '회색 고지로 전차를 올리려면 다리목 마을을 지나야 합니다. 적도 같은 생각으로 마을에 들어섰습니다. 먼저 자리를 잡는 쪽이 이깁니다.',
    after: '다리를 건너는 전차 소리가 밤새 이어졌습니다. 고지로 가는 길이 열렸습니다.',
    aim: '더 많은 거점을 차지해 적 병력을 먼저 바닥내십시오.', bonus: [{ k: 'kills', n: 10 }, { k: 'losses', n: 45 }], perk: '회색 고지에 아군 전차가 두 대 더 옵니다',
    set() { /* 대등한 싸움 */ },
  },
  {
    t: 'battle', id: 'grey', step: 4, name: '회색 고지', kind: 'assault', terrain: 'hill', atk: true, rank: 4, seed: 15, shape: 'highland',
    brief: '당신은 이제 하사입니다. 분대가 당신의 말을 따릅니다. 회색 고지를 되찾으면 적의 첫 공세는 끝납니다. 오늘 안에 꼭대기에 깃발을 꽂으십시오.',
    after: '꼭대기에서 내려다보니 적이 물러나고 있었습니다. 대대장이 당신의 이름을 적어 갔습니다.',
    aim: '거점 세 곳을 차례로 점령하십시오.', bonus: [{ k: 'fast', n: 180 }, { k: 'kills', n: 12 }],
    set(q, won) { q.time = 300; q.sides[0].tickets = 50; if (won('depot')) q.sides[1].shells = 0; if (won('bridge')) q.sides[0].tanks += 2; },
  },
  {
    t: 'war', id: 'city', step: 5, name: '물러설 수 없는 도시', mode: 'classic', shape: 'highland', seed: 21, role: 'D', days: 7,
    brief: '고지를 되찾은 공으로 당신은 무너진 사단을 물려받았습니다. 적의 다음 목표는 국경 도시입니다. 이 도시를 잃으면 수도까지 막을 곳이 없습니다.',
    after: '적은 도시를 눈앞에 두고 돌아섰습니다. 이제 사단의 누구도 당신의 나이를 묻지 않습니다.',
    aim: '7일 동안 표시된 도시를 지키십시오. 빼앗기면 하루 안에 되찾아야 합니다.', bonus: [{ k: 'wins', n: 2 }, { k: 'fell', n: 0 }],
    rules(r) { r.nations[0].def = 110; },
    stage(S, M) { const c = cities(S, M, 0)[0], d = closest(S, M, c); d.loc = c; d.dig = 0.8; return { goal: { t: 'hold', provs: [c] }, idx: d.num - 1 }; },
  },
  {
    t: 'battle', id: 'shore', step: 6, name: '푸른 해안', kind: 'landing', terrain: 'plain', atk: true, rank: 5, seed: 16, shape: 'isles',
    brief: '이번에는 우리가 갑니다. 적이 비워 둔 해안에 사단을 내립니다. 비워 뒀다는 정보가 맞는다면 말입니다. 당신은 첫 번째 배에 탔습니다.',
    after: '해변은 비어 있지 않았습니다. 그래도 저녁에는 아군의 배가 줄지어 들어왔습니다.',
    aim: '해변을 건너 적 진지를 모두 점령하십시오.', bonus: [{ k: 'deaths', n: 3 }, { k: 'losses', n: 60 }],
    set(q) { q.sides[0].tickets += 14; q.sides[0].shells = 4; },
  },
  {
    t: 'battle', id: 'fort', step: 7, name: '철문 요새', kind: 'siege', terrain: 'city', atk: true, rank: 5, seed: 17, shape: 'metro',
    brief: '해안에서 내륙으로 가는 길을 철문 요새가 막고 있습니다. 정면으로 부수면 적은 한동안 일어서지 못합니다. 대가는 클 것입니다.',
    after: '철문이 무너지는 소리가 이웃 도시까지 들렸습니다. 적은 이 병력을 다시 채우지 못할 것입니다.',
    aim: '성벽을 부수고 사령부를 점령하십시오.', bonus: [{ k: 'kills', n: 14 }, { k: 'fast', n: 200 }], perk: '다음 지도 임무의 적 사단이 하나 줄어듭니다',
    set(q) { q.time = 340; q.sides[0].tickets += 8; q.sides[0].tanks = 2; },
  },
  {
    t: 'battle', id: 'night', step: 7, name: '등불 작전', kind: 'raid', terrain: 'forest', atk: false, rank: 5, seed: 18, shape: 'forest',
    brief: '요새를 돌아 숲길로 갑니다. 포와 탄약을 먼저 옮겨야 하는데, 적이 눈치를 챘습니다. 오늘 밤 습격대가 옵니다. 등불을 끄고 기다리십시오.',
    after: '등불이 다시 켜졌습니다. 포와 탄약은 하나도 빠짐없이 숲을 지났습니다.',
    aim: '밤새 탄약고를 지키십시오.', bonus: [{ k: 'deaths', n: 1 }, { k: 'kills', n: 7 }], perk: '다음 지도 임무에서 아군이 가득 찬 상태로 시작합니다',
    set(q) { q.sides[0].tickets = 12; q.sides[1].tickets = 10; },
  },
  {
    t: 'war', id: 'pocket', step: 8, name: '고립된 전우들', mode: 'classic', shape: 'steppe', seed: 22, role: 'C', days: 4,
    brief: '너무 빨리 나아간 두 사단이 적진 한가운데에 갇혔습니다. 탄약은 며칠 치뿐입니다. 군단장이 된 당신의 첫 임무는 길을 뚫어 그들을 데려오는 것입니다.',
    after: '수염이 자란 병사들이 걸어 나왔습니다. 그들은 당신의 군단에 남기로 했습니다.',
    aim: '4일 안에 갇힌 사단까지 보급로를 이으십시오. 모두 잃으면 실패합니다.', bonus: [{ k: 'day', n: 3 }, { k: 'fell', n: 0 }],
    rules(r, won) { r.nations[0].army[0].n += 2; r.nations[1].army[0].n += 4; if (won('fort')) r.nations[1].army[0].n--; if (won('night')) Object.assign(r.nations[0], { fill: 130, org: 100 }); },
    stage(S, M) {
      // 적진으로 네 칸 들어간 곳에 땅 두 곳과 사단 둘을 떼어 놓고, 그 앞을 적이 막아선다.
      const far = M.provs.map((p): number => (S.owner[p.id] === 0 ? 0 : 99));
      for (let k = 0; k < 9; k++) for (const p of M.provs) for (const n of p.adj) far[p.id] = Math.min(far[p.id], far[n] + 1);
      const deep = (q: number) => far[q] === 4 && !M.provs[q].vp, at = M.provs.filter((p) => deep(p.id) && p.adj.some(deep)).map((p) => p.id);
      const mid = M.provs.reduce((a, p) => a + p.y, 0) / M.provs.length, a = at.sort((x, y) => Math.abs(M.provs[x].y - mid) - Math.abs(M.provs[y].y - mid) || x - y)[0], b = M.provs[a].adj.filter(deep).sort((x, y) => x - y)[0];
      const lost = divsOf(S, 0).filter((d) => d.corps === 1 && d.kind === 'inf').slice(0, 2);
      for (const d of S.divs) if (d.side === 1 && (d.loc === a || d.loc === b)) d.loc = capitalOf(M, 1).id;
      const wall = M.provs.filter((p) => far[p.id] === 3 && (p.adj.includes(a) || p.adj.includes(b))).map((p) => p.id);
      S.divs.filter((d) => d.side === 1).sort((x, y) => Math.min(gap(M, x.loc, a), gap(M, x.loc, b)) - Math.min(gap(M, y.loc, a), gap(M, y.loc, b)) || x.id - y.id).slice(0, wall.length).forEach((d, i) => { d.loc = wall[i]; d.dig = 0.8; });
      lost.forEach((d, i) => { d.loc = [a, b][i]; d.dig = 1; d.org = 90; }); S.owner[a] = S.owner[b] = 0;
      return { goal: { t: 'link', provs: [a, b], divs: lost.map((d) => d.id) }, idx: 0 };
    },
  },
  {
    t: 'war', id: 'advance', step: 9, name: '두 도시', mode: 'classic', shape: 'continent', seed: 23, role: 'C', days: 16,
    brief: '이제 벨로아 땅에는 적이 없습니다. 총사령부는 겨울이 오기 전에 카르덴의 국경 도시 둘을 빼앗기로 했습니다. 당신의 군단이 앞장섭니다.',
    after: '두 도시에 벨로아의 깃발이 올랐습니다. 하지만 제국은 평화를 청하지 않았습니다.',
    aim: '16일 안에 표시된 두 도시를 모두 차지하십시오.', bonus: [{ k: 'day', n: 11 }, { k: 'fell', n: 1 }],
    rules(r) { r.nations[0].army[0].n += 1; },
    stage: (S, M) => ({ goal: { t: 'take', provs: cities(S, M, 1).slice(0, 2) }, idx: 0 }),
  },
  {
    t: 'war', id: 'capital', step: 10, name: '수도의 겨울', mode: 'classic', shape: 'plateau', seed: 24, role: 'S', days: 14,
    brief: '제국이 마지막 예비대까지 끌어모아 반격에 나섰습니다. 늙은 총사령관이 쓰러졌고, 내각은 당신을 불렀습니다. 첫눈이 쌓일 때까지 수도를 지키십시오.',
    after: '첫눈이 온 아침, 포성이 멎었습니다. 수도의 종이 울렸습니다. 이제 반격할 차례입니다.',
    aim: '14일 동안 수도를 지키십시오.', bonus: [{ k: 'fell', n: 1 }, { k: 'keep', n: 1 }],
    rules(r) { r.nations[1].army[0].n += 2; r.nations[0].dig = 100; r.nations[0].def = 110; },
    stage: (S, M) => ({ goal: { t: 'hold', provs: [capitalOf(M, 0).id] }, idx: 0 }),
  },
  {
    t: 'war', id: 'supply', step: 11, name: '얼어붙은 길', mode: 'classic', shape: 'fjord', seed: 26, role: 'S', days: 14,
    brief: '제국의 겨울 보급은 산길 하나에 매달려 있고, 그 길목을 요새가 지킵니다. 정면으로는 무너지지 않습니다. 둘레를 빼앗아 길을 끊으면 하루 만에 손을 들 것입니다.',
    after: '요새의 문이 안에서 열렸습니다. 총성은 없었습니다. 제국의 공장에는 석탄이 닿지 않습니다.',
    aim: '14일 안에 표시된 요새를 에워싸 하루 동안 보급을 끊으십시오. 빼앗아도 됩니다.', bonus: [{ k: 'day', n: 9 }, { k: 'fell', n: 0 }], perk: '마지막 공세에서 적의 생산이 반으로 줄어듭니다',
    rules(r) { r.nations[0].army[0].n += 1; r.nations[1].army[0].n += 2; r.nations[1].dig = 60; },
    stage(S, M) {
      const c = cities(S, M, 1)[0], ds = divsOf(S, 1).filter((d) => d.kind === 'inf').slice(-2);
      for (const d of ds) { d.loc = c; d.dig = 1; d.org = 100; d.men = Math.max(d.men, 95); }
      return { goal: { t: 'cut', provs: [c], divs: ds.map((d) => d.id) }, idx: 0 };
    },
  },
  {
    t: 'war', id: 'street', step: 11, name: '노르센의 부름', mode: 'alliance', shape: 'quadsea', seed: 27, role: 'S', days: 10,
    brief: '중립을 지키던 노르센 왕국으로 타리아군이 밀고 들어왔습니다. 타리아는 제국 편에 섰습니다. 노르센의 왕은 군단을 보내 달라고 했습니다. 이제 우리에게도 동맹이 생겼습니다.',
    after: '노르센의 왕이 항구에서 당신의 손을 잡았습니다. 봄이 오면 함께 나아가기로 했습니다.',
    aim: '10일 동안 표시된 노르센의 도시를 지키십시오. 빼앗기면 하루 안에 되찾아야 합니다.', bonus: [{ k: 'fell', n: 0 }, { k: 'keep', n: 1 }], perk: '마지막 공세에 노르센 사단이 둘 더 옵니다',
    rules(r) { r.nations[3].army[0].n += 1; r.nations[0].army[0].n += 1; r.nations[2].def = 125; r.nations[2].dig = 60; },
    stage(S, M) {
      const q = cities(S, M, 2)[0];
      // 시작하자마자 노르센이 도움을 청한다.
      S.pactId = 1; S.pacts = [{ id: 1, by: 2, to: 0, prov: q, kind: 'defend', at: 0, until: 24, on: false, corps: -1 }];
      return { goal: { t: 'hold', provs: [q] }, idx: 0 };
    },
  },
  {
    t: 'war', id: 'final', step: 12, name: '마지막 공세', mode: 'alliance', shape: 'quad', seed: 25, role: 'S', days: 30,
    brief: '봄이 왔습니다. 벨로아와 노르센이 한편, 카르덴과 타리아가 한편으로 한 대륙에서 맞섭니다. 카르덴의 수도에 깃발이 오르면 전쟁은 끝납니다.',
    after: '카르덴의 수도에서 종이 울렸습니다. 당신은 처음 지켰던 국경 초소를 찾아갔습니다. 그곳에는 이미 꽃이 피어 있었습니다.',
    aim: '30일 안에 카르덴의 수도를 점령하십시오.', bonus: [{ k: 'day', n: 20 }, { k: 'fell', n: 2 }],
    rules(r, won) { r.nations[1].army[0].n += 1; r.nations[1].dig = 60; for (const i of [0, 2]) r.nations[i].def = 106; if (won('supply')) for (const i of [1, 3]) r.nations[i].prod = 50; if (won('street')) r.nations[2].army[0].n += 2; },
    stage: (_, M) => ({ goal: { t: 'take', provs: [capitalOf(M, 1).id] }, idx: 0 }),
  },
];
export const missionOf = (id: string | undefined) => MISSIONS.find((m) => m.id === id);
export const LAST = MISSIONS.at(-1)!.step;

// ───────── 강화 ─────────
export const UPS = [
  { id: 'train', name: '체력 단련', battle: '병사 체력 +12%', war: '방어력 +6%' },
  { id: 'arms', name: '새 무기', battle: '봇 병사의 사격 실력 상승', war: '공격력 +6%' },
  { id: 'men', name: '보충병', battle: '예비대 +12%', war: '생산력 +20%' },
  { id: 'med', name: '위생대', battle: '재투입 시간 -15%', war: '조직력 회복 +15%' },
  { id: 'guns', name: '포병대', battle: '포격 +1회', war: '시작 병력과 장비 +10%' },
  { id: 'air', name: '비행대', battle: '폭격 +1회', war: '폭격기 한도 +1' },
] as const;
export type UpId = (typeof UPS)[number]['id'];
export const UP_MAX = 3;
/** 다음 단계 값. 1단계 1개, 2단계 2개, 3단계 3개 */
export const upCost = (lv: number) => lv + 1;
export interface Camp { lv: BotLevel; /** 임무마다 얻은 별. 차례로 완수, 추가 목표 둘 */ done: Record<string, [boolean, boolean, boolean]>; up: Record<UpId, number>; /** 소대 편성 */ plat: string; /** 잇달아 진 횟수 */ lost: Record<string, number> }
export const newCamp = (): Camp => ({ lv: 1, done: {}, up: { train: 0, arms: 0, men: 0, med: 0, guns: 0, air: 0 }, plat: 'std', lost: {} });
export const starsOf = (c: Camp, id: string) => (c.done[id] ?? []).filter(Boolean).length;
export const earned = (c: Camp) => MISSIONS.reduce((a, m) => a + starsOf(c, m.id), 0);
export const spent = (c: Camp) => UPS.reduce((a, u) => a + (c.up[u.id] * (c.up[u.id] + 1)) / 2, 0);
const won = (c: Camp) => (id: string) => !!c.done[id]?.[0];
/** 지금 할 차례인 번호. 다 깼으면 마지막보다 하나 크다. */
export function stepOf(c: Camp): number {
  for (let s = 1; s <= LAST; s++) if (!MISSIONS.some((m) => m.step === s && won(c)(m.id))) return s;
  return LAST + 1;
}
export const isOpen = (c: Camp, m: Mission) => m.step <= stepOf(c);
/** 이 임무에 걸려 있는 이점. 바로 앞 갈림길에서 얻는다. */
export const perksFor = (c: Camp, m: Mission) => MISSIONS.filter((x) => x.perk && x.step === m.step - 1 && won(c)(x.id)).map((x) => x.perk!);
export function buy(c: Camp, id: UpId): boolean {
  if (!Object.hasOwn(c.up, id) || c.up[id] >= UP_MAX || earned(c) - spent(c) < upCost(c.up[id])) return false;
  c.up[id]++; return true;
}
/** 저장된 값을 다듬는다. 번 것보다 많이 썼으면 강화를 비운다. */
export function cleanCamp(x: unknown): Camp {
  const c = newCamp(), o = (x && typeof x === 'object' ? x : {}) as Partial<Camp>, rec = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  c.lv = cleanLevel(o.lv);
  for (const m of MISSIONS) {
    const d = rec(o.done)[m.id], l = rec(o.lost)[m.id];
    if (Array.isArray(d) && d[0] === true) c.done[m.id] = [true, d[1] === true, d[2] === true];
    if (typeof l === 'number' && l > 0) c.lost[m.id] = Math.min(99, Math.floor(l));
  }
  for (const u of UPS) { const v = rec(o.up)[u.id]; if (Number.isInteger(v)) c.up[u.id] = Math.max(0, Math.min(UP_MAX, v as number)); }
  if (spent(c) > earned(c)) c.up = newCamp().up;
  if (PLATOONS.some((p) => p.id === o.plat)) c.plat = o.plat!;
  return c;
}

// ───────── 임무 만들기 ─────────
export function buildBattle(m: BattleMission, c: Camp, seed = m.seed): TacSetup {
  const a = m.atk ? 0 : 1, q = baseQuick(m.kind, a), u = c.up;
  m.set(q, won(c));
  const plat = PLATOONS.find((p) => p.id === c.plat);
  if (plat && plat.id !== 'std') q.sides[0].plat = { lv: -1, squads: structuredClone(plat.squads) };
  const t = withQuick(quickSetup(m.kind, m.terrain, a, seed, [1, c.lv]), q), me = t.sides[0], small = m.kind === 'raid' || m.kind === 'ambush';
  t.place = m.name; me.label = '우리 소대';
  me.hp = 1 + u.train * 0.12; me.skill = Math.min(1, me.skill + u.arms * 0.1); me.tickets = Math.round(me.tickets * (1 + u.men * 0.12)); me.wait = 1 - u.med * 0.15;
  if (!small) { me.shells = Math.min(9, me.shells + u.guns); me.strikes += u.air; }
  return t;
}
export function buildWar(m: WarMission, c: Camp, who?: { id: string; name: string }): { S: State; M: WorldMap } {
  const r = baseRules(m.mode), n = r.nations[0], u = c.up;
  r.days = m.days; m.rules(r, won(c));
  n.def += u.train * 6; n.atk += u.arms * 6; n.prod += u.men * 20; n.heal += u.med * 15; n.fill += u.guns * 10; n.air += u.air;
  // 지도에서는 봇의 실력만 낮춰서는 차이가 작아, 쉬움이면 우리 군을 조금 더 세게 한다.
  if (!c.lv) r.nations.forEach((x, i) => { if (modeOf(m.mode).team[i] === 0) { x.atk += 20; x.def += 20; } });
  const plat = PLATOONS.find((p) => p.id === c.plat);
  if (plat && plat.id !== 'std') for (let i = 0; i < armyCount(n); i++) n.plats[i] = { lv: -1, squads: structuredClone(plat.squads) };
  const M = makeMap(m.seed, m.shape), S = newState(M, m.seed, m.mode, c.lv, cleanRules(r, m.mode)), { goal, idx } = m.stage(S, M);
  S.goal = { ...goal, by: m.days * 24, fell: 0 }; S.camp = m.id; S.endHour = m.days * 24;
  if (who) { const p = newPlayer(who.id, who.name, 0); S.players.push(p); takeSeat(S, p, m.role, idx); }
  return { S, M };
}

// ───────── 채점 ─────────
export interface Score { id: string; won: boolean; stars: [boolean, boolean, boolean]; /** 이번에 새로 얻은 별 */ fresh: number }
export const bonusText = (b: Bonus): string => ({
  deaths: b.n ? `${b.n}번 넘게 쓰러지지 않기` : '한 번도 쓰러지지 않기', kills: `적 ${b.n}명 쓰러뜨리기`, fast: `${b.n}초 안에 이기기`, losses: `아군 손실 ${b.n}명 이하`,
  keep: b.n ? `끝날 때 빼앗긴 도시 ${b.n}곳 이하` : '끝날 때 우리 도시를 모두 지키고 있기', day: `${b.n}일 안에 끝내기`, wins: `직접 싸워 ${b.n}번 이기기`, fell: b.n ? `사단을 ${b.n}개 넘게 잃지 않기` : '사단을 하나도 잃지 않기',
})[b.k];
export function scoreBattle(m: BattleMission, r: TacResult, took: number): [boolean, boolean, boolean] {
  const h = r.humans[0], ok = r.winner === 0 && !r.quit && !!h && !h.quit;
  const f = (b: Bonus) => ok && (b.k === 'deaths' ? h.deaths <= b.n : b.k === 'kills' ? h.kills >= b.n : b.k === 'losses' ? r.losses[0] <= b.n : b.k === 'fast' ? took <= b.n : false);
  return [ok, f(m.bonus[0]), f(m.bonus[1])];
}
export function scoreWar(m: WarMission, S: State): [boolean, boolean, boolean] {
  const ok = S.winner === S.team[0], wins = S.players[0]?.wins ?? 0;
  const gone = makeMap(S.seed, S.shape).provs.filter((p) => p.vp && p.home === 0 && S.team[S.owner[p.id]] !== S.team[0]).length;
  const f = (b: Bonus) => ok && (b.k === 'day' ? S.hour <= b.n * 24 : b.k === 'wins' ? wins >= b.n : b.k === 'fell' ? S.goal!.fell <= b.n : b.k === 'keep' ? gone <= b.n : false);
  return [ok, f(m.bonus[0]), f(m.bonus[1])];
}
/** 결과를 기록한다. 별은 한 번 얻으면 사라지지 않는다. */
export function record(c: Camp, id: string, stars: Score['stars']): Score {
  const old = c.done[id] ?? [false, false, false];
  if (stars[0]) { c.done[id] = [true, old[1] || stars[1], old[2] || stars[2]]; delete c.lost[id]; } else c.lost[id] = (c.lost[id] ?? 0) + 1;
  return { id, won: stars[0], stars, fresh: stars.filter((x, i) => x && !old[i]).length };
}
