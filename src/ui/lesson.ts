import { battleOf, enemiesAt, newPlayer, newState, seatOfDiv, takeSeat } from '../sim/engine';
import { makeMap } from '../sim/map';
import type { State, WorldMap } from '../sim/types';
import type { MapView } from './mapView';

interface Step { title: string; text: () => string; mark?: () => number; /** 없으면 다음 단추로 넘어간다 */ done?: (v: MapView) => boolean; start?: (v: MapView) => void }

/** 실제 지도에서 한 단계씩 배우는 지휘 훈련. 적 봇은 움직이지 않는다. */
export class WarLesson {
  S: State; M: WorldMap; i = 0; private begun = -1; private near = -1; private foe = -1; private steps: Step[]; private look = '';
  constructor(me: string, name: string) {
    const M = this.M = makeMap(20, 'continent'), S = this.S = newState(M, 20, 'classic', 0);
    S.lesson = 'hold';
    const p = newPlayer(me, name, 0); S.players.push(p);
    takeSeat(S, p, 'D', 0);
    for (const d of S.divs) if (d.side === 0) Object.assign(seatOfDiv(S, d), { aggr: 0.7, loyal: 1, skill: 0.8 });
    // 내 사단은 전선 바로 뒤에서, 맞은편에는 지친 적 하나만 두고 시작한다.
    const own = (i: number) => S.owner[i] === 0, d = S.divs[p.div], front = M.provs.filter((q) => own(q.id) && !q.capital && q.adj.some((n) => !own(n) && !M.provs[n].vp && M.provs[n].terrain !== 'city') && q.adj.some((n) => own(n) && M.provs[n].adj.every(own)));
    const f = front.sort((a, b) => Math.abs(a.y - M.h / 2) - Math.abs(b.y - M.h / 2))[0];
    this.near = f.id;
    const back = f.adj.find((n) => own(n) && M.provs[n].adj.every(own))!;
    this.foe = f.adj.find((n) => !own(n) && !M.provs[n].vp && M.provs[n].terrain !== 'city')!;
    for (const x of S.divs) if (x !== d && (x.loc === this.foe || x.loc === f.id)) x.loc = M.provs.find((q) => S.owner[q.id] === x.side && q.capital)!.id;
    d.loc = back;
    const e = S.divs.find((x) => x.side === 1 && x.kind === 'inf' && x.corps === 1)!;
    Object.assign(e, { loc: this.foe, org: 38, men: 55, guns: 6, dig: 0.3 });
    for (let i = 1; i <= 2; i++) Object.assign(S.divs[i], { org: 95 });
    S.log = [];
    const nm = (i: number) => M.provs[i].name, D = () => S.divs[p.div];
    const sortie = () => { const c = S.divs.filter((x) => x.side === 0 && x.corps === 0 && x.alive); return c.filter((x) => x.order?.kind === 'attack').length; };
    this.steps = [
      { title: '지도 보기', text: () => '지도를 끌어 움직이고, 휠이나 + 단추로 확대해 보십시오. 파란 땅이 우리, 붉은 땅이 적입니다.', start: (v) => { this.look = `${v.x | 0} ${v.y | 0} ${v.z}`; }, done: (v) => `${v.x | 0} ${v.y | 0} ${v.z}` !== this.look },
      { title: '내 사단', text: () => `당신은 제1사단장입니다. 금색 테두리가 내 사단입니다. 사단이 있는 ${nm(D().loc)} 지역을 누르십시오.`, mark: () => D().loc, done: (v) => v.sel === D().loc },
      { title: '조직력과 병력', text: () => '초록 막대는 조직력, 노란 막대는 병력입니다. 조직력이 바닥나면 병력이 남아 있어도 물러납니다. 쉬면 조직력이 회복됩니다.' },
      { title: '이동', text: () => `전선으로 가겠습니다. ${nm(this.near)} 지역을 누르고 '이동'을 누르십시오.`, mark: () => this.near, done: () => D().loc === this.near || D().moveTo === this.near || D().path.includes(this.near) },
      { title: '시간', text: () => `명령을 내려도 시간이 흘러야 움직입니다. 위쪽 '보통'이나 '빠름'을 누르고 도착할 때까지 기다리십시오.${matchMedia('(pointer: coarse)').matches ? '' : ' 스페이스바로 멈출 수 있습니다.'}`, mark: () => this.near, done: () => { if (D().loc !== this.near && D().moveTo < 0) this.back('이동'); return D().loc === this.near; } },
      { title: '포격', text: () => `앞쪽 ${nm(this.foe)}에 지친 적이 참호를 파고 있습니다. 그 지역을 누르고 '포격'을 누르십시오. 12시간마다 쏘아 참호와 조직력을 깎습니다.`, mark: () => this.foe, done: () => D().gun?.to === this.foe || (D().gunAt ?? 0) > 0 },
      { title: '공격', text: () => `이제 공격합니다. ${nm(this.foe)} 지역을 누르고 '공격'을 누르십시오. 움직이면 포격은 멈춥니다.`, mark: () => this.foe, done: () => D().moveTo === this.foe || S.owner[this.foe] === 0 },
      { title: '전투', text: () => battleOf(S, D().id) ? `교전 중입니다. 시간을 흘려보내며 지켜봐도 되고, '전투 참가'를 눌러 직접 싸우면 더 빨리 이깁니다.` : '시간을 흐르게 해서 적을 밀어내고 땅을 차지하십시오.', mark: () => this.foe,
        done: () => { if (S.owner[this.foe] === 0 && D().loc === this.foe) return true; if (D().moveTo !== this.foe) { D().org = Math.max(D().org, 90); this.back('공격'); } return false; } },
      { title: '참호와 보급', text: () => '한곳에 머물면 참호를 파서 방어가 단단해집니다. 보급은 수도와 이어진 땅에만 닿습니다. 적의 뒤를 끊으면 싸우지 않고도 이길 수 있습니다.' },
      { title: '군단장', text: () => `이번에는 군단장이 되어 사단을 부립니다. 카드의 '선택'으로 사단을 두 개 이상 고른 뒤, 금색으로 표시된 지역을 누르고 '공격 명령'을 누르십시오.`, mark: () => this.target(), start: () => { takeSeat(S, p, 'C', 0); for (const x of S.divs) { x.order = null; if (x.side === 0) Object.assign(x, { org: 95 }); } this.goal = -1; }, done: () => sortie() >= 2 },
      { title: '봇 지휘관', text: () => '실제 전쟁에서는 사단장마다 성격이 다릅니다. 명령을 미루거나 멋대로 공격하기도 합니다. 말을 안 들으면 재촉하고, 무전 탭에서 이유를 볼 수 있습니다. 시간을 흘려 사단이 움직이는 모습을 보십시오.', start: () => { S.lesson = 'mine'; } },
      { title: '승리 조건', text: () => '적 수도를 빼앗거나 도시를 많이 차지하면 이깁니다. 병사로 시작해 공을 세우면 사단장, 군단장, 총사령관까지 오릅니다. 이것으로 훈련을 마칩니다.' },
    ];
  }
  private goal = -1;
  /** 1군단이 칠 만한 적 지역 하나 */
  private target() {
    if (this.goal < 0 || this.S.owner[this.goal] === 0) {
      const ds = this.S.divs.filter((d) => d.side === 0 && d.corps === 0), d0 = (q: { x: number; y: number }) => ds.reduce((a, d) => a + Math.hypot(this.M.provs[d.loc].x - q.x, this.M.provs[d.loc].y - q.y), 0);
      this.goal = this.M.provs.filter((q) => this.S.owner[q.id] === 1 && q.adj.some((n) => this.S.owner[n] === 0)).sort((a, b) => enemiesAt(this.S, a.id, 0).length * 300 + d0(a) - enemiesAt(this.S, b.id, 0).length * 300 - d0(b))[0].id;
    }
    return this.goal;
  }
  /** 명령이 풀렸으면 앞 단계를 다시 안내한다. */
  private back(title: string) { this.i = this.steps.findIndex((s) => s.title === title); this.begun = this.i; }
  get total() { return this.steps.length; }
  get step() { return this.steps[this.i]; }
  get finished() { return this.i >= this.steps.length; }
  get mark() { return this.step?.mark?.() ?? -1; }
  next() { this.i++; }
  check(v: MapView) {
    if (this.finished) return;
    if (this.begun !== this.i) { this.begun = this.i; this.step.start?.(v); return; }
    if (this.step.done?.(v)) { this.next(); v.sel = -1; if (!this.finished) { this.begun = this.i; this.step.start?.(v); } }
  }
}
