import { Battle } from './sim';
import type { Field, Human, Tank, TacSetup, Unit, Wall } from './types';

interface Step { title: string; pc: string; touch: string; start(): void; done(dt: number): boolean }

const W = 2300, H = 1100, MID = H / 2;
/** 왼쪽에서 오른쪽으로 걸어가며 배우는 훈련장 */
function yard(): Field {
  const walls: Wall[] = [];
  const add = (x: number, y: number, w: number, h: number, kind: Wall['kind']) => walls.push({ id: walls.length, x, y, w, h, kind, tall: kind === 'wall', hp: 0 });
  add(940, MID - 30, 14, 60, 'sandbag');
  add(1240, MID - 75, 12, 150, 'wall'); add(1240, MID - 75, 110, 12, 'wall'); add(1240, MID + 63, 110, 12, 'wall');
  for (const [x, y] of [[1935, -80], [1935, 30], [2010, -110], [2010, 95]]) add(x, MID + y, 14, 56, 'sandbag');
  const spots = [[1960, -50], [1960, 60], [2035, -85], [2035, 120], [1990, 0], [2070, 20], [2050, -30], [1970, 110]].map(([x, y]) => ({ x, y: MID + y }));
  const blobs: Field['blobs'] = [];
  for (let i = 0; i < 46; i++) blobs.push({ id: i, x: 40 + (i >> 1) * 99 + (i * 37) % 40, y: i & 1 ? H - 40 - (i * 53) % 70 : 40 + (i * 29) % 70, r: 9, cr: 34 + (i * 7) % 16, kind: 'tree' });
  return {
    w: W, h: H, walls, blobs, trenches: [], floors: [], farms: [{ x: 120, y: MID + 70, w: 330, h: 130, a: 1 }, { x: 640, y: MID - 210, w: 260, h: 120, a: 0 }],
    craters: [{ x: 1480, y: MID - 90, r: 26 }, { x: 1620, y: MID + 110, r: 30 }], road: Array.from({ length: 41 }, (_, i) => ({ x: -20 + i * 60, y: MID })),
    zones: [{ x: 2000, y: MID, r: 125, name: '연습 진지', owner: 1, by: 0, prog: 0, spots }], water: null, gate: null, cover: [],
  };
}
const SETUP: TacSetup = {
  kind: 'assault', seed: 11, terrain: 'plain', place: '훈련장', prov: -1, attacker: 0, trench: 0, night: false, atk: [], def: [], op: 'drill',
  sides: [0, 1].map((i) => ({ label: i ? '가상 적군' : '훈련병', nation: i, short: i ? '적군' : '아군', tickets: 0, skill: i ? 0.2 : 0.8, tanks: 0, strikes: 0, shells: 0, ammo: 1, bot: i ? 0 : 1 })) as TacSetup['sides'],
};

