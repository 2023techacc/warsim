import { DIG_BONUS, DIG_HOURS, MAX_STACK, SHELL_GAP, SHELL_GUNS, TERRAIN_BONUS } from '../sim/engine';
import { HIGH } from '../tac/sim';
import { PLACES, type PlaceId } from '../tac/places';
import { COVER, WALL_NAME, stops } from '../tac/hide';
import { GUNS, KINDS, type Cls, type Field, type TacKind, type Tank } from '../tac/types';

/** 도감 한 칸. facts는 규칙에서 바로 가져온 수치라 규칙이 바뀌면 함께 바뀐다. */
export interface Entry { id: string; name: string; text: string; facts?: string }
export interface Group { name: string; list: Entry[] }
export type Page = 'field' | 'map' | 'word';
export const PAGES: [Page, string][] = [['field', '전장'], ['map', '지도'], ['word', '용어']];

const pct = (v: number) => `${Math.round(v * 100)}%`;
const block = (k: string) => `건너편에서 오는 총알을 ${pct(stops(k))} 막음`;
const dodge = (c: readonly [number, number]) => `총알을 ${pct(c[0])} 피함, 숙이면 ${pct(c[1])}`;
const gun = (c: Cls) => `탄창 ${GUNS[c].mag}발`;
const hold = (t: keyof typeof TERRAIN_BONUS) => (TERRAIN_BONUS[t] > 1 ? `방어 ${pct(TERRAIN_BONUS[t] - 1)} 더 강함` : '방어에 더해 주는 것 없음');
const WHAT: Record<TacKind, string> = {
  assault: '거점 세 곳을 앞에서부터 차례로 빼앗는 싸움입니다. 지키는 쪽은 시간이 다 될 때까지 버팁니다.',
  control: '세 거점을 동시에 다툽니다. 거점이 적은 쪽은 남은 병력이 계속 줄어듭니다.',
  siege: '바깥 진지를 빼앗은 뒤 성문이나 성벽을 부수고 들어가 사령부를 점령합니다.',
  landing: '바다에서 시작해 숨을 곳이 적은 해변을 가로질러 내륙으로 밀고 들어갑니다.',
  ambush: '숲에 숨어 있다가 길을 지나는 보급 차량을 부숩니다. 지키는 쪽은 차량을 무사히 보냅니다.',
  raid: '밤에 적은 인원으로 탄약고 하나를 노립니다. 어두워서 가까이 가야 적이 보입니다.',
};
const WHEN: Record<TacKind, string> = {
  assault: '참호를 판 적을 공격할 때', siege: '수도나 참호가 깊은 도시를 공격할 때', landing: '해협을 건너 공격할 때',
  control: '도시에서 싸우거나 준비 없이 마주쳤을 때', ambush: '자원하거나 적이 우리 보급대를 노릴 때', raid: '자원하거나 적이 밤에 습격해 올 때',
};

