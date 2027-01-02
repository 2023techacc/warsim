import type { Field, Pos } from './types';

/** 낮은 엄폐물이 총알을 막는 정도. 산울타리는 덜 막는다. */
export const stops = (kind: string) => (kind === 'hedge' ? 0.3 : 0.6);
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
