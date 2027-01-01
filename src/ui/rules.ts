import { tankOk } from '../sim/bridge';
import { modeWith } from '../sim/modes';
import { DIV_MAX, PRESETS, KIND_NAME, TPL_MAX, UNIT_MAX, armyCount, kindOfTpl, tplStats } from '../sim/rules';
import { josa } from '../sim/text';
import type { Tpl, Unit } from '../sim/types';
import { isPreset, view } from './rulesEdit';
import type { Cfg } from './session';
import { press } from './shell';

/** 세부 설정 화면. 단추의 data-v가 곧 바꿀 내용이라 방장과 혼자 하기가 같은 코드를 쓴다. */
const STOCK = ['없음', '보통', '넉넉'], STAFF = ['서투름', '보통', '정예'], QSKILL = ['신병', '보통', '정예'], SIDES = ['벨로아', '카르덴'];
const step = (set: string, label: string, v: string | number, key: string, by: number, lo: boolean, hi: boolean) =>
  `<div class="step"><span>${label}</span><button type="button" data-set="${set}" data-v="${key}:${-by}" aria-label="${label} 줄이기"${lo ? ' disabled' : ''}>−</button><b>${v}</b><button type="button" data-set="${set}" data-v="${key}:${by}" aria-label="${label} 늘리기"${hi ? ' disabled' : ''}>+</button></div>`;
const pickOne = (set: string, label: string, names: string[], cur: number, key: string) =>
  `<div class="step"><span>${label}</span><div class="chips">${names.map((n, i) => `<button type="button" data-set="${set}" data-v="${key}=${i}" ${press(i === cur)}>${n}</button>`).join('')}</div></div>`;
const wrap = (on: boolean, set: string, body: string) => `<fieldset class="rules"><legend>세부 설정</legend>
  <div class="chips fit"><button type="button" data-set="${set}" data-v="off" ${press(!on)}>기본값</button><button type="button" data-set="${set}" data-v="on" ${press(on)}>직접 정하기</button></div>${body}</fieldset>`;

export function rulesForm(c: Cfg): string {
  const R = c.rules, m = modeWith(c.mode, c.world);
  if (!R) return wrap(false, 'rule', '');
  const i = view.tab < R.nations.length ? view.tab : 0, n = R.nations[i], total = armyCount(n), full = total >= DIV_MAX;
  const unit = (t: Unit, k: number) => {
    const s = tplStats(t), key = `${i}.u.${k}`;
    return `<div class="tpl"><h4>편제 ${k + 1}: ${KIND_NAME[kindOfTpl(t)]}${n.army.length > 1 ? `<button type="button" data-set="rule" data-v="${i}.del.${k}"${total - t.n < 1 ? ' disabled' : ''}>없애기</button>` : ''}</h4>
      ${step('rule', '사단 수', `${t.n}개`, `${key}.n`, 1, t.n <= 0 || total <= 1, full)}
      ${step('rule', '보병 대대', t.inf, `${key}.inf`, 1, t.inf <= 1, t.inf >= TPL_MAX.inf)}${step('rule', '전차 대대', t.arm, `${key}.arm`, 1, t.arm <= 0, t.arm >= TPL_MAX.arm)}${step('rule', '포병 대대', t.art, `${key}.art`, 1, t.art <= 0, t.art >= TPL_MAX.art)}
      <p class="note">사단 하나가 공격 ${s.atk}, 방어 ${s.def}, 채우는 비용 ${s.cost}${s.fast ? ', 이동 빠름' : ''}</p></div>`;
  };
  return wrap(true, 'rule', `${step('rule', '전쟁 기간', `${R.days}일`, 'days', 2, R.days <= 6, R.days >= 90)}
    <div class="chips fit nat">${m.nations.map((x, q) => `<button type="button" class="n${q}" data-set="rule" data-v="tab=${q}" ${press(q === i)}>${x.short}</button>`).join('')}</div>
    <p class="note">${m.nations[i].short} 사단 ${total}개 (최대 ${DIV_MAX}개)</p>
    <div class="chips">${PRESETS.map((p) => `<button type="button" data-set="rule" data-v="${i}.preset=${p.id}" ${press(isPreset(n.army, p))}>${p.name}</button>`).join('')}</div>
    ${n.army.map(unit).join('')}
    ${n.army.length < UNIT_MAX ? `<button type="button" data-set="rule" data-v="${i}.add"${full ? ' disabled' : ''}>편제 추가</button>` : ''}
    ${step('rule', '생산력', `${n.prod}%`, `${i}.prod`, 25, n.prod <= 25, n.prod >= 400)}
    ${step('rule', '폭격기 한도', n.air, `${i}.air`, 1, n.air <= 0, n.air >= 6)}
    ${pickOne('rule', '시작 재고', STOCK, n.stock, `${i}.stock`)}${pickOne('rule', '지휘관', STAFF, n.staff, `${i}.staff`)}
    <button type="button" data-set="rule" data-v="${i}.same">모든 나라를 ${josa(m.nations[i].short, '과')} 똑같이</button>`);
}
export function quickRulesForm(c: Cfg): string {
  const R = c.qrules;
  if (!R) return wrap(false, 'qrule', '');
  return wrap(true, 'qrule', `${step('qrule', '제한 시간', `${Math.floor(R.time / 60)}분${R.time % 60 ? ` ${R.time % 60}초` : ''}`, 'time', 30, R.time <= 90, R.time >= 600)}
    ${R.sides.map((s, i) => `<div class="tpl"><h4>${SIDES[i]}</h4>${step('qrule', '예비대', `${s.tickets}명`, `${i}.tickets`, 5, s.tickets <= 0, s.tickets >= 150)}
      ${tankOk(c.tac, c.attacker, i) ? step('qrule', '전차', s.tanks, `${i}.tanks`, 1, s.tanks <= 0, s.tanks >= 4) : ''}${step('qrule', '포격', s.shells, `${i}.shells`, 1, s.shells <= 0, s.shells >= 9)}${step('qrule', '폭격', s.strikes, `${i}.strikes`, 1, s.strikes <= 0, s.strikes >= 5)}${pickOne('qrule', '봇 병사', QSKILL, s.skill, `${i}.skill`)}</div>`).join('')}`);
}
const tplText = (t: Tpl) => `보병 ${t.inf} 전차 ${t.arm} 포병 ${t.art}`;
/** 손님에게 보여 줄 요약 */
export function rulesNote(c: Cfg, quick: boolean): string {
  if (quick) return c.qrules ? `<div class="ops"><b>세부 설정</b><p>제한 시간 ${c.qrules.time}초</p>${c.qrules.sides.map((s, i) => `<p>${SIDES[i]}: 예비대 ${s.tickets}명, 전차 ${s.tanks}, 포격 ${s.shells}, 폭격 ${s.strikes}, 봇 병사 ${QSKILL[s.skill]}</p>`).join('')}</div>` : '';
  const m = modeWith(c.mode, c.world);
  return c.rules ? `<div class="ops"><b>세부 설정</b><p>전쟁 기간 ${c.rules.days}일</p>${c.rules.nations.map((n, i) => `<p><strong class="n${i}">${m.nations[i]?.short}</strong> ${n.army.filter((u) => u.n).map((u) => `${KIND_NAME[kindOfTpl(u)]} ${u.n} (${tplText(u)})`).join(', ')}, 생산력 ${n.prod}%, 폭격기 ${n.air}, 재고 ${STOCK[n.stock]}, 지휘관 ${STAFF[n.staff]}</p>`).join('')}</div>` : '';
}
