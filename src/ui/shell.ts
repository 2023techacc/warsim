import type { GameView } from '../tac/game';
import type { MapView } from './mapView';
import type { Session } from './session';

/** 화면들이 함께 쓰는 것 */
export const app = document.getElementById('app')!;
export const cx: { ses: Session | null; view: MapView | null; game: GameView | null } = { ses: null, view: null, game: null };
const shown = new Map<Element, string>();
/** 내용이 바뀐 곳만 다시 그려서 누르던 버튼이 사라지지 않게 한다. */
export function put(q: string, html: string) {
  const el = app.querySelector(q);
  if (!el || shown.get(el) === html) return;
  shown.set(el, html); el.innerHTML = html;
}
export const fresh = () => shown.clear();
export interface Screen { refresh(): void; draw(dt: number): void; toast(m: string): void }
/** 입력 중인 칸은 다시 그리지 않는다. */
export const typing = () => { const a = document.activeElement; return (a instanceof HTMLSelectElement || a instanceof HTMLInputElement) && app.contains(a); };
export const press = (on: boolean) => `aria-pressed="${on}"`;
export const storage = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* 저장소가 막힌 환경 */ } },
  drop(k: string) { try { localStorage.removeItem(k); } catch { /* 저장소가 막힌 환경 */ } },
};