export const FIELD: Group[] = [
  { name: '몸을 숨기는 곳', list: [
    { id: 'trench', name: '참호', text: '땅을 길게 판 진한 갈색 도랑입니다. 가장자리에 흙이 쌓여 있고 바닥에 널빤지가 깔려 있습니다. 안에 들어가면 어느 쪽에서 쏴도 잘 안 맞습니다.', facts: dodge(COVER.trench) },
    { id: 'crater', name: '포탄 구덩이', text: '움푹 파인 갈색 구덩이입니다. 참호만은 못하지만 안에 들어가면 덜 맞습니다.', facts: dodge(COVER.crater) },
    { id: 'sandbag', name: WALL_NAME.sandbag, text: '거점 둘레에 쌓은 낮은 담입니다. 바짝 붙으면 내 총알은 넘어가고 적의 총알은 막힙니다. 적과 나 사이에 있어야 쓸모가 있습니다.', facts: block('sandbag') },
    { id: 'log', name: WALL_NAME.log, text: '숲에 흔한 낮은 엄폐물입니다. 쓰는 법은 모래주머니와 같습니다.', facts: block('log') },
    { id: 'hedge', name: WALL_NAME.hedge, text: '들판에 늘어선 초록 덤불입니다. 총알이 많이 뚫고 들어오니 급할 때만 쓰십시오.', facts: block('hedge') },
    { id: 'stone', name: '돌담과 돌', text: '돌담, 묘비, 돌 의자, 화단, 콘크리트 턱, 허물어진 벽처럼 돌로 된 낮은 것입니다. 낮은 엄폐물 가운데 가장 든든합니다.', facts: block('stone') },
    { id: 'crate', name: '상자와 통', text: '나무 상자, 포탄 상자, 자루, 나무통입니다. 작아서 한 명이 숨기에 알맞습니다.', facts: block('crate') },
    { id: 'wreck', name: '부서진 차와 수레', text: '길가에 버려진 차, 짐수레, 광차입니다. 길 위에서 거의 유일한 엄폐물입니다.', facts: block('wreck') },
    { id: 'gun', name: WALL_NAME.gun, text: '포 진지에 놓인 포입니다. 직접 쏠 수는 없고 뒤에 숨을 수 있습니다.', facts: block('gun') },
    { id: 'hay', name: WALL_NAME.hay, text: '농가와 목장의 둥근 짚 더미입니다. 모래주머니보다 조금 약합니다.', facts: block('hay') },
    { id: 'stall', name: WALL_NAME.stall, text: '시장의 천막 친 가게입니다. 숨을 수는 있지만 얇아서 많이 뚫립니다.', facts: block('stall') },
    { id: 'fence', name: WALL_NAME.fence, text: '말뚝과 널로 된 낮은 울타리입니다. 걸음이 느려지고 총알은 거의 못 막으니 여기서 멈추지 마십시오.', facts: block('fence') },
    { id: 'block', name: '높은 구조물', text: '화물 상자, 천막, 기관차, 기계, 안테나, 탑처럼 사람 키보다 높은 것입니다. 건물 벽처럼 넘겨 쏠 수 없으니 모퉁이에서 쏘십시오.', facts: '총알도 시야도 막음' },
    { id: 'steel', name: WALL_NAME.steel, text: '상륙전 해변에 박힌 쇠기둥입니다. 모래사장에서 몸을 숨길 몇 안 되는 곳입니다.', facts: block('steel') },
    { id: 'boat', name: WALL_NAME.boat, text: '물가에 닿은 배입니다. 낮은 담처럼 뒤에 숨을 수 있습니다.', facts: block('boat') },
    { id: 'rock', name: '바위', text: '총알을 모두 막습니다. 바짝 붙어 쏘면 내 총알은 넘어갑니다. 적이 어디 있는지는 바위 너머로도 보입니다.', facts: '총알을 모두 막음' },
    { id: 'tree', name: '나무', text: '가운데 줄기만 총알과 시야를 막습니다. 넓은 나뭇잎은 가려 보일 뿐 막아 주지 않습니다. 가까이 가면 잎이 비쳐 보입니다. 전차가 밀고 지나가면 쓰러집니다.', facts: '줄기만 막음' },
    { id: 'house', name: '건물', text: '벽이 총알과 시야를 모두 막습니다. 벽이 끊긴 곳이 문이나 포탄 구멍이라 그리로 드나들고 쏩니다.', facts: '벽은 총알도 시야도 막음' },
  ] },
  { name: '헷갈리기 쉬운 땅', list: [
    { id: 'high', name: '높은 곳', text: '언덕이나 등대 둘레처럼 밝은색으로 솟은 땅입니다. 위에 서 있으면 적이 더 멀리서부터 보입니다.', facts: `적을 알아보는 거리 ${pct(HIGH - 1)} 늘어남` },
    { id: 'shallow', name: '개울', text: '걸어서 건널 수 있지만 느려집니다. 다리 위로 지나면 느려지지 않는 대신 적도 그리로 몰립니다.', facts: '물속에서는 이동이 느려짐' },
    { id: 'scar', name: '폭발 자국', text: '폭발이 남긴 검은 그을음입니다. 포탄 구덩이와 비슷해 보여도 숨을 수 없습니다.', facts: '막아 주지 않음' },
    { id: 'sea', name: '바다', text: '상륙전에서 물에 들어가면 느려집니다. 숨을 곳도 없으니 빨리 벗어나십시오.', facts: '이동이 느려짐' },
  ] },
  { name: '장소', list: (Object.keys(PLACES) as PlaceId[]).map((k) => ({ id: `p-${k}`, name: PLACES[k].name, text: PLACES[k].desc })) },
  { name: '성', list: [
    { id: 'gate', name: WALL_NAME.gate, text: '나무로 된 큰 문입니다. 총으로는 부서지지 않고 수류탄, 로켓, 박격포, 포격, 전차포로 부숩니다.', facts: '폭발로만 부서짐' },
    { id: 'fort', name: WALL_NAME.fort, text: '공성전에서 길을 막는 두꺼운 벽입니다. 한 칸만 무너뜨려도 그리로 들어갈 수 있습니다.', facts: '폭발로만 부서짐' },
  ] },
  { name: '병과', list: [
    { id: 'rifle', name: GUNS.rifle.name, text: '한 발씩 정확하게 쏩니다. 멀리 있는 적에게 강합니다.', facts: `${gun('rifle')}, 수류탄 ${GUNS.rifle.count}발` },
    { id: 'mg', name: GUNS.mg.name, text: '총이 굵습니다. 쉬지 않고 쏴서 적이 고개를 못 들게 합니다. 걸음과 장전이 느립니다.', facts: `${gun('mg')}, 수류탄 ${GUNS.mg.count}발` },
    { id: 'at', name: GUNS.at.name, text: '등에 긴 통을 멨습니다. 로켓으로 전차와 성문을 부숩니다. 총은 가까운 거리에서만 쓸 만합니다.', facts: `${gun('at')}, 로켓 ${GUNS.at.count}발` },
    { id: 'mortar', name: GUNS.mortar.name, text: '등에 포신과 받침을 멨습니다. 벽 너머로 포탄을 떨어뜨리지만 바로 앞에는 못 쏩니다. 참호 안의 적에게는 약합니다. 포탄은 시간이 지나면 다시 찹니다.', facts: `${gun('mortar')}, 박격포탄 ${GUNS.mortar.count}발` },
  ] },
  { name: '차량', list: [
    { id: 'tank', name: '전차', text: '총알이 통하지 않습니다. 로켓이 가장 잘 듣고 수류탄과 포격도 조금 통합니다. 나무와 낮은 담을 밀고 지나갑니다.', facts: '총알이 통하지 않음' },
    { id: 'truck', name: '보급 차량', text: '게릴라 매복에서 길을 따라 지나갑니다. 다섯 대 가운데 세 대를 부수면 습격한 쪽이, 세 대가 빠져나가면 지키는 쪽이 이깁니다.', facts: '총알도 조금은 통함' },
  ] },
  { name: '화면의 표시', list: [
    { id: 'me', name: '나와 우리 분대', text: '노란 고리가 나, 노란 세모가 우리 분대원입니다. 이름이 뜬 병사는 함께 하는 사람입니다.' },
    { id: 'zone', name: '거점', text: '깃발이 꽂힌 점선 원입니다. 원 안에 우리 편이 적보다 많으면 점령이 진행되고, 두꺼운 테두리가 한 바퀴 차면 차지합니다. 깃발 색이 주인입니다.' },
    { id: 'incoming', name: '떨어지는 포격과 폭격', text: '주황 점선 원은 적의 것이니 바로 벗어나십시오. 노란 원은 우리 편이 부른 것입니다. 큰 원이 폭격, 작은 원이 포격입니다.' },
    { id: 'nade', name: '적 수류탄', text: '주황 고리가 떨리면 곧 터집니다. 멀리 달아나거나 벽 뒤로 피하십시오.' },
    { id: 'lob', name: '적 박격포탄', text: '주황 점선 원이 점점 좁아지면 그 자리에 떨어집니다. 참호 안에서는 훨씬 덜 다칩니다.' },
    { id: 'shots', name: '총알', text: '연노랑이 우리 편 총알, 주황이 적의 총알입니다. 총알이 가까이 스치면 조준이 흔들립니다.' },
  ] },
  { name: '전투 종류', list: (['assault', 'control', 'siege', 'landing', 'ambush', 'raid'] as TacKind[]).map((k) => ({ id: `k-${k}`, name: KINDS[k].name, text: WHAT[k], facts: WHEN[k] })) },
];

