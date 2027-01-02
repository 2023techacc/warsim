import type { Field, Look, Pos, Wall } from './types';

/** 낮은 엄폐물이 총알을 막는 정도. 적지 않은 것은 0.6이다. */
const STOPS: Record<string, number> = { fence: 0.15, hedge: 0.3, stall: 0.35, hay: 0.5, stone: 0.7 };
export const stops = (kind: string) => STOPS[kind] ?? 0.6;
/** 서 있을 때와 숙였을 때 총알을 흘려보낼 확률 */
export const COVER = { trench: [0.5, 0.7], crater: [0.25, 0.5], open: [0, 0.22] } as const;
export const WALL_NAME: Record<Wall['kind'], string> = { wall: '건물 벽', sandbag: '모래주머니', hedge: '산울타리', log: '통나무', steel: '강철 장애물', boat: '상륙정', fort: '성벽', gate: '성문',
  crate: '나무 상자', hay: '건초 더미', stone: '돌담', fence: '나무 울타리', stall: '좌판', wreck: '부서진 차', gun: '야포', block: '높은 구조물' };
/** 같은 종류라도 생김새에 따라 부르는 이름 */
const LOOK_NAME: Partial<Record<Look, string>> = { bench: '돌 의자', grave: '묘비', fountain: '분수', planter: '화단', block: '콘크리트 턱', trough: '물통', cut: '돌덩이', rubble: '허물어진 벽', slit: '총안', sack: '자루 더미', barrel: '나무통', shell: '포탄 상자', fruit: '과일 상자', fish: '생선 상자', cart: '수레', ore: '광차', skiff: '고깃배' };
export const nameOfWall = (q: Pick<Wall, 'kind' | 'look'>) => (q.look && LOOK_NAME[q.look]) || WALL_NAME[q.kind];
/** 지금 서 있는 곳이 무엇이고 얼마나 막아 주는지. 전투 화면 아래에 보여 준다. */
export function shelter(f: Field, x: number, y: number, crouch: boolean): { name: string; note: string } {
  const dodge = (c: readonly [number, number]) => `총알 ${Math.round(c[crouch ? 1 : 0] * 100)}% 피함`;
  if (f.trenches.some((t) => x > t.x && x < t.x + t.w && y > t.y && y < t.y + t.h)) return { name: '참호 안', note: dodge(COVER.trench) };
  if (f.craters.some((c) => Math.hypot(x - c.x, y - c.y) < c.r)) return { name: '포탄 구덩이 안', note: dodge(COVER.crater) };
  let low: Wall | null = null, best = 26;
  for (const q of f.walls) {
    if (q.tall) continue;
    const d = Math.hypot(Math.max(q.x - x, 0, x - q.x - q.w), Math.max(q.y - y, 0, y - q.y - q.h));
    if (d < best) { best = d; low = q; }
  }
  if (low) return { name: `${nameOfWall(low)} 옆`, note: `건너편 총알 ${Math.round(stops(low.kind) * 100)}% 막음${crouch ? `, 숙여서 ${COVER.open[1] * 100}% 피함` : ''}` };
  if (f.floors.some((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h)) return { name: '건물 안', note: '벽이 총알을 막음' };
  if (!crouch && f.high?.some((q) => Math.hypot(x - q.x, y - q.y) < q.r)) return { name: '높은 곳', note: '적이 더 멀리서 보임' };
  return { name: crouch ? '숙임' : '엄폐 없음', note: crouch ? dodge(COVER.open) : '' };
}
/** 숙인 채 (x, y)에 있을 때 (tx, ty)에서 오는 총알을 피할 확률. 낮은 담은 적과 나 사이에 있어야 쓸모가 있다. */
export function guard(f: Field, x: number, y: number, tx: number, ty: number): number {
  let miss = 0.78;
  if (f.trenches.some((t) => x > t.x && x < t.x + t.w && y > t.y && y < t.y + t.h)) miss = 0.3;
  else if (f.craters.some((c) => Math.hypot(x - c.x, y - c.y) < c.r)) miss = 0.5;
  const d = Math.hypot(tx - x, ty - y) || 1, n = Math.min(4, Math.floor(d / 9));
  let wall = 0;
  for (const q of f.walls) {
    if (q.tall || q.x > x + 40 || q.x + q.w < x - 40 || q.y > y + 40 || q.y + q.h < y - 40) continue;
    for (let i = 1; i <= n; i++) {
      const px = x + ((tx - x) / d) * i * 9, py = y + ((ty - y) / d) * i * 9;
      if (px > q.x - 1 && px < q.x + q.w + 1 && py > q.y - 1 && py < q.y + q.h + 1) { wall = Math.max(wall, stops(q.kind)); break; }
    }
  }
  return 1 - miss * (1 - wall);
}
/** 전장에서 몸을 숨길 만한 자리 전부. 어느 쪽 적을 막아 주는지는 guard로 따진다. */
export function hidePoints(f: Field): Pos[] {
  const out: Pos[] = [], G = 17;
  for (const t of f.trenches) for (let y = t.y + 12; y < t.y + t.h; y += 30) out.push({ x: t.x + t.w / 2, y });
  for (const c of f.craters) out.push({ x: c.x, y: c.y });
  for (const q of f.walls) {
    if (q.tall) continue;
    const nx = Math.max(1, Math.round(q.w / 30)), ny = Math.max(1, Math.round(q.h / 30));
    if (q.w >= 20) for (let i = 0; i < nx; i++) { const x = q.x + (q.w * (i + 0.5)) / nx; out.push({ x, y: q.y - G }, { x, y: q.y + q.h + G }); }
    if (q.h >= 20) for (let i = 0; i < ny; i++) { const y = q.y + (q.h * (i + 0.5)) / ny; out.push({ x: q.x - G, y }, { x: q.x + q.w + G, y }); }
  }
  return out.filter((p) => p.x > 15 && p.y > 15 && p.x < f.w - 15 && p.y < f.h - 15
    && !f.walls.some((q) => p.x > q.x - (q.tall ? 10 : 2) && p.x < q.x + q.w + (q.tall ? 10 : 2) && p.y > q.y - (q.tall ? 10 : 2) && p.y < q.y + q.h + (q.tall ? 10 : 2))
    && !f.blobs.some((b) => Math.hypot(p.x - b.x, p.y - b.y) < b.r + 8));
}
