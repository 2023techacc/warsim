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

// ───────── 관전 ─────────
const spy = { side: 0, role: 'watch' as const, idx: 0 };
function solo(kind: 'war' | 'quick', custom = true) {
  const u = ui(), s = new Session('solo', 'me', '나', u);
  s.cfg = { ...s.cfg, kind, custom, seed: 7 }; s.people = [{ id: 'me', name: '나', pick: { ...spy }, host: true }];
  if (kind === 'war') s.startWar(); else s.startQuick();
  return { s, u };
}
/** 전투가 벌어질 때까지 돌린다. */
const tillFight = (s: S, all = [s]) => { for (let i = 0; i < 400 && !s.S!.battles.length; i++) { s.setSpeed(3); run(all, 0.3); } s.setSpeed(0); return s.S!.battles[0]; };

test('커스텀 전쟁을 관전하면 자리 없이 봇끼리 싸우고, 전투를 골라 직접 볼 수 있다', () => {
  const { s, u } = solo('war'), S = s.S!;
  expect(S.players[0]).toMatchObject({ watch: true, side: -1, seat: -1, div: -1 });
  expect(S.seats.some((x) => x.human)).toBe(false); expect([s.canWatch, s.idle]).toEqual([true, true]);
  s.act({ t: 'prod', prod: [1, 1, 1] }); expect(S.sides[0].prod).not.toEqual([33, 33, 33]);
  const x = tillFight(s), D = S.divs[x.def[0]], A = S.divs[x.atk[0]], org = [A.org, D.org];
  s.act({ t: 'watch', prov: x.prov, side: 1 - x.atkSide }); if (!S.battles.some((b) => b.prov === x.prov && b.atkSide !== x.atkSide)) expect(s.b).toBeNull();
  s.act({ t: 'watch', prov: x.prov, side: x.atkSide });
  expect(u.battle).toHaveBeenCalledOnce(); expect(s.hu).toBe(-1); expect(s.b!.humans).toEqual([]);
  s.paused = false; s.pace = 4; const h = S.hour;
  run([s], 120);
  expect(s.b).toBeNull(); expect(S.hour).toBe(h);
  expect(u.battleOver).toHaveBeenCalledOnce(); expect(u.battleOver.mock.calls[0][0].quit).toBe(false);
  expect([A.org, D.org]).not.toEqual(org); expect(s.pace).toBe(4); // 결과가 전쟁에 반영된다
}, 60000);
test('관전하다 나가면 그 전투는 없던 일이 되고, 봇의 자리를 맡거나 다시 관전할 수 있다', () => {
  const { s, u } = solo('war'), S = s.S!, x = tillFight(s);
  s.act({ t: 'watch', prov: x.prov, side: x.atkSide }); s.paused = false; run([s], 3);
  const before = JSON.stringify(S.divs); s.act({ t: 'quit' });
  expect([s.b, s.live]).toEqual([null, null]); expect(JSON.stringify(S.divs)).toBe(before); expect(u.battleOver.mock.calls[0][0].quit).toBe(true);
  s.act({ t: 'seat', side: 1, role: 'S', idx: 0 });
  expect(S.players[0].watch).toBeUndefined(); expect([S.players[0].side, s.idle]).toEqual([1, false]);
  s.act({ t: 'watch', prov: x.prov, side: x.atkSide }); expect(s.b).toBeNull(); // 자리에 앉은 채로는 못 본다
  s.act({ t: 'seat', ...spy }); expect(S.players[0].watch).toBe(true); expect(S.seats.some((q) => q.human)).toBe(false);
  const T = JSON.parse(JSON.stringify(S)), r = new Session('solo', 'me', '나', ui()); r.resume(T); expect([r.canWatch, r.idle]).toEqual([true, true]); // 저장했다 이어 해도 관전
});
test('보통 전쟁에서는 관전으로 바꿀 수 없다', () => {
  const u = ui(), s = new Session('solo', 'me', '나', u); s.people = [{ id: 'me', name: '나', pick: { side: 0, role: 'S', idx: 0 }, host: true }]; s.startWar();
  s.act({ t: 'seat', ...spy }); expect(s.S!.players[0].watch).toBeUndefined(); expect(s.canWatch).toBe(false);
});
test('바로 전투를 관전하면 봇끼리 끝까지 싸운다', () => {
  const { s, u } = solo('quick'); expect(s.b!.humans).toEqual([]); s.paused = false; s.pace = 4; run([s], 150);
  expect(u.battleOver).toHaveBeenCalledOnce(); expect(u.battleOver.mock.calls[0][0].quit).toBe(false); expect(s.started).toBe(false);
}, 60000);
test('손님은 방장의 전투를 관전하고, 나가도 전투는 계속된다', async () => {
  const { h, g, gu, hu } = await room();
  h.setCfg({ kind: 'quick', tac: 'control' }); g.pick({ ...spy });
  expect(h.people[1].pick.role).toBe('watch');
  h.startQuick();
  expect(h.b!.humans.map((x) => x.pid)).toEqual(['h']);
  run([h, g], 8);
  expect(gu.battle).toHaveBeenCalledOnce(); expect(g.hu).toBe(-1); expect(g.b!.humans.length).toBe(1);
  const off = h.b!.units.filter((a, i) => a.alive && Math.hypot(a.x - g.b!.units[i].x, a.y - g.b!.units[i].y) > 30).length; expect(off).toBeLessThan(3);
  g.input({ ...IDLE, mx: 1, fire: true }); g.act({ t: 'cls', cls: 'mg' }); run([h, g], 1); expect(h.b!.humans.length).toBe(1);
  g.act({ t: 'quit' }); expect(gu.battleOver).toHaveBeenCalledOnce(); expect(g.b).toBeNull(); expect(h.b!.over).toBeNull(); expect(hu.battleOver).not.toHaveBeenCalled();
  g.act({ t: 'watch' }); run([h, g], 0.5); expect(gu.battle).toHaveBeenCalledTimes(2); // 대기실에서 다시 볼 수 있다
  h.act({ t: 'quit' }); run([h, g], 0.5); expect(gu.battleOver).toHaveBeenCalledTimes(2); expect([h.b, h.started, g.b]).toEqual([null, false, null]);
});
test('함께 하는 전쟁의 관전자: 명령은 못 내리고, 자리를 맡으면 모두에게 알린다', async () => {
  const { h, g, hu } = await room(); h.pick({ side: 0, role: 'D', idx: 0 }); g.pick({ ...spy }); h.startWar(); run([h, g], 0.5);
  expect(g.meP).toMatchObject({ watch: true, side: -1 }); expect([h.canWatch, g.canWatch, g.idle]).toEqual([true, true, false]);
  const was = JSON.stringify(h.S!.sides); g.act({ t: 'prod', prod: [90, 5, 5] }); expect(JSON.stringify(h.S!.sides)).toBe(was);
  const x = tillFight(h, [h, g]); g.act({ t: 'watch', prov: x.prov, side: x.atkSide }); expect(h.b).toBeNull(); // 싸우는 사람이 있으면 골라 볼 수 없다
  wires[0].cut(); expect(h.S!.players.length).toBe(1);
  const g2 = new Session('guest', 'g', '손님', ui()); await g2.join('ABC234'); run([h, g2], 0.5); expect(g2.meP?.watch).toBe(true); // 끊겼다 돌아와도 관전
  g2.act({ t: 'seat', side: 1, role: 'S', idx: 0 }); run([h, g2], 0.5); expect(g2.meP?.watch).toBeUndefined(); expect(g2.meP?.side).toBe(1);
  expect(hu.toast.mock.calls.some(([m]) => String(m).includes('관전하던 손님'))).toBe(true);
}, 60000);
test('모두 관전하는 방에서는 전투를 골라 함께 보고, 마지막 사람이 나가면 접는다', async () => {
  const { h, g, gu } = await room(); h.pick({ ...spy }); g.pick({ ...spy }); h.startWar(); run([h, g], 0.5);
  const x = tillFight(h, [h, g]); run([h, g], 0.5);
  g.act({ t: 'watch', prov: x.prov, side: x.atkSide }); run([h, g], 1); expect(gu.battle).toHaveBeenCalledOnce(); expect(g.live).toBeTruthy();
  h.act({ t: 'watch' }); g.act({ t: 'quit' }); expect(h.b).toBeTruthy(); h.act({ t: 'quit' }); expect(h.b).toBeNull(); run([h, g], 0.5); expect(g.live).toBeNull();
}, 60000);
test('각자 짜기에서 관전자는 나라를 고칠 수 없다', async () => {
  const { mayNation } = await import('../src/ui/rulesEdit'), { newCfg } = await import('../src/ui/session');
  const c = { ...newCfg(), custom: true, share: true }, people = [{ id: 'h', name: '', pick: { side: 0, role: 'S' as const, idx: 0 }, host: true }, { id: 'g', name: '', pick: { ...spy, side: 1 }, host: false }];
  expect([mayNation(c, people, 'g', 1), mayNation(c, people, 'h', 1), mayNation(c, people, 'h', 0)]).toEqual([false, true, true]);
});
