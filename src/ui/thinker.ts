import type { Plans } from '../sim/foresee';
import Maker from '../sim/thinker.worker?worker&inline';

/** 생각을 맡길 워커. 워커를 막아 둔 곳에서는 null이 되고, 그때는 화면 쪽에서 조금씩 나눠 한다. */
let worker: Worker | null | undefined, id = 0, wait: { id: number; done: (p: Plans | null) => void; timer: ReturnType<typeof setTimeout> } | null = null;
const give = (p: Plans | null) => { const w = wait; wait = null; if (w) { clearTimeout(w.timer); w.done(p); } };
const fail = () => { worker?.terminate(); worker = null; give(null); };
/** 답이 오면 done을 부른다. 못 하면 null을 준다. 맡길 수 없으면 false */
export function askWorker(from: string, done: (p: Plans | null) => void): boolean {
  if (worker === undefined) {
    try {
      worker = typeof Worker === 'undefined' ? null : new Maker();
      if (worker) { worker.onerror = (e) => { e.preventDefault(); fail(); }; worker.onmessage = (e: MessageEvent<{ id: number; plans: [number, never][] }>) => { if (e.data.id === wait?.id) give(new Map(e.data.plans)); }; }
    } catch { worker = null; }
  }
  if (!worker) return false;
  if (wait) clearTimeout(wait.timer);
  wait = { id: ++id, done, timer: setTimeout(fail, 4000) };
  worker.postMessage({ id, from });
  return true;
}