export const MAP: Group[] = [
  { name: '땅', list: [
    { id: 'plain', name: '평야', text: '밭이 드문드문 있는 땅입니다. 전차가 가장 강하고 가장 빨리 지나갑니다.', facts: hold('plain') },
    { id: 'forest', name: '숲', text: '나무가 빽빽한 땅입니다. 전차가 힘을 못 쓰고 지나는 데 오래 걸립니다.', facts: hold('forest') },
    { id: 'hill', name: '구릉', text: '갈색 언덕이 솟은 땅입니다. 지나는 데 가장 오래 걸립니다.', facts: hold('hill') },
    { id: 'city', name: '도시', text: '집이 모여 있고 이름 앞에 동그라미가 있습니다. 공장이 있고 도시 점수를 줍니다. 전차가 가장 약합니다.', facts: hold('city') },
    { id: 'capital', name: '수도', text: '이름 앞에 별이 있습니다. 보급이 여기서 나오고, 빼앗기면 그 나라는 항복합니다. 적 수도로 들어가는 데는 시간이 많이 걸립니다.', facts: hold('city') },
    { id: 'strait', name: '해협', text: '바다 위 흰 점선이 건널 수 있는 뱃길입니다. 건너가며 공격하면 약해지고 상륙전이 벌어집니다. 지도 포격은 닿지 않습니다.' },
  ] },
  { name: '사단', list: [
    { id: 'inf', name: '보병사단', text: '네모 안에 가위표가 있습니다. 병력이 많아 땅을 지키기 좋습니다. 오른쪽 숫자는 사단 번호입니다.' },
    { id: 'armor', name: '기갑사단', text: '네모 안에 타원이 있습니다. 전차가 많아 평야에서 공격이 강하고 빨리 움직입니다.' },
    { id: 'art', name: '포병사단', text: '네모 안에 검은 점이 있습니다. 포가 많아 이웃한 적을 포격합니다.' },
    { id: 'bars', name: '아래의 막대 두 개', text: '초록 막대가 조직력, 주황 막대가 병력입니다. 초록 막대가 바닥나면 공격을 멈추거나 물러납니다.' },
    { id: 'cut', name: '빨간 느낌표', text: '보급이 끊긴 사단입니다. 공격도 방어도 크게 약해지고 점점 줄어듭니다. 길을 다시 이어 주십시오.' },
    { id: 'mine', name: '노란 테두리', text: '내가 맡은 사단이나 지금 고른 사단입니다.' },
  ] },
  { name: '선과 표시', list: [
    { id: 'front', name: '전선', text: '두꺼운 빨간 선이 적과 맞닿은 곳입니다. 검은 선은 동맹처럼 싸우지 않는 나라와의 경계입니다.' },
    { id: 'march', name: '이동', text: '가는 검은 화살표입니다. 점선은 그다음에 갈 길입니다.' },
    { id: 'attack', name: '공격', text: '굵은 나라 색 화살표입니다. 적이 있는 지역으로 들어가는 중입니다.' },
    { id: 'battle', name: '교전', text: '가위표가 든 뾰족한 별입니다. 초록이면 우리가 우세, 빨강이면 밀리는 중, 노랑이면 팽팽합니다.' },
    { id: 'shelling', name: '포격', text: '포탄이 날아가 불꽃이 터지면 포격 중입니다. 참호와 조직력을 깎습니다.', facts: `포 ${SHELL_GUNS}문부터, ${SHELL_GAP}시간마다` },
    { id: 'goal', name: '군단 목표', text: '숫자가 적힌 깃발입니다. 숫자는 군단 번호이고, 노란 깃발은 공격, 흰 깃발은 방어입니다.' },
    { id: 'ally', name: '동맹의 깃발과 고리', text: '작은 깃발은 동맹 군단의 목표입니다. 동맹 색 고리는 함께 하기로 한 곳이고, 점선이면 아직 답을 기다리는 중입니다.' },
    { id: 'quest', name: '임무 목표', text: '노란 점선 테두리입니다. 캠페인에서 빼앗거나 지켜야 하는 곳입니다.' },
    { id: 'fog', name: '어두운 땅', text: '우리 땅이나 우리 사단과 맞닿지 않아 보이지 않는 곳입니다. 그곳의 적 사단은 지도에 나오지 않습니다.' },
  ] },
];

