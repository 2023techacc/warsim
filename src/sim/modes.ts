import type { BotLevel, ModeId, ShapeId } from './types';

export interface NationDef { name: string; short: string; divs: number }
export interface Mode {
  id: ModeId; name: string; desc: string; shapes: ShapeId[]; nations: NationDef[]; team: number[]; days: number;
  /** 수도 말고 도시에서도 보급이 나온다 */ cityBase?: boolean;
  /** 이 나라가 기한까지 버티면 이긴다 */ holdout?: number;
}
const VEL = { name: '벨로아 공화국', short: '벨로아' }, KAR = { name: '카르덴 제국', short: '카르덴' };
const NOR = { name: '노르센 왕국', short: '노르센' }, TAR = { name: '타리아 연맹', short: '타리아' };
const TWO: ShapeId[] = ['continent', 'highland', 'isles', 'lake', 'steppe', 'forest', 'metro', 'isthmus', 'channel', 'diagonal', 'fjord', 'pocket'];

// 침공: 좁은 길목이나 바다가 국경이면 막는 쪽이 너무 유리해서 뺀다.
export const MODES: Mode[] = [
  { id: 'classic', name: '기본전', desc: '두 나라가 같은 조건으로 맞붙습니다.', shapes: TWO, nations: [{ ...VEL, divs: 8 }, { ...KAR, divs: 8 }], team: [0, 1], days: 40 },
  { id: 'tri', name: '삼국 난전', desc: '세 나라가 서로 모두 적입니다. 둘이 싸우는 사이 빈틈을 노리십시오.', shapes: ['tri', 'tribay'], nations: [{ ...VEL, divs: 6 }, { ...KAR, divs: 6 }, { ...NOR, divs: 6 }], team: [0, 1, 2], days: 45 },
  { id: 'alliance', name: '동맹전', desc: '네 나라가 둘씩 편을 먹습니다. 동맹의 땅은 지나갈 수 있고 시야도 함께 씁니다.', shapes: ['quad', 'quadsea'], nations: [{ ...VEL, divs: 4 }, { ...KAR, divs: 4 }, { ...NOR, divs: 4 }, { ...TAR, divs: 4 }], team: [0, 1, 0, 1], days: 40 },
  { id: 'civil', name: '내전', desc: '한 나라가 조각조각 갈라졌습니다. 전선이 여러 곳이고, 비워 둔 땅에서는 봉기가 일어납니다.', shapes: TWO, nations: [{ name: '벨로아 정부군', short: '정부군', divs: 8 }, { name: '벨로아 혁명군', short: '혁명군', divs: 8 }], team: [0, 1], days: 35, cityBase: true },
  { id: 'invasion', name: '침공', desc: '카르덴이 압도적인 병력으로 쳐들어옵니다. 벨로아는 14일 동안 수도를 지키면 이깁니다.', shapes: TWO.filter((x) => !['isthmus', 'channel', 'fjord'].includes(x)), nations: [{ ...VEL, divs: 7 }, { ...KAR, divs: 9 }], team: [0, 1], days: 14, holdout: 0 },
];
export const modeOf = (id: ModeId) => MODES.find((m) => m.id === id) ?? MODES[0];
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
  tri: { name: '원형 대륙', desc: '세 나라가 가운데서 만남' },
  tribay: { name: '고리 대륙', desc: '가운데가 바다라 양옆 이웃과만 맞닿음' },
  quad: { name: '십자 대륙', desc: '네 나라가 가운데서 만남' },
  quadsea: { name: '내해', desc: '가운데 바다를 둘러싼 네 나라' },
};
export const LEVELS: { id: BotLevel; name: string; desc: string }[] = [
  { id: 0, name: '쉬움', desc: '상대 봇이 늦게 쏘고 덜 맞히며, 작전도 굼뜹니다.' },
  { id: 1, name: '보통', desc: '우리 편 봇과 상대 봇의 실력이 같습니다.' },
  { id: 2, name: '어려움', desc: '상대 봇이 빠르고 정확하게 쏩니다. 전쟁에서는 포위, 양동, 상륙 같은 작전을 짭니다.' },
];
