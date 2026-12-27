// 栽培日誌：sim のイベントを文章にする（sim 側は文言を持たない）

import { CROPS, HYDROPONIC, SUPPLIES, type Command, type CropSpec, type DoseSupply, type Factor, type SimEvent } from '../sim';
import { bandState } from './meters';
import { SYMPTOMS, symptomDot, symptomOf } from './symptoms';
import { doseText, isAuto, minuteText } from './rules';

const DOSE: Record<DoseSupply, (amount: number) => string> = {
  fertilizer: a => `肥料を${a}mL追加（ECが上がります）`,
  water: a => `水を${a}L追加（ECが薄まり、液量が増えます）`,
  phDown: () => 'pHダウン剤を投入',
  phUp: () => 'pHアップ剤を投入',
};

export function commandText(c: Command): string {
  if (c.type === 'dose') return DOSE[c.supply](c.amount);
  if (c.type === 'fixPump') return 'ポンプを直した（吸い込み口の詰まりを掃除して動かし直した）';
  const s = HYDROPONIC.compartments.find(d => d.id === c.target)!.initial;
  return `養液を全交換（EC${s.ec.toFixed(1)}・pH${s.ph.toFixed(1)}・${s.water.toFixed(1)}Lに戻りました）`;
}

/** 時刻の表示（1日目 6時） */
const timeText = (hour: number) => `${Math.floor(hour / 24) + 1}日目 ${hour % 24}時`;

/** 観察メモの値の表示（単位つき） */
const VALUE: Record<Factor, [string, string]> = { ec: ['EC', ''], ph: ['pH', ''], water: ['液量', 'L'] };

type Advice = Extract<SimEvent, { kind: 'advice' }>;
type Hypoxia = Extract<SimEvent, { kind: 'hypoxia' }>;

/** 観察メモ（根の酸欠）：溶存酸素 → 原因 → 結果 → 対処 */
export function hypoxiaHtml(e: Hypoxia): string {
  const sy = SYMPTOMS['o2.low'];
  const cause = e.pump ? 'ポンプは回っているが、止まっていた間に減った酸素がまだ戻っていない。' : sy.natural;
  return `<b>${symptomDot('o2.low')}${sy.label}（${sy.name}）</b> 溶存酸素 ${Math.round(e.o2 * 100)}%<small class="jb">飽和に対して</small>`
    + `<div class="jw"><i>原因</i>${cause}</div>`
    + `<div class="jw"><i>結果</i>${sy.look}${e.fit < 0.5 ? '健康度も下がっていく。' : ''}</div>`
    + `<div class="jw"><i>対処</i>${e.pump ? '数時間で戻る。ポンプを止めたままにしない。' : sy.fix}</div>`
    + `<details data-k="${e.hour}o2"><summary>なぜ？</summary>${sy.why}</details>`;
}

/** 観察メモ（なぜ？ログ）：症状・値と適正帯 → 原因 → 結果 → 対処。「なぜ？」を開くと仕組みを出す */
export function adviceHtml(e: Advice, spec: CropSpec): string {
  const sy = symptomOf(e), [label, unit] = VALUE[e.factor], b = spec.bands[e.factor];
  const cause = e.driver
    ? `${timeText(e.driverHour!)}に入れた${SUPPLIES[e.driver].name}が効きすぎた。`
    : sy.natural;
  const fit = Math.round(e.fit * 100);
  return `<b>${symptomDot(`${e.factor}.${e.side}`)}${sy.label}（${sy.name}）</b> ${label} ${e.value.toFixed(2)}${unit}<small class="jb">適正 ${b[1].toFixed(1)}〜${b[2].toFixed(1)}${unit}</small>`
    + `<div class="jw"><i>原因</i>${cause}</div>`
    + `<div class="jw"><i>結果</i>${sy.look}${fit < 1 ? '成長が止まる。' : `成長は ${fit}% 以下の速さに落ちる。`}${e.fit < 0.5 ? '健康度も下がっていく。' : ''}</div>`
    + `<div class="jw"><i>対処</i>${sy.fix}</div>`
    + `<details data-k="${e.hour}${e.factor}"><summary>なぜ？</summary>${sy.why}</details>`;
}

/** 観察メモ以外の記録の文章 */
export function eventText(e: Exclude<SimEvent, Advice | Hypoxia>): string {
  switch (e.kind) {
    case 'start': return `${CROPS[e.crop].name}の栽培開始。EC・pH・液量を適正帯（緑）に保とう。${CROPS[e.crop].note}`;
    case 'command': return commandText(e.command);
    case 'morning':
      return `朝の記録：EC ${e.ec.toFixed(1)}、pH ${e.ph.toFixed(1)}、液量 ${e.water.toFixed(1)}L、生育 ${Math.round(e.growth * 100)}%`;
    case 'outage': return `停電（${e.hours}時間ほど）。照明とポンプが止まった。照明が点く時間帯は育たない`;
    case 'powerBack': return '電気が戻った。照明とポンプが動き出した';
    case 'pumpStop': return 'ポンプが止まった（吸い込み口の詰まり）。養液が循環せず、酸素が減っていく。早めに直す';
  }
}