export const WORD: Group[] = [
  { name: '싸움', list: [
    { id: 'w-org', name: '조직력', text: '사단이 싸울 수 있는 상태입니다. 싸우면 줄고, 쉬면 다시 찹니다. 움직이는 동안에는 천천히 찹니다.' },
    { id: 'w-dig', name: '참호(지도)', text: `사단이 한곳에 머물면 저절로 깊어집니다. ${DIG_HOURS / 24}일이면 다 파고, 그러면 방어가 ${pct(DIG_BONUS)} 강해집니다. 움직이거나 공격하면 사라지고, 포격과 폭격을 맞으면 얕아집니다. 그곳에서 전투가 벌어지면 전장에도 참호가 나옵니다.` },
    { id: 'w-flank', name: '여러 방향 공격', text: '한 지역을 여러 지역에서 함께 치면 더 강해집니다.' },
    { id: 'w-stack', name: '한 곳에 모으기', text: `한 지역의 전투에서는 센 사단 ${MAX_STACK}개까지만 힘을 보탭니다.` },
    { id: 'w-tickets', name: '남은 병력', text: '전투 화면 위의 숫자입니다. 예비대와 지금 싸우는 병사를 합친 수이고, 0이 되면 집니다.' },
    { id: 'w-shell', name: '포격 요청', text: '상병부터 전투 중에 부를 수 있습니다. 싸우는 사단에 포가 많을수록 여러 번 부릅니다.' },
    { id: 'w-strike', name: '폭격 요청', text: '하사부터 전투 중에 부를 수 있습니다. 포격보다 강하지만 횟수가 적습니다.' },
  ] },
  { name: '보급과 생산', list: [
    { id: 'w-supply', name: '보급', text: '수도와 이어진 우리 땅에 닿습니다. 내전과 수도에서 떨어진 땅이 있는 전쟁에서는 도시에서도 나옵니다.' },
    { id: 'w-pocket', name: '포위', text: '보급이 끊기거나 물러날 곳이 없는 상태입니다. 하루 안에 버린 땅으로는 물러나지 못합니다. 이때 무너진 사단은 항복하고, 나흘 뒤 도시에서 다시 만들어집니다.' },
    { id: 'w-prod', name: '공장과 생산', text: '도시마다 공장이 있고 수도에 가장 많습니다. 병력, 전차, 포를 만들어 보급이 닿는 사단부터 채웁니다. 싸우는 중인 사단은 채우지 못합니다.' },
    { id: 'w-point', name: '도시 점수', text: '화면 위 나라 이름 옆의 숫자입니다. 정해진 날이 지나면 이 점수로 승패를 가립니다.' },
  ] },
  { name: '사람', list: [
    { id: 'w-merit', name: '공훈', text: '적을 쓰러뜨리거나 거점과 땅을 차지하면 쌓입니다. 모이면 계급이 오르고 더 높은 자리를 제안받습니다.' },
    { id: 'w-trust', name: '신임', text: '상관이 나를 믿는 정도입니다. 명령을 따르면 오르고 어기면 떨어집니다. 바닥나면 해임됩니다.' },
    { id: 'w-seat', name: '지휘관의 성격', text: '사단장마다 공격성, 충성심, 능력이 다릅니다. 충성심이 낮으면 명령을 미루거나 거부합니다.' },
  ] },
];
export const GROUPS: Record<Page, Group[]> = { field: FIELD, map: MAP, word: WORD };

/** 이 전장에 있는 것들의 도감 번호 */
export function inField(f: Field, tanks: Pick<Tank, 'truck' | 'hp'>[]): Set<string> {
  const s = new Set<string>([...f.walls.map((w) => (w.kind === 'wall' ? 'house' : w.kind)), ...f.blobs.map((b) => b.kind), ...tanks.filter((t) => t.hp > 0).map((t) => (t.truck ? 'truck' : 'tank'))]);
  if (f.trenches.length) s.add('trench');
  if (f.craters.length) s.add('crater');
  if (f.water) s.add('sea');
  if (f.shallow?.length) s.add('shallow');
  if (f.high?.length) s.add('high');
  for (const z of f.zones) if (z.place) s.add(`p-${z.place}`);
  return s;
}
