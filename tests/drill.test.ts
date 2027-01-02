import { expect, test, vi } from 'vitest';
import { Drill } from '../src/tac/drill';
import { route } from '../src/tac/field';
import { IDLE } from '../src/tac/types';
import { WarLesson } from '../src/ui/lesson';
import { apply, step } from '../src/sim/engine';
import type { MapView } from '../src/ui/mapView';

vi.stubGlobal('matchMedia', () => ({ matches: false }));

/** 안내대로만 움직이는 훈련병 */
function train(until = 99) {
  const d = new Drill(), b = d.b, hu = b.join('me', '훈련병', 0, 5), seen: string[] = [];
  let path: { x: number; y: number }[] = [], re = 0;
  const dt = 1 / 60;
  while (!b.over && b.t < 300 && d.i < until) {
    const u = b.body(hu)!, h = b.humans[hu], i = h.inp = { ...IDLE, ax: u.x + 50, ay: u.y }, n = d.step.title;
    if (d.i >= 0 && seen.at(-1) !== n) seen.push(n);
    const go = (x: number, y: number) => {
      if ((re -= dt) <= 0) { re = 0.5; path = route(b.g, u.x, u.y, x, y); }
      while (path.length && Math.hypot(path[0].x - u.x, path[0].y - u.y) < 10) path.shift();
      const p = path[0]; if (p) { const L = Math.hypot(p.x - u.x, p.y - u.y); i.mx = (p.x - u.x) / L; i.my = (p.y - u.y) / L; }
    };
    const foe = b.units.filter((e) => e.side === 1 && e.alive).sort((x, y) => Math.hypot(x.x - u.x, x.y - u.y) - Math.hypot(y.x - u.x, y.y - u.y))[0];
    if (b.mark && Math.hypot(b.mark.x - u.x, b.mark.y - u.y) > 12) { go(b.mark.x, b.mark.y); i.sprint = n === '달리기'; }
    else if (n === '사격' || n === '거점 점령') { if (foe && Math.hypot(foe.x - u.x, foe.y - u.y) < 420) { i.ax = foe.x; i.ay = foe.y; i.fire = true; } else if (n !== '사격') go(2000, 550); }
    else if (n === '장전') i.reload = true;
    else if (n === '엄폐') i.crouch = true;
    else if (n === '수류탄' && foe) { i.ax = foe.x; i.ay = foe.y; i.special = u.spCd <= 0; }
    else if (n === '포격 요청') { i.ax = 1645; i.ay = 560; i.shell = true; }
    else if (n === '폭격 요청') { i.ax = 1650; i.ay = 440; i.strike = true; }
    else if (n === '분대 지휘') h.order = { k: 'follow' };
    b.update(dt); d.update(dt);
  }
  return { d, b, seen };
}
test('전투 훈련은 안내대로 하면 끝까지 마칠 수 있다', () => {
  const { d, b, seen } = train();
  expect(seen).toEqual(['이동', '달리기', '사격', '장전', '엄폐', '수류탄', '포격 요청', '폭격 요청', '분대 지휘', '거점 점령']);
  expect(d.finished).toBe(true);
  expect(d.step.title).toBe('거점 점령'); // 끝난 뒤에도 화면이 읽는다.
  expect(b.over!.winner).toBe(0);
  expect(b.t).toBeLessThan(200);
});
test('훈련 중에는 죽거나 오래 있어도 지지 않는다', () => {
  const { d, b } = train(9);
  for (let t = 0; t < 1200; t += 1 / 30) { b.humans[0].inp = { ...IDLE }; const u = b.body(0)!; if (u.alive && Math.floor(t) % 15 === 0) { u.alive = false; u.respawn = 2; } b.update(1 / 30); d.update(1 / 30); if (d.finished) break; }
  expect(b.over === null || b.over.winner === 0).toBe(true);
  expect(b.tickets[0]).toBeGreaterThan(0);
}, 30000);
test('지휘 훈련도 안내대로 하면 끝까지 마칠 수 있다', () => {
  const L = new WarLesson('me', '나'), { S, M } = L, v = { x: 0, y: 0, z: 1, sel: -1 } as MapView, seen: string[] = [], p = S.players[0];
  const hours = (n: number, ok: () => boolean) => { for (let i = 0; i < n && !ok(); i++) { step(S, M); L.check(v); } };
  for (let k = 0; k < 60 && !L.finished; k++) {
    L.check(v); if (L.finished) break;
    const q = L.step, t = L.mark; if (seen.at(-1) !== q.title) seen.push(q.title);
    expect(q.text()).not.toMatch(/undefined|NaN/);
    const mv = () => expect(apply(S, M, p.seat, { t: 'move', div: p.div, target: t }).ok).toBe(true);
    if (!q.done) L.next();
    else if (q.title === '지도 보기') v.x += 50;
    else if (q.title === '내 사단') v.sel = t;
    else if (q.title === '이동' || q.title === '공격') mv();
    else if (q.title === '포격') expect(apply(S, M, p.seat, { t: 'shell', div: p.div, prov: t, on: true }).ok).toBe(true);
    else if (q.title === '군단장') for (const x of S.divs.filter((x) => x.side === 0 && x.corps === 0).slice(0, 2)) expect(apply(S, M, p.seat, { t: 'order', div: x.id, kind: 'attack', target: t }).ok).toBe(true);
    else hours(80, () => L.step !== q);
    L.check(v);
  }
  expect(L.finished).toBe(true);
  expect(seen).toHaveLength(L.total);
  expect(S.winner).toBe(null);
  // 적은 가만히 있어야 한다.
  expect(M.provs.every((q) => q.home !== 0 || S.owner[q.id] === 0)).toBe(true);
});