/** 한 단계씩 조작을 익히는 전투 훈련. 전투 엔진은 실제와 똑같다. */
export class Drill {
  b = new Battle(structuredClone(SETUP), yard()); i = -1; private t = 0; private foes: Unit[] = []; private tank: Tank | null = null;
  private steps: Step[];
  constructor() {
    const b = this.b;
    b.drill = true; b.spawnAt = { x: 90, y: MID };
    for (const u of b.units) { u.alive = false; u.respawn = 1e9; }
    b.post(0, 0, 90, MID, true);
    const at = () => !!b.mark && Math.hypot(this.me.x - b.mark.x, this.me.y - b.mark.y) < b.mark.r;
    const clear = () => this.foes.every((u) => !u.alive);
    const foes = (...p: [number, number][]) => { this.foes = p.map(([x, y]) => b.post(1, 0, x, MID + y, true)); };
    this.steps = [
      { title: '이동', pc: 'WASD로 금색 원까지 가십시오.', touch: '화면 왼쪽을 끌어 금색 원까지 가십시오.', start: () => { b.mark = { x: 300, y: MID, r: 38 }; }, done: at },
      { title: '달리기', pc: 'Shift를 누른 채 이동하면 달립니다. 다음 원까지 달리십시오.', touch: '왼쪽을 더 멀리 끌면 달립니다. 다음 원까지 달리십시오.', start: () => { b.mark = { x: 620, y: MID, r: 42 }; }, done: at },
      { title: '사격', pc: '마우스로 조준하고 왼쪽 단추로 쏘십시오. 표적 셋을 맞히십시오. 멈춰서 쏘면 더 정확합니다.', touch: '화면 오른쪽을 끌어 조준합니다. 더 멀리 끌면 쏩니다. 표적 셋을 맞히십시오.', start: () => { b.mark = null; foes([850, -70], [890, 5], [850, 80]); }, done: clear },
      { title: '장전', pc: 'R로 장전하십시오. 탄이 다 떨어지면 저절로 장전하지만 그동안 쏠 수 없습니다.', touch: '장전 단추를 누르십시오. 탄이 다 떨어지면 저절로 장전하지만 그동안 쏠 수 없습니다.', start: () => { this.me.mag = 2; this.me.reload = 0; }, done: () => this.me.mag === 8 },
      { title: '엄폐', pc: '모래주머니 뒤 금색 원에서 C를 눌러 숙이십시오. 숙이면 덜 맞습니다.', touch: '모래주머니 뒤 금색 원에서 숙이기 단추를 누르십시오. 숙이면 덜 맞습니다.', start: () => { b.mark = { x: 905, y: MID, r: 34 }; this.t = 0; }, done: (dt) => { this.t = at() && this.me.crouch ? this.t + dt : 0; return this.t > 1.2; } },
      { title: '수류탄', pc: '벽 뒤에 적이 숨었습니다. 벽 너머를 조준하고 G로 수류탄을 던지십시오. 다시 C를 누르면 일어섭니다.', touch: '벽 뒤에 적이 숨었습니다. 벽 쪽을 조준하고 투척 단추를 누르십시오. 숙이기를 다시 누르면 일어섭니다.', start: () => { b.mark = { x: 1060, y: MID, r: 34 }; foes([1285, -22], [1285, 24]); }, done: () => { if (at() || this.me.x > 1060) b.mark = null; if (this.me.special < 1 && !b.nades.length) this.me.special = 3; return clear(); } },
      { title: '포격 요청', pc: '상병부터는 사단 포병을 부를 수 있습니다. 금색 원에서 모여 있는 적을 조준하고 V를 누르십시오.', touch: '상병부터는 사단 포병을 부를 수 있습니다. 금색 원에서 모여 있는 적 쪽을 조준하고 포격 단추를 누르십시오.',
        start: () => { b.mark = { x: 1400, y: MID, r: 40 }; b.shells[0] = 1; b.shellCd[0] = 0; this.herd = () => foes([1630, -12], [1665, 14], [1640, 30]); this.herd(); },
        done: () => { if (at()) b.mark = null; if (b.incoming.length) this.t = -1; if (!clear()) { if (b.shells[0] < 1 && !b.incoming.length) b.shells[0] = 1; return false; } if (this.t === -1) { b.shells[0] = 0; return true; } this.herd(); return false; } },
      { title: '폭격 요청', pc: '하사부터는 폭격도 부를 수 있습니다. 횟수가 적은 대신 훨씬 셉니다. 적 전차를 조준하고 B를 누르십시오.', touch: '하사부터는 폭격도 부를 수 있습니다. 횟수가 적은 대신 훨씬 셉니다. 금색 원 안에서 적 전차 쪽을 조준하고 폭격 단추를 누르십시오.', start: () => { b.mark = { x: 1400, y: MID, r: 40 }; b.addTank(1, 1650, MID - 110, false); this.tank = b.tanks[b.tanks.length - 1]; Object.assign(this.tank, { still: true, hp: 130 }); }, done: () => { if (at()) b.mark = null; if (b.strikes[0] < 1 && !b.incoming.length) b.strikes[0] = 1; return this.tank!.hp <= 0; } },
      { title: '분대 지휘', pc: '분대원이 합류했습니다. F를 눌러 따르게 하십시오. 한 번 더 누르면 가리킨 곳으로 보냅니다.', touch: '분대원이 합류했습니다. 분대 단추를 눌러 따르게 하십시오. 한 번 더 누르면 가리킨 곳으로 보냅니다.', start: () => { b.mark = null; b.strikes[0] = 0; const m = this.me; this.foes = []; this.mates = [[-60, -40], [-60, 40], [-95, 0], [-30, 75]].map(([x, y]) => b.post(0, 0, Math.max(30, m.x + x), m.y + y, true)); }, done: () => this.h.order.k !== 'auto' },
      { title: '거점 점령', pc: '분대와 함께 깃발 주변의 적을 몰아내고, 원 안에서 버티며 점령하십시오.', touch: '분대와 함께 깃발 주변의 적을 몰아내고, 원 안에서 버티며 점령하십시오.', start: () => { for (const m of this.mates) m.still = false; foes([1960, -50], [1960, 60], [2035, -85], [2070, 20]); for (const u of this.foes) u.still = false; }, done: () => b.zone > 0 },
    ];
  }
  private mates: Unit[] = []; private herd: () => void = () => {};
  private get h(): Human { return this.b.humans[0]; }
  private get me(): Unit { return this.b.units[this.h.unit]; }
  get total() { return this.steps.length; }
  get step() { return this.steps[Math.max(0, Math.min(this.total - 1, this.i))]; }
  get finished() { return this.i >= this.steps.length; }
  update(dt: number) {
    const b = this.b;
    if (b.over || !this.h) return;
    b.tickets[0] = 30; b.tickets[1] = 0;
    if (this.i < 0) { this.me.still = false; this.next(); return; }
    b.spawnAt = { x: Math.max(90, Math.min(1700, this.me.x - 120)), y: MID };
    if (this.me.alive && this.step.done(dt)) this.next();
  }
  private next() {
    this.i++;
    if (this.finished) { this.b.mark = null; this.b.over = this.b.win(0); return; }
    if (this.i) this.b.events.push({ k: 'cap', x: this.me.x, y: this.me.y });
    this.steps[this.i].start();
  }
}
