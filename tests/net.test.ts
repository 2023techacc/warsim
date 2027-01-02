import { beforeEach, expect, test, vi } from 'vitest';
import type { Link } from '../src/net/link';
import { IDLE } from '../src/tac/types';

// 인터넷 대신 메모리로 두 사람을 잇는다. 실제 전송과 같게 JSON으로 바꿔 넘긴다.
let door: ((l: Link) => void) | null = null, wires: { cut(): void }[] = [], bytes = 0;
vi.mock('../src/net/link', () => ({
  openRoom: async (f: (l: Link) => void) => { door = f; return { code: 'ABC234', close() {} }; },
  enterRoom: async () => {
    const mk = (): Link => ({ send() {}, close() {}, onMsg() {}, onClose() {}, seen: performance.now() });
    const a = mk(), b = mk();
    a.send = (m) => { const s = JSON.stringify(m); bytes += s.length; b.seen = performance.now(); b.onMsg(JSON.parse(s)); };
    b.send = (m) => { a.seen = performance.now(); a.onMsg(JSON.parse(JSON.stringify(m))); };
    wires.push({ cut() { a.onClose(); } });
    door!(a);
    return b;
  },
}));
const { Session } = await import('../src/ui/session');
type S = InstanceType<typeof Session>;
const ui = () => ({ lobby: vi.fn(), war: vi.fn(), toast: vi.fn(), dirty: vi.fn(), battle: vi.fn(), battleOver: vi.fn(), lost: vi.fn() });
async function room() {
  const hu = ui(), gu = ui(), h = new Session('host', 'h', '방장', hu), g = new Session('guest', 'g', '손님', gu);
  await h.host(); await g.join('ABC234');
  return { h, g, hu, gu };
}
const run = (ss: S[], sec: number, each?: () => void) => { for (let t = 0; t < sec; t += 1 / 30) { each?.(); for (const s of ss) s.frame(1 / 30); } };
beforeEach(() => { door = null; wires = []; bytes = 0; });

