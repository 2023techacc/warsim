import type { BotLevel, MapSize, ModeId, ShapeId, World } from './types';
import { teamsOf } from './world';

export interface NationDef { name: string; short: string; divs: number }
export interface Mode {
  id: ModeId; name: string; desc: string; shapes: ShapeId[]; nations: NationDef[]; team: number[]; days: number;
  /** 수도 말고 도시에서도 보급이 나온다 */ cityBase?: boolean;
  /** 이 나라가 기한까지 버티면 이긴다 */ holdout?: number;
}
const VEL = { name: '벨로아 공화국', short: '벨로아' }, KAR = { name: '카르덴 제국', short: '카르덴' };
const NOR = { name: '노르센 왕국', short: '노르센' }, TAR = { name: '타리아 연맹', short: '타리아' };
const TWO: ShapeId[] = ['continent', 'highland', 'isles', 'lake', 'steppe', 'forest', 'metro', 'isthmus', 'channel', 'diagonal', 'fjord', 'pocket'];
/** 나라마다 조건이 다른 지도 */
export const ODD: ShapeId[] = ['island', 'horseshoe', 'peninsula', 'plateau', 'giant', 'twoisles', 'wild', 'wild3', 'wild4'];
const ODD2: ShapeId[] = ['island', 'horseshoe', 'peninsula', 'plateau', 'wild'];
export const NATIONS = [VEL, KAR, NOR, TAR, { name: '솔렌 대공국', short: '솔렌' }, { name: '드라벤 연방', short: '드라벤' }];

