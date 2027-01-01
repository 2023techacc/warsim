const PAIRS: Record<string, [string, string]> = {
  을: ['을', '를'], 이: ['이', '가'], 은: ['은', '는'], 과: ['과', '와'], 으로: ['으로', '로'],
};
/** 받침에 맞는 조사를 붙인다. josa('크라스', '을') === '크라스를' */
export function josa(word: string, kind: keyof typeof PAIRS): string {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  const [withB, without] = PAIRS[kind];
  if (c < 0 || c > 11171) return word + without;
  const b = c % 28;
  return word + (b === 0 || (kind === '으로' && b === 8) ? without : withB);
}
export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const SIDE_NAME = ['벨로아 공화국', '카르덴 제국'] as const;
export const SIDE_SHORT = ['벨로아', '카르덴'] as const;
export const TERRAIN_NAME = { plain: '평야', forest: '숲', hill: '구릉', city: '도시' } as const;

export const PROV_NAMES = ['크라스', '오르벤', '탈리스', '베른하임', '노바크', '살루', '그라드', '에스텔', '모르간', '리벤', '카스트', '두브로', '필로젠', '아르벤', '바르넨', '솔트', '하이델', '로잔트', '미르고', '젤린', '브레단', '코르보', '안델', '우스테', '발렌', '티사', '그로덴', '페르카', '니에브', '라도스', '엘름', '토르가', '시벨', '오스렌', '가엘', '룬데크', '마레크', '빌네', '칸테', '스타브', '헬마', '두나', '라이텐', '보스크', '이젤', '크노르', '파블로', '세론', '와르텐', '유라', '자모스', '첼름', '프리드', '홀름', '벨자', '디에트'];
export const CMD_NAMES = [
  ['앙리 모레', '쥘 카스텔', '마르셀 뒤랑', '루시 베르나', '클레어 포셰', '에밀 가르니에', '폴 르네', '시몬 오베르', '아나 드보아', '레옹 마르탱', '비비안 로슈', '가스통 피카르', '조르주 벨랑', '엘렌 샤르'],
  ['오토 브란트', '에리히 폴크', '게르다 슈타인', '루트비히 하제', '카를 베커', '잉그리트 로트', '빌헬름 크루거', '마르타 노이만', '프리츠 하인', '한스 켈러', '에바 린데', '디터 바움', '요제프 아들러', '헬가 포크트'],
] as const;