test('손님이 대기실에 들어오고, 같은 지휘관 자리는 한 사람만 고른다', async () => {
  const { h, g } = await room();
  expect(h.people.map((p) => p.name)).toEqual(['방장', '손님']);
  expect(g.people).toEqual(h.people);
  h.pick({ side: 0, role: 'S', idx: 0 });
  g.pick({ side: 0, role: 'S', idx: 0 });
  expect(h.people[1].pick.role).toBe('soldier');
  g.act({ t: 'chat', text: '안녕' });
  expect(h.chat.at(-1)).toEqual({ from: '손님', text: '안녕' });
  expect(g.chat.at(-1)).toEqual({ from: '손님', text: '안녕' });
});
test('전쟁 상태가 똑같이 전해지고, 손님의 명령은 방장이 권한을 확인해 처리한다', async () => {
  const { h, g, gu } = await room();
  g.pick({ side: 1, role: 'S', idx: 0 });
  h.startWar();
  expect(gu.war).toHaveBeenCalled();
  g.act({ t: 'prod', prod: [20, 20, 60] });

  run([h, g], 8, () => h.setSpeed(3)); // 내 사단이 교전하면 느려지므로 계속 올린다
  h.setSpeed(0); run([h, g], 2);
  expect(g.S!.hour).toBe(h.S!.hour);
  expect(g.S!.hour).toBeGreaterThan(20);
  expect(g.S!.divs).toEqual(h.S!.divs);
  expect(g.S!.sides[1].prod).toEqual([20, 20, 60]);
  expect(g.S!.log.at(-1)).toEqual(h.S!.log.at(-1));
  // 남의 사단이나 깨진 숫자는 통하지 않는다.
  const before = JSON.stringify(h.S);
  g.act({ t: 'fire', div: 0 }); g.act({ t: 'prod', prod: [NaN, 1, 2] }); g.act({ t: 'move', div: 1.5, target: 3 }); g.act({ t: 'objective', corps: 7 as 0, target: 9999, stance: 'attack' });
  expect(JSON.stringify(h.S)).toBe(before);
});
test('같은 전장에서 싸우고, 손님 화면이 방장의 전투를 따라간다', async () => {
  const { h, g, hu, gu } = await room();
  h.setCfg({ kind: 'quick', tac: 'siege', terrain: 'plain' });
  h.startQuick();
  run([h, g], 6.5);
  expect(gu.battle).toHaveBeenCalledTimes(1);
  expect(g.b!.shells).toEqual(h.b!.shells); // 손님이 부른 포격이 방장의 전장에 떨어진다.
  expect(h.b!.body(1)!.alive).toBe(true);
  g.input({ ...IDLE, ax: 300, ay: 300, shell: true }); run([h, g], 0.2);
  expect(h.b!.shells[1]).toBe(2); expect(g.b!.shells).toEqual(h.b!.shells); expect(g.b!.incoming.some((i) => i.gun)).toBe(true);
  g.act({ t: 'cls', cls: 'mortar' }); run([h, g], 0.2); expect(h.b!.humans[1].cls).toBe('mortar');
  const me = () => h.b!.body(1)!, x0 = me().x;
  bytes = 0;
  run([h, g], 4, () => g.input({ ...IDLE, mx: -1, ax: 0, ay: 0 }));
  if (me().alive) expect(Math.abs(me().x - x0)).toBeGreaterThan(60);
  expect(bytes / 4).toBeLessThan(160000); // 초당 160KB 아래
  run([h, g], 0.2);
  // 위치는 늘 가깝고, 체력과 병력은 다음 스냅샷(0.05초 간격)이 닿은 순간 같아진다.
  const same = () => h.b!.left(0) === g.b!.left(0) && h.b!.units.every((u) => !u.alive || Math.abs(g.b!.units[u.id].hp - u.hp) < 1.01);
  let met = same();
  for (let i = 0; i < 4 && !met; i++) { run([h, g], 1 / 60); met = same(); }
  expect(met).toBe(true);
  for (const u of h.b!.units) if (u.alive) { const o = g.b!.units[u.id]; expect(Math.hypot(o.x - u.x, o.y - u.y)).toBeLessThan(45); }
  for (let i = 0; i < 400 && h.b; i++) run([h, g], 2);
  expect(h.b).toBe(null);
  expect(hu.battleOver).toHaveBeenCalledTimes(1);
  expect(gu.battleOver).toHaveBeenCalledTimes(1);
  expect(gu.battleOver.mock.calls[0][0].winner).toBe(hu.battleOver.mock.calls[0][0].winner);
  expect(g.started).toBe(false);
}, 60000);
test('손님이 끊기면 봇이 이어받고, 돌아오면 원래 자리에 앉는다', async () => {
  const { h, g } = await room();
  g.pick({ side: 1, role: 'D', idx: 2 });
  h.startWar();
  const seat = h.meP && h.S!.players.find((p) => p.id === 'g')!.seat;
  expect(h.S!.seats[seat!].human).toBe(true);
  wires[0].cut();
  expect(h.S!.seats[seat!].human).toBe(false);
  expect(h.people.length).toBe(1);
  const again = new Session('guest', 'g', '손님', ui());
  await again.join('ABC234');
  expect(h.S!.seats[seat!]).toMatchObject({ human: true, name: '손님' });
  expect(again.meP?.seat).toBe(seat);
});
test('혼자 남은 방장이 전장을 떠나면 전투가 끝나고, 손님이 남아 있으면 이어진다', async () => {
  const { h, g, hu, gu } = await room();
  h.setCfg({ kind: 'quick', tac: 'control' });
  h.startQuick(); run([h, g], 7);
  h.act({ t: 'quit' });
  expect(hu.battleOver).toHaveBeenCalledTimes(1);
  run([h, g], 1);
  expect(h.b).not.toBe(null);
  g.act({ t: 'quit' }); run([h, g], 0.2);
  expect(h.b).toBe(null);
  expect(gu.battleOver).toHaveBeenCalledTimes(1);
});
test('세부 설정은 방장만 짜다가, 각자 짜기를 켜면 자기 나라만 고친다', async () => {
  const { h, g, gu } = await room(), army = (s: S, i: number) => s.cfg.rules?.nations[i].prod ?? 100;
  h.setCfg({ custom: true, mode: 'tri' }); h.pick({ side: 0, role: 'S', idx: 0 }); g.pick({ side: 1, role: 'S', idx: 0 });
  g.rule('rule', '1.prod:25'); expect(h.cfg.rules).toBe(null); // 아직은 방장만
  h.rule('rule', '1.prod:25'); expect(army(g, 1)).toBe(125); h.rule('rule', 'off');
  h.setCfg({ share: true });
  g.rule('rule', '1.prod:25'); g.rule('rule', '1.s.3.lv=3'); g.rule('rule', '1.p.0.preset=fire');
  expect(h.cfg.rules!.nations[1]).toMatchObject({ prod: 125, seats: { 3: { lv: 3 } } }); expect(g.cfg).toEqual(h.cfg); expect(gu.dirty).toHaveBeenCalled();
  // 남의 나라, 빈 나라, 공통 규칙, 한꺼번에 바꾸는 단추와 깨진 값은 통하지 않는다.
  const was = JSON.stringify(h.cfg);
  for (const v of ['0.prod:25', '2.prod:25', 'days:2', 'raids=0', '1.same', 'off', 'tab=2', 'sec=plat', '1.prod:x', '1.__proto__:1', '9.prod:1', '', '1', '1.', 'x'.repeat(5000)]) g.rule('rule', v);
  expect(JSON.stringify(h.cfg)).toBe(was);
  h.rule('rule', '1.prod:25'); h.rule('rule', '1.same'); expect(JSON.stringify(h.cfg)).toBe(was); // 방장도 손님 나라는 못 고친다
  h.rule('rule', '0.prod:-25'); h.rule('rule', '2.prod:50'); h.rule('rule', 'days:2'); expect([army(g, 0), army(g, 1), army(g, 2), g.cfg.rules!.days]).toEqual([75, 125, 150, 47]);
  // 자리를 옮기면 고칠 수 있는 나라도 바뀐다.
  g.pick({ side: 2, role: 'S', idx: 0 }); g.rule('rule', '1.prod:25'); g.rule('rule', '2.base'); expect([army(h, 1), army(h, 2)]).toEqual([125, 100]);
  g.pick({ side: 1, role: 'D', idx: 5 }); g.rule('rule', '1.u.0.n:-1'); expect(h.people[1].pick.idx).toBeLessThan(5); // 없어진 사단에 앉아 있지 않다
  h.startWar(); expect(g.S!.rules).toEqual(h.cfg.rules);
  const started = JSON.stringify(h.cfg); g.rule('rule', '1.prod:25'); expect(JSON.stringify(h.cfg)).toBe(started);
});
test('바로 전투도 각자 자기 편을 짠다', async () => {
  const { h, g } = await room();
  h.setCfg({ kind: 'quick', custom: true, share: true }); g.pick({ side: 1, role: 'soldier', idx: 0 });
  g.rule('qrule', '1.p.preset=at'); g.rule('qrule', '0.tickets:5'); g.rule('qrule', 'time:30'); h.rule('qrule', '0.tickets:5'); h.rule('qrule', '1.tickets:5');
  expect(g.cfg.qrules).toEqual(h.cfg.qrules); expect(h.cfg.qrules!.sides[1].plat?.squads[0].men).toEqual([3, 1, 2, 0]);
  expect(h.cfg.qrules!.sides[0].tickets - h.cfg.qrules!.sides[1].tickets).toBe(5); expect(h.cfg.qrules!.time).toBe(200);
  h.setCfg({ custom: false }); expect([h.cfg.share, h.cfg.qrules]).toEqual([false, null]);
});