/** 日誌・通知の表示クラス（o＝気をつけること、d＝定点記録、a＝操作など） */
export const eventClass = (e: SimEvent): string =>
  e.kind === 'advice' || e.kind === 'hypoxia' || e.kind === 'outage' || e.kind === 'pumpStop' ? 'o' : e.kind === 'morning' ? 'd' : 'a';

/** 日誌に出す件数（新しい順。朝の記録は日の見出しに入れるので数えない） */
export const JOURNAL_SIZE = 40;

type Morning = Extract<SimEvent, { kind: 'morning' }>;
const dayOfHour = (hour: number) => Math.floor(hour / 24) + 1;

/** 朝の記録の1行：EC・pH・液量・生育。適正帯の外は色を付ける */
function morningHtml(e: Morning, spec: CropSpec): string {
  const cell = (k: Factor, v: number, digits: number) => `<div class="${bandState(v, spec.bands[k])}"><small>${VALUE[k][0]}</small><b>${v.toFixed(digits)}</b>${VALUE[k][1]}</div>`;
  return `<div class="jm" title="朝0時の値">${cell('ec', e.ec, 2)}${cell('ph', e.ph, 2)}${cell('water', e.water, 2)}<div><small>生育</small><b>${Math.round(e.growth * 100)}</b>%</div></div>`;
}

/** 日誌：日ごとにまとめ、新しい日から。日の見出しの下に朝の記録、続けてその日の出来事を新しい順に */
export function journalHtml(log: readonly SimEvent[], spec: CropSpec): string {
  const days = new Map<number, { morning?: Morning; rows: string[] }>();
  const at = (d: number) => { let v = days.get(d); if (!v) days.set(d, v = { rows: [] }); return v; };
  let n = 0;
  for (let i = log.length - 1; i >= 0 && n < JOURNAL_SIZE; i--) {
    const e = log[i], day = at(dayOfHour(e.hour));
    if (e.kind === 'morning') { day.morning = e; continue; }
    n++;
    // 続けて起きた自動の操作は1件にまとめる（悪い設定では数千回になり、観察メモが押し出されるため）
    if (isAuto(e)) {
      let j = i;
      while (j > 0 && isAuto(log[j - 1])) j--;
      day.rows.push(autoHtml(log.slice(j, i + 1) as Extract<SimEvent, { kind: 'command' }>[]));
      i = j;
      continue;
    }
    const body = e.kind === 'advice' ? adviceHtml(e, spec) : e.kind === 'hypoxia' ? hypoxiaHtml(e) : eventText(e);
    day.rows.push(row(eventClass(e), `${e.hour % 24}時`, body));
  }
  return [...days].map(([d, v]) => `<section class="jd"><h3>${d}日目</h3><div class="card">${v.morning ? morningHtml(v.morning, spec) : ''}${v.rows.join('')}</div></section>`).join('');
}

const row = (cls: string, time: string, body: string) => `<div class="jn ${cls}"><small class="jh">${time}</small><div>${body}</div></div>`;

/** 自動制御ルールの操作（続けて起きた分をまとめる）：時刻・回数・資材ごとの合計・動いた行 */
function autoHtml(es: Extract<SimEvent, { kind: 'command' }>[]): string {
  const first = es[0], last = es.at(-1)!, rows = [...new Set(es.map(e => e.rule! + 1))].sort((a, b) => a - b);
  // 日は見出しにあるので時刻だけ（前の日から続くときは始まりの日も）
  const a = minuteText(first.minute!), b = minuteText(last.minute!), clock = (t: string) => t.split(' ')[1], sameDay = a.split(' ')[0] === b.split(' ')[0];
  if (es.length === 1) return row('u', clock(a), `自動（行${rows[0]}）：${commandText(first.command)}`);
  const sum = new Map<DoseSupply, [number, number]>();
  for (const e of es) if (e.command.type === 'dose') {
    const v = sum.get(e.command.supply) ?? [0, 0];
    sum.set(e.command.supply, [v[0] + e.command.amount, v[1] + 1]);
  }
  const parts = [...sum].map(([k, [q, m]]) => (SUPPLIES[k].unit === '回' ? `${SUPPLIES[k].name} ${m}回` : `${doseText(k, q)}（${m}回）`));
  return row('u', `${sameDay ? clock(a) : a}〜${clock(b)}`, `自動の操作 ×${es.length}（行${rows.join('・')}）：${parts.join('、')}`);
}