// 침공: 좁은 길목이나 바다가 국경이면 막는 쪽이 너무 유리해서 뺀다.
export const MODES: Mode[] = [
  { id: 'classic', name: '기본전', desc: '두 나라가 같은 조건으로 맞붙습니다.', shapes: [...TWO, ...ODD2], nations: [{ ...VEL, divs: 8 }, { ...KAR, divs: 8 }], team: [0, 1], days: 40 },
  { id: 'tri', name: '삼국 난전', desc: '세 나라가 서로 모두 적입니다. 둘이 싸우는 사이 빈틈을 노리십시오.', shapes: ['tri', 'tribay', 'giant', 'wild3'], nations: [{ ...VEL, divs: 6 }, { ...KAR, divs: 6 }, { ...NOR, divs: 6 }], team: [0, 1, 2], days: 45 },
  { id: 'alliance', name: '동맹전', desc: '네 나라가 둘씩 편을 먹습니다. 동맹의 땅은 지나갈 수 있고 시야도 함께 씁니다.', shapes: ['quad', 'quadsea', 'twoisles', 'wild4'], nations: [{ ...VEL, divs: 4 }, { ...KAR, divs: 4 }, { ...NOR, divs: 4 }, { ...TAR, divs: 4 }], team: [0, 1, 0, 1], days: 40 },
  { id: 'civil', name: '내전', desc: '한 나라가 조각조각 갈라졌습니다. 전선이 여러 곳이고, 비워 둔 땅에서는 봉기가 일어납니다.', shapes: [...TWO, ...ODD2], nations: [{ name: '벨로아 정부군', short: '정부군', divs: 8 }, { name: '벨로아 혁명군', short: '혁명군', divs: 8 }], team: [0, 1], days: 35, cityBase: true },
  { id: 'invasion', name: '침공', desc: '카르덴이 압도적인 병력으로 쳐들어옵니다. 벨로아는 14일 동안 수도를 지키면 이깁니다.', shapes: [...TWO.filter((x) => !['isthmus', 'channel', 'fjord'].includes(x)), ...ODD2], nations: [{ ...VEL, divs: 7 }, { ...KAR, divs: 9 }], team: [0, 1], days: 14, holdout: 0 },
];
/** 지도 위에서 나라를 직접 나누는 모드. 나라와 편은 World가 정한다. */
export const CUSTOM: Mode = { id: 'custom', name: '직접 구성', desc: '도시마다 나라를 배정하고 수도를 정한 뒤, 모두 적으로 싸울지 동맹을 맺을지 고릅니다.', shapes: [...TWO, 'island', 'horseshoe', 'peninsula', 'plateau', 'giant', 'twoisles', 'tri', 'tribay', 'quad', 'quadsea', 'wild'], nations: [{ ...VEL, divs: 8 }, { ...KAR, divs: 8 }], team: [0, 1], days: 40 };
export const modeOf = (id: ModeId) => (id === 'custom' ? CUSTOM : MODES.find((m) => m.id === id) ?? MODES[0]);
export interface SizeDef { name: string; /** 칸 수 */ cols: number; rows: number; /** 도시, 사단, 전쟁 기간을 보통의 몇 배로 할지 */ city: number; divs: number; days: number }
export const SIZES: SizeDef[] = [
  { name: '작게', cols: 9, rows: 6, city: 0.7, divs: 0.7, days: 0.75 },
  { name: '보통', cols: 12, rows: 7, city: 1, divs: 1, days: 1 },
  { name: '크게', cols: 16, rows: 9, city: 1.5, divs: 1.5, days: 1.25 },
  { name: '아주 크게', cols: 20, rows: 11, city: 2.2, divs: 2, days: 1.5 },
];
/** 크기를 고를 수 있는 지도 */
export const WILD: Partial<Record<ShapeId, number>> = { wild: 2, wild3: 3, wild4: 4 };
/** 무작위 지도가 아니면 언제나 보통이다. */
export const cleanSize = (v: unknown, shape: ShapeId): MapSize => (WILD[shape] && (v === 0 || v === 2 || v === 3) ? v : 1);
/** 직접 짠 구성과 지도 크기까지 반영한 모드. 사단은 도시가 많은 나라에 더 준다. */
export function modeWith(id: ModeId, w?: World | null, size: MapSize = 1): Mode {
  const m = modeOf(id), z = SIZES[size], own = id === 'custom' && w;
  if (!own && size === 1) return m;
  const n = own ? w.cap.length : 0, all = own ? [16, 18, 20, 22, 24][n - 2] : 0, days = Math.round((own ? [40, 45, 50, 50, 50][n - 2] : m.days) * (m.holdout !== undefined && size > 1 ? z.days ** 1.8 : z.days)); // 침공은 먼 길을 걸어야 하는 쪽에 시간을 더 준다
  const nations = own ? w.cap.map((_, i) => ({ ...NATIONS[i], divs: all * (0.4 / n + (0.6 * w.own.filter((o) => o === i).length) / w.own.length) })) : m.nations;
  return { ...m, ...(own ? { team: teamsOf(w) } : {}), desc: m.desc.replace('14일', `${days}일`), days, nations: nations.map((x) => ({ ...x, divs: Math.max(3, Math.min(size > 1 ? 20 : 12, Math.round(x.divs * z.divs))) })) };
}
export const SHAPES: Record<ShapeId, { name: string; desc: string }> = {
  continent: { name: '대륙', desc: '고른 지형' },
  highland: { name: '산맥', desc: '국경이 온통 산지라 길목이 중요' },
  isles: { name: '군도', desc: '해협을 건너는 상륙전' },
  lake: { name: '큰 호수', desc: '남북 두 갈래 전선' },
  steppe: { name: '대평원', desc: '넓고 트인 들판. 기갑이 내달리기 좋음' },
  forest: { name: '대삼림', desc: '숲이 빽빽해 전차가 힘을 못 씀' },
  metro: { name: '공업 지대', desc: '도시가 많아 시가전과 공성전이 잦음' },
  isthmus: { name: '지협', desc: '좁은 땅목 하나와 양옆 바닷길' },
  channel: { name: '해협', desc: '바다가 국경. 상륙하지 않으면 못 이김' },
  diagonal: { name: '비스듬한 국경', desc: '국경이 길고 수도가 전선에 가까움' },
  fjord: { name: '피오르', desc: '들쭉날쭉한 해안과 험한 산길' },
  pocket: { name: '소국', desc: '작고 빠른 전쟁' },
  island: { name: '섬나라', desc: '벨로아는 좁은 섬, 카르덴은 넓은 본토. 바다가 섬을 지켜 주지만 조금 불리함' },
  horseshoe: { name: '포위된 나라', desc: '벨로아를 카르덴이 말발굽처럼 둘러쌈. 벨로아는 안쪽이라 부대를 빨리 돌리지만 불리함' },
  peninsula: { name: '반도', desc: '벨로아는 반도. 잘록한 산길만 막으면 되지만 물러날 곳이 없음. 벨로아가 많이 불리함' },
  plateau: { name: '고원 왕국', desc: '산에 틀어박힌 벨로아와 넓은 평야의 카르덴. 벨로아가 많이 불리함' },
  giant: { name: '강대국과 두 이웃', desc: '가운데 카르덴이 가장 크지만 양쪽에서 협공당함. 작은 두 나라가 불리함' },
  twoisles: { name: '본토와 두 섬', desc: '벨로아와 노르센은 섬, 카르덴과 타리아는 본토. 배를 부리는 섬 쪽이 유리함' },
  wild: { name: '무작위', desc: '땅 모양, 산맥, 도시, 수도가 모두 무작위. 불공평할 수 있음' },
  wild3: { name: '무작위', desc: '땅 모양, 산맥, 도시, 수도가 모두 무작위. 불공평할 수 있음' },
  wild4: { name: '무작위', desc: '땅 모양, 산맥, 도시, 수도가 모두 무작위. 불공평할 수 있음' },
  tri: { name: '원형 대륙', desc: '세 나라가 가운데서 만남' },
  tribay: { name: '고리 대륙', desc: '가운데가 바다라 양옆 이웃과만 맞닿음' },
  quad: { name: '십자 대륙', desc: '네 나라가 가운데서 만남' },
  quadsea: { name: '내해', desc: '가운데 바다를 둘러싼 네 나라' },
};
export const LEVELS: { id: BotLevel; name: string; desc: string }[] = [
  { id: 0, name: '쉬움', desc: '늦게 쏘고 덜 맞히며, 숨거나 포격을 피하지 않습니다. 지휘도 굼뜹니다.' },
  { id: 1, name: '보통', desc: '적당히 쏘고 숨으며, 지휘관마다 성격대로 움직입니다.' },
  { id: 2, name: '어려움', desc: '빠르고 정확하게 쏘고, 엄폐와 포격 회피를 잘합니다. 전쟁에서는 포위, 양동, 상륙 같은 작전을 짭니다.' },
  { id: 3, name: '최강', desc: '공평함을 따지지 않고 할 수 있는 한 잘합니다. 달리는 적의 앞을 겨누고, 다치면 물러나 회복하며, 지휘관은 몇 수 앞을 내다보고 움직입니다.' },
];
