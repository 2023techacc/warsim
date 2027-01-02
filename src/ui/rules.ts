import { baseQuick, tankOk } from '../sim/bridge';
import { LUCKS, grade, tacPower, warPower } from '../sim/chance';
import { LEVELS, modeWith } from '../sim/modes';
import { JOBS, MEN_MAX, PLATOONS, SQUAD_MAX, stdPlatoon } from '../sim/platoon';
import { baseRules, ALL_RANGE, DIV_MAX, KIND_NAME, PCT_RANGE, PRESETS, TPL_MAX, UNIT_MAX, armyCount, divKinds, kindOfTpl, tplStats } from '../sim/rules';
import { josa } from '../sim/text';
import type { NationRules, PlatoonRules, Tpl, Unit } from '../sim/types';
import { isPreset, newSeat, quickOf, rulesOf, view } from './rulesEdit';
import type { Cfg } from './session';
import { press } from './shell';

/** 세부 설정 화면. 단추의 data-v가 곧 바꿀 내용이라 방장과 혼자 하기가 같은 코드를 쓴다. */
const STOCK = ['없음', '보통', '넉넉'], STAFF = ['서투름', '보통', '정예'], QSKILL = ['신병', '보통', '정예'], SIDES = ['벨로아', '카르덴'], RAIDS = ['없음', '드물게', '보통', '자주'], MEN = ['소총병', '기관총병', '대전차병', '박격포병'];
const step = (set: string, label: string, v: string | number, key: string, by: number, lo: boolean, hi: boolean) =>
  `<div class="step"><span>${label}</span><button type="button" data-set="${set}" data-v="${key}:${-by}" aria-label="${label} 줄이기"${lo ? ' disabled' : ''}>−</button><b>${v}</b><button type="button" data-set="${set}" data-v="${key}:${by}" aria-label="${label} 늘리기"${hi ? ' disabled' : ''}>+</button></div>`;
