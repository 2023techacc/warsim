/** 시드 난수. 상태를 숫자 하나로 들고 있어 저장과 재현이 쉽다. */
export interface RngBox { rng: number }

export function rand(s: RngBox): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const range = (s: RngBox, a: number, b: number) => a + rand(s) * (b - a);
export const pick = <T>(s: RngBox, a: readonly T[]): T => a[Math.floor(rand(s) * a.length)];
export function shuffled<T>(s: RngBox, a: readonly T[]): T[] {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(rand(s) * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}
