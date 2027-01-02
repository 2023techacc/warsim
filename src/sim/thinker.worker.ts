import { planAhead } from './foresee';
import { makeMap } from './map';
import type { State, WorldMap } from './types';

/** 최강 봇의 앞일 그려 보기를 화면과 다른 코어에서 한다. 받은 형편(JSON) 하나에 답 하나를 돌려준다. */
let M: WorldMap | null = null, key = '';
const me = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; from: string }>) => void) | null; postMessage(v: unknown): void };
me.onmessage = (e) => {
  const S = JSON.parse(e.data.from) as State, k = JSON.stringify([S.seed, S.shape, S.world, S.size]);
  if (!M || k !== key) { M = makeMap(S.seed, S.shape, S.world, S.size); key = k; }
  const g = planAhead(S, M);
  let r = g.next();
  while (!r.done) r = g.next();
  me.postMessage({ id: e.data.id, plans: [...r.value] });
};