const pct = (set: string, label: string, v: number, key: string, by: number, [lo, hi]: [number, number]) => step(set, label, `${v}%`, key, by, v <= lo, v >= hi);
const btns = (set: string, xs: [string, string, boolean][]) => `<div class="chips">${xs.map(([v, n, on]) => `<button type="button" data-set="${set}" data-v="${v}" ${press(on)}>${n}</button>`).join('')}</div>`;
const pickOne = (set: string, label: string, names: string[], cur: number, key: string) => `<div class="step"><span>${label}</span>${btns(set, names.map((n, i) => [`${key}=${i}`, n, i === cur]))}</div>`;
/** 난이도 고르기. 첫 단추는 윗단계를 그대로 따른다. */
const lvPick = (set: string, label: string, cur: number, key: string, up: string) => `<div class="lv"><span>${label}</span>${btns(set, [[`${key}=-1`, up, cur < 0], ...LEVELS.map((l): [string, string, boolean] => [`${key}=${l.id}`, l.name, cur === l.id])])}</div>`;
const choose = (label: string, key: string, xs: string[], cur: number) => `<label>${label}<select data-set="rule">${xs.map((n, i) => `<option value="${key}=${i}"${i === cur ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
/** 고칠 수 있는 나라와 공통 규칙까지 고칠 수 있는지. share면 남의 나라까지 바꾸는 단추를 뺀다. */
export interface Who { can: number[]; host: boolean; share: boolean }
const wrap = (who: Who, on: boolean, set: string, body: string, i: number, name: string, same: string) => `<fieldset class="rules"><legend>${who.host ? '세부 설정' : '우리 나라 세부 설정'}</legend>${body}
  ${who.share ? '' : same}<button type="button" data-set="${set}" data-v="${i}.base"${on ? '' : ' disabled'}>${josa(name, '을')} 기본값으로</button>${who.share ? '' : `<button type="button" data-set="${set}" data-v="off"${on ? '' : ' disabled'}>모두 기본값으로</button>`}</fieldset>`;
/** 보고 있던 나라를 고칠 수 없으면 고칠 수 있는 첫 나라를 보여 준다. */
const shown = (who: Who) => (who.can.includes(view.tab) ? view.tab : who.can[0]);
const nats = (who: Who, names: string[], i: number) => `<div class="chips fit nat">${who.can.map((q) => `<button type="button" class="n${q}" data-set="rule" data-v="tab=${q}" ${press(q === i)}>${names[q]}</button>`).join('')}</div>`;

/** 무작위로 채우는 단추. 나라가 하나뿐이거나 각자 짤 때는 그 나라만 바꾼다. */
function random(set: string, who: Who, i: number, name: string, secs: [string, string][], power: string): string {
  const many = who.can.length > 1 && !who.share, one = !many || view.who === 'one', span = secs.length ? view.span : 'all', part = span === 'all' ? 'all' : view.sec;
  const list = LUCKS.filter((l) => !one || l.id !== 'twin');
  return `<div class="tpl luck"><h4>랜덤으로 채우기</h4>
    ${many ? btns('rule', [['who=all', '모두', !one], ['who=one', `${name}만`, one]]) : ''}
    ${secs.length ? btns('rule', [['span=all', '편제, 나라, 지휘관, 소대 전부', span === 'all'], ['span=sec', `지금 보는 ${secs.find(([k]) => k === view.sec)?.[1]}만`, span !== 'all']]) : ''}
    <div class="lucks">${list.map((l) => `<button type="button" data-set="${set}" data-v="${one ? `${i}.` : ''}rnd=${l.id}.${part}"><b>${l.name}</b><span>${l.desc}</span></button>`).join('')}</div>
    <p class="note">누를 때마다 새로 뽑습니다. 기본값과 견준 세기: ${power}. 봇 난이도는 빼고 어림한 것입니다.</p></div>`;
}
const SECS: [string, string][] = [['army', '편제'], ['nation', '나라'], ['seat', '지휘관'], ['plat', '소대']];
/** 소대 편집. 전쟁의 사단과 바로 전투가 함께 쓴다. */
function platoon(set: string, key: string, plat: PlatoonRules | undefined, up: string): string {
  const p = plat ?? stdPlatoon(), now = JSON.stringify(p.squads.map((q) => [q.men, q.job]));
  return `${lvPick(set, '소대 난이도', p.lv, `${key}.lv`, up)}
    ${btns(set, PLATOONS.map((x) => [`${key}.preset=${x.id}`, x.name, JSON.stringify(x.squads.map((q) => [q.men, q.job])) === now]))}
    ${p.squads.map((q, i) => { const k = `${key}.q.${i}`, n = q.men.reduce((a, b) => a + b, 0); return `<div class="tpl sq"><h4>${i + 1}분대 ${n}명${p.squads.length > 1 ? `<button type="button" data-set="${set}" data-v="${key}.del.${i}">없애기</button>` : ''}</h4>
      ${lvPick(set, '분대 난이도', q.lv, `${k}.lv`, '소대 따름')}
      ${MEN.map((m, c) => step(set, m, q.men[c], `${k}.men.${c}`, 1, q.men[c] < 1 || n <= 1, n >= MEN_MAX)).join('')}
      ${pickOne(set, '임무', JOBS, q.job, `${k}.job`)}</div>`; }).join('')}
    ${p.squads.length < SQUAD_MAX ? `<button type="button" data-set="${set}" data-v="${key}.add">분대 추가</button>` : ''}`;
}
const TRAIT = [['aggr', '공격성', '높으면 무리해서라도 칩니다.'], ['loyal', '충성심', '낮으면 명령을 미루거나 어깁니다.'], ['skill', '능력', '싸움 실력과 판단이 좋아집니다.']] as const;
const POWER = [['atk', '공격력', 25], ['def', '방어력', 25], ['speed', '이동 속도', 25], ['heal', '조직력 회복', 25], ['org', '시작 조직력', 10], ['fill', '시작 병력과 장비', 10], ['dig', '시작 참호', 10], ['hp', '전투 병사 체력', 25], ['wait', '전투 재투입 시간', 25]] as const;
const divNames = (n: NationRules) => divKinds(n).map((k, i) => `제${i + 1}${{ inf: '', armor: '기갑', art: '포병' }[k]}사단`);

export function rulesForm(c: Cfg, who: Who): string {
  if (!who.can.length) return '';
  const R = rulesOf(c), m = modeWith(c.mode, c.world, c.size), base = baseRules(c.mode, c.world, c.size);
  const i = shown(who), n = R.nations[i], total = armyCount(n), full = total >= DIV_MAX, names = divNames(n);
  const unit = (t: Unit, k: number) => {
    const s = tplStats(t), key = `${i}.u.${k}`;
    return `<div class="tpl"><h4>편제 ${k + 1}: ${KIND_NAME[kindOfTpl(t)]}${n.army.length > 1 ? `<button type="button" data-set="rule" data-v="${i}.del.${k}"${total - t.n < 1 ? ' disabled' : ''}>없애기</button>` : ''}</h4>
      ${step('rule', '사단 수', `${t.n}개`, `${key}.n`, 1, t.n <= 0 || total <= 1, full)}
      ${step('rule', '보병 대대', t.inf, `${key}.inf`, 1, t.inf <= 1, t.inf >= TPL_MAX.inf)}${step('rule', '전차 대대', t.arm, `${key}.arm`, 1, t.arm <= 0, t.arm >= TPL_MAX.arm)}${step('rule', '포병 대대', t.art, `${key}.art`, 1, t.art <= 0, t.art >= TPL_MAX.art)}
      <p class="note">사단 하나가 공격 ${s.atk}, 방어 ${s.def}, 채우는 비용 ${s.cost}${s.fast ? ', 이동 빠름' : ''}</p></div>`;
  };
  const army = () => `<p class="note">${m.nations[i].short} 사단 ${total}개 (최대 ${DIV_MAX}개)</p>
    ${btns('rule', PRESETS.map((p) => [`${i}.preset=${p.id}`, p.name, isPreset(n.army, p)]))}
    ${n.army.map(unit).join('')}
    ${n.army.length < UNIT_MAX ? `<button type="button" data-set="rule" data-v="${i}.add"${full ? ' disabled' : ''}>편제 추가</button>` : ''}`;
  const nation = () => `${lvPick('rule', '이 나라 봇의 난이도', n.bot, `${i}.bot`, '위 설정 따름')}
    ${step('rule', '생산력', `${n.prod}%`, `${i}.prod`, 25, n.prod <= 0, n.prod >= 1000)}${step('rule', '폭격기 한도', n.air, `${i}.air`, 1, n.air <= 0, n.air >= 6)}
    ${pickOne('rule', '시작 재고', STOCK, n.stock, `${i}.stock`)}${pickOne('rule', '지휘관 수준', STAFF, n.staff, `${i}.staff`)}
    ${POWER.map(([k, label, by]) => pct('rule', label, n[k], `${i}.${k}`, by, PCT_RANGE[k])).join('')}`;
  const seat = () => {
    const at = Math.min(view.seat, 2 + total), s = n.seats[at] ?? newSeat(), key = `${i}.s.${at}`, who = ['총사령관', '1군단장', '2군단장', ...names.map((x) => `${x}장`)];
    return `${choose('지휘관', 'seat', who.map((x, k) => (n.seats[k] ? `${x} (바꿈)` : x)), at)}
      ${lvPick('rule', '난이도', s.lv, `${key}.lv`, '나라 따름')}
      ${TRAIT.map(([f, label, d]) => `${step('rule', label, s[f] < 0 ? '무작위' : s[f], `${key}.${f}`, 10, s[f] === 0, s[f] >= 100)}<p class="note">${d}${s[f] < 0 ? '' : ` <button type="button" class="link" data-set="rule" data-v="${key}.${f}=-1">무작위로</button>`}</p>`).join('')}
      <p class="note">난이도는 봇일 때만 쓰입니다.</p>
      ${at > 2 ? `<button type="button" data-set="rule" data-v="${i}.sall.${at}">모든 사단장을 이렇게</button>` : ''}`;
  };
  const plat = () => {
    const at = Math.min(view.plat, total - 1);
    return `${choose('소대를 내보낼 사단', 'plat', names.map((x, k) => (n.plats[k] ? `${x} (바꿈)` : x)), at)}
      <p class="note">직접 들어가는 전투에 이 소대가 나갑니다. 사단 여럿이 함께 싸우면 분대를 번갈아 내보냅니다. 습격과 매복에는 분대 둘만 나갑니다.</p>
      ${platoon('rule', `${i}.p.${at}`, n.plats[at], '사단장 따름')}
      <button type="button" data-set="rule" data-v="${i}.pall.${at}">모든 사단의 소대를 이렇게</button>`;
  };
  const sec = ({ army, nation, seat, plat } as Record<string, () => string>)[view.sec] ?? army;
  return wrap(who, !!c.rules, 'rule', `${!who.host ? '' : `${step('rule', '전쟁 기간', `${R.days}일`, 'days', 2, R.days <= 2, R.days >= 120)}
    ${pickOne('rule', '습격과 매복', RAIDS, R.raids, 'raids')}${pct('rule', '지도 포격 세기', R.shell, 'shell', 25, ALL_RANGE.shell)}${pct('rule', '전투 예비대', R.men, 'men', 25, ALL_RANGE.men)}${pct('rule', '전투 제한 시간', R.time, 'time', 25, ALL_RANGE.time)}`}
    ${random('rule', who, i, m.nations[i].short, SECS, R.nations.map((x, k) => `${m.nations[k].short} ${grade(warPower(x) - warPower(base.nations[k]))}`).join(', '))}
    ${nats(who, m.nations.map((x) => x.short), i)}
    <div class="secs">${SECS.map(([k, x]) => `<button type="button" data-set="rule" data-v="sec=${k}" ${press(view.sec === k)}>${x}</button>`).join('')}</div>
    ${sec()}`, i, m.nations[i].short, `<button type="button" data-set="rule" data-v="${i}.same">모든 나라를 ${josa(m.nations[i].short, '과')} 똑같이</button>`);
}
export function quickRulesForm(c: Cfg, who: Who): string {
  if (!who.can.length) return '';
  const R = quickOf(c), i = shown(who), s = R.sides[i];
  return wrap(who, !!c.qrules, 'qrule', `${!who.host ? '' : `${step('qrule', '제한 시간', `${Math.floor(R.time / 60)}분${R.time % 60 ? ` ${R.time % 60}초` : ''}`, 'time', 30, R.time <= 60, R.time >= 900)}
    ${pct('qrule', '참호', R.trench, 'trench', 10, [0, 100])}${pickOne('qrule', '시간대', ['낮', '밤'], Number(R.night), 'night')}`}
    ${random('qrule', who, i, SIDES[i], [], R.sides.map((x, k) => `${SIDES[k]} ${grade(tacPower(x) - tacPower(baseQuick(c.tac, c.attacker).sides[k]))}`).join(', '))}
    ${nats(who, SIDES, i)}
    ${lvPick('qrule', '이 편 봇의 난이도', s.bot, `${i}.bot`, '위 설정 따름')}
    ${step('qrule', '예비대', `${s.tickets}명`, `${i}.tickets`, 5, s.tickets <= 0, s.tickets >= 300)}
    ${tankOk(c.tac, c.attacker, i) ? step('qrule', '전차', s.tanks, `${i}.tanks`, 1, s.tanks <= 0, s.tanks >= 6) : ''}${step('qrule', '포격', s.shells, `${i}.shells`, 1, s.shells <= 0, s.shells >= 9)}${step('qrule', '폭격', s.strikes, `${i}.strikes`, 1, s.strikes <= 0, s.strikes >= 9)}
    ${pickOne('qrule', '봇 병사', QSKILL, s.skill, `${i}.skill`)}${pct('qrule', '병사 체력', s.hp, `${i}.hp`, 25, PCT_RANGE.hp)}${pct('qrule', '재투입 시간', s.wait, `${i}.wait`, 25, PCT_RANGE.wait)}
    ${c.tac === 'raid' || c.tac === 'ambush' ? '<p class="note">습격과 매복에는 앞의 분대 둘만 나가고, 공격 쪽은 분대마다 다섯 명까지입니다.</p>' : ''}
    ${platoon('qrule', `${i}.p`, s.plat, '이 편 따름')}`, i, SIDES[i], `<button type="button" data-set="qrule" data-v="${i}.same">양쪽을 똑같이</button>`);
}
const tplText = (t: Tpl) => `보병 ${t.inf} 전차 ${t.arm} 포병 ${t.art}`;
const lvName = (x: number) => LEVELS[x]?.name ?? '';
const platText = (p: PlatoonRules) => `${p.lv < 0 ? '' : `${lvName(p.lv)}, `}${p.squads.map((q) => q.men.reduce((a, b) => a + b, 0)).join('+')}명`;
/** 손님에게 보여 줄 요약. 기본값에서 바뀐 것만 적는다. */
export function rulesNote(c: Cfg, quick: boolean): string {
  if (quick) {
    const q = c.qrules;
    return q ? `<div class="ops"><b>세부 설정</b><p>제한 시간 ${q.time}초, 참호 ${q.trench}%, ${q.night ? '밤' : '낮'}</p>${q.sides.map((s, i) => `<p>${SIDES[i]}: ${s.bot < 0 ? '' : `봇 ${lvName(s.bot)}, `}예비대 ${s.tickets}명, 전차 ${s.tanks}, 포격 ${s.shells}, 폭격 ${s.strikes}, 봇 병사 ${QSKILL[s.skill]}${s.hp === 100 ? '' : `, 체력 ${s.hp}%`}${s.wait === 100 ? '' : `, 재투입 ${s.wait}%`}${s.plat ? `, 소대 ${platText(s.plat)}` : ''}</p>`).join('')}</div>` : '';
  }
  const m = modeWith(c.mode, c.world, c.size), R = c.rules;
  if (!R) return '';
  const all = [R.raids === 2 ? '' : `습격과 매복 ${RAIDS[R.raids]}`, R.shell === 100 ? '' : `포격 ${R.shell}%`, R.men === 100 ? '' : `전투 예비대 ${R.men}%`, R.time === 100 ? '' : `전투 시간 ${R.time}%`].filter(Boolean);
  return `<div class="ops"><b>세부 설정</b><p>${[`전쟁 기간 ${R.days}일`, ...all].join(', ')}</p>${R.nations.map((n, i) => {
    const more = POWER.filter(([k]) => n[k] !== (k === 'org' ? 90 : k === 'dig' ? (m.holdout === i ? 80 : 30) : 100)).map(([k, label]) => `${label} ${n[k]}%`), seats = Object.keys(n.seats).length, plats = Object.keys(n.plats).length;
    return `<p><strong class="n${i}">${m.nations[i]?.short}</strong> ${[...(n.bot < 0 ? [] : [`봇 ${lvName(n.bot)}`]), ...n.army.filter((u) => u.n).map((u) => `${KIND_NAME[kindOfTpl(u)]} ${u.n} (${tplText(u)})`), `생산력 ${n.prod}%`, `폭격기 ${n.air}`, `재고 ${STOCK[n.stock]}`, `지휘관 ${STAFF[n.staff]}`, ...more, ...(seats ? [`따로 정한 지휘관 ${seats}명`] : []), ...(plats ? [`따로 짠 소대 ${plats}개`] : [])].join(', ')}</p>`;
  }).join('')}</div>`;
}
