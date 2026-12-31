// 図鑑：作物・症状・資材と費用・設備・イベント・記録。中身は crops.json・symptoms.json・supplies.json・business.json・facility.json と、
// 説明文と数値の出典の状態を持つ zukan.json から作る。見たかどうかと自己ベストはこのブラウザに保存する

import zukanJson from '../data/zukan.json';
import { BUSINESS, CROPS, FACILITY, SCENARIOS, SUPPLIES, type EquipmentId, type Factor, type SupplyId } from '../sim';
import { clearBests, getBests, qualityText, yen } from './records';
import { cropIcon, youngIcon } from './cropicons';
import type { IconName } from './icons';
import { lead, listHtml, type Row } from './rows';
import { shortName } from './result';
import { readStore, writeStore } from './store';
import { SYMPTOMS, symptomDot } from './symptoms';
import { bestText, clearTasks, MODE, taskRecord } from './tasks';
import { showApp } from './pages';

/** 出典の状態：確認済み・推定・未確認（一般的な目安）・ゲーム都合 */
export type SourceStatus = 'checked' | 'estimate' | 'unverified' | 'game';
export interface SourceNote { s: SourceStatus; refs?: string[]; note?: string }
interface Value extends SourceNote { label: string; value: string }
interface Entry { id: string; icon: IconName; name?: string; note: string; fix?: string; values: Value[] }
type CropKey = 'days' | 'ec' | 'ph' | 'water' | 'yield' | 'price' | 'seed';

export interface ZukanData {
  status: Record<SourceStatus, { label: string; desc: string }>;
  refs: Record<string, string>;
  crops: Record<string, Record<CropKey, SourceNote>>;
  symptoms: Record<string, SourceNote>;
  supplies: (Entry & { id: SupplyId })[];
  costs: Value[];
  equipment: Entry[];
  equipmentBusiness: Record<EquipmentId, { icon: IconName; price: SourceStatus; effect: SourceStatus }>;
  events: Entry[];
}
export const ZUKAN = zukanJson as unknown as ZukanData;

const KEY = 'hydro-sim.seen';
export type Tab = 'crops' | 'symptoms' | 'supplies' | 'equipment' | 'events' | 'records';
/** 見た記録を残すタブ（設備は経営モードで買ったもの、イベントは起きたもの） */
type SeenTab = Exclude<Tab, 'records'>;
const SEEN_TABS: SeenTab[] = ['crops', 'symptoms', 'supplies', 'equipment', 'events'];
const TABS: [Tab, string][] = [['crops', '作物'], ['symptoms', '症状'], ['supplies', '資材・費用'], ['equipment', '設備'], ['events', 'イベント'], ['records', '自己ベスト']];
const $ = (id: string) => document.getElementById(id)!;

/** 帯の表示 [要因, 表示名, 単位] */
const BANDS: [Factor, string, string][] = [['ec', 'EC', ''], ['ph', 'pH', ''], ['water', '液量', 'L']];

function load(): Record<SeenTab, string[]> {
  const out = Object.fromEntries(SEEN_TABS.map(t => [t, [] as string[]])) as Record<SeenTab, string[]>;
  try {
    const v = JSON.parse(readStore(KEY) ?? 'null');
    // 前の版の保存値（作物・症状だけ）も読む
    for (const t of SEEN_TABS) if (Array.isArray(v?.[t])) out[t] = v[t];
  } catch { /* 保存値が壊れている・ストレージが使えない */ }
  return out;
}

const seen = load();

/** 見たことを記録する（作物は育て始めたとき、症状は観察メモ・診断の答え合わせ、資材は使ったとき、設備は買ったとき、イベントは起きたとき） */
export function markSeen(tab: SeenTab, id: string): void {
  if (seen[tab].includes(id)) return;
  seen[tab].push(id);
  writeStore(KEY, JSON.stringify(seen));
}

/** 記録（sim の log）の新しい分から、図鑑に載せるもの（資材・設備・イベント）を拾う */
export function markSeenFromLog(entries: readonly { kind: string; [k: string]: unknown }[]): void {
  for (const e of entries) {
    const c = e.command as { type: string; supply?: string; item?: string } | undefined;
    if (e.kind === 'command' && c) {
      if (c.type === 'dose' && c.supply) markSeen('supplies', c.supply);
      else if (c.type === 'replaceSolution') markSeen('supplies', 'solution');
      else if (c.type === 'buy' && c.item) markSeen('equipment', c.item);
    } else if (e.kind === 'outage' || e.kind === 'pumpStop' || e.kind === 'offer') markSeen('events', e.kind);
    else if ((e.kind === 'delivery' && e.cause) || e.kind === 'contractLost') markSeen('events', 'miss');
    else if (e.kind === 'hypoxia') markSeen('symptoms', 'o2.low');
  }
}

// ---- 出典の状態 ----

/** 出典の番号の表示（R は経営の数値の調査） */
const refLabel = (r: string) => (r === 'R' ? '[調査]' : `[${r}]`);
/** 今描いている項目で使った出典（項目の終わりに一覧を出す） */
const used = new Set<string>();

/** 出典の状態の小さな札と出典の番号 */
function chip(n: SourceNote): string {
  for (const r of n.refs ?? []) used.add(r);
  return `<i class="sx ${n.s}" title="${ZUKAN.status[n.s].desc}">${ZUKAN.status[n.s].label}</i>${(n.refs ?? []).map(refLabel).join('')}`;
}

/** 数値の表の1行：名前・値・札（と補足） */
const valueLine = (label: string, value: string, n: SourceNote) => `<div><span>${label}</span><b>${value}</b><span>${chip(n)}</span>${n.note ? `<small>${n.note}</small>` : ''}</div>`;
const table = (rows: string) => (rows ? `<div class="vt">${rows}</div>` : '');
/** 「見た目」「対処」などの見出し付きの1段落 */
const para = (label: string, text: string) => `<div class="jw"><i>${label}</i>${text}</div>`;

/** 値の文字列の {名前} を、データから作った値に置き換える（数値を2か所に持たない） */
export function fill(text: string, id?: string): string {
  const L = FACILITY.light, ch = BUSINESS.channels, C = FACILITY.control;
  /** 入れてから m 分で混ざる割合 %（時定数の1次遅れ） */
  const mixed = (m: number) => Math.round((1 - Math.exp(-m / C.mixTauMin)) * 100);
  const vars: Record<string, string> = {
    price: id && id in SUPPLIES ? `${SUPPLIES[id as SupplyId].pricePerUnit}円/${SUPPLIES[id as SupplyId].unit}` : '',
    medium: `1トレイ ${BUSINESS.mediumYenPerTray}円`,
    power: `棚1台（8トレイ）1日 ${BUSINESS.powerYenPerRackDay}円`,
    packDirect: `100g あたり ${ch.direct.packYenPer100g}円`,
    packOther: `100g あたり ${ch.restaurant.packYenPer100g}円・${ch.wholesale.packYenPer100g}円`,
    rent: `月 ${BUSINESS.rentPerMonth.toLocaleString()}円`,
    channels: `飲食店 ${ch.restaurant.priceMult}・卸 ${ch.wholesale.priceMult}`,
    lightHours: `${L.on}時〜${L.off}時（${L.off - L.on}時間）`,
    darkRatio: `昼の ${L.darkUptakeRatio} 倍`,
    outage: `平均 ${FACILITY.outage.meanIntervalDays}日に1回・${FACILITY.outage.hours[0]}〜${FACILITY.outage.hours[1]}時間`,
    pump: `ポンプ1台あたり平均 ${FACILITY.pump.meanIntervalDays}日に1回`,
    mixTau: `${C.mixTauMin}分（1時間で ${mixed(60)}%・2時間で ${mixed(120)}% 混ざる）`,
    mixTauStopped: `${C.mixTauStoppedMin}分（${C.mixTauStoppedMin / 60}時間）`,
    sensorInterval: `${C.sensorIntervalMin}分ごと`,
    stepMin: `${C.stepMin}分ごと`,
  };
  return text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

const values = (e: { id?: string; values: Value[] }) => e.values.map(v => valueLine(v.label, fill(v.value, e.id), v)).join('');

/** 1項目。中身を作る間に使った出典を、終わりに並べる */
function entry(on: boolean, r: Omit<Row, 'body' | 'dim'>, body: () => string): Row {
  used.clear();
  const html = body(), refs = [...used].sort((a, b) => (a === 'R' ? 1 : b === 'R' ? -1 : +a - +b));
  return { ...r, mark: on ? r.mark : '', dim: !on, body: html + (refs.length ? `<div class="rf"><b>出典</b>${refs.map(x => `<br>${refLabel(x)} ${ZUKAN.refs[x]}`).join('')}</div>` : '') };
}

// ---- タブの中身 ----

function cropHtml(): string {
  return listHtml('zk', Object.entries(CROPS).map(([id, c]) => {
    const z = ZUKAN.crops[id], b = BUSINESS.crops[id];
    return entry(seen.crops.includes(id), { lead: `<i class="ld">${cropIcon(id, 26)}</i>`, title: shortName(c.name), sub: `収穫まで ${c.days}日`, mark: '育てた' }, () =>
      `<div class="yg"><span>${youngIcon(id, 40)}<b>収穫する姿</b></span><span>${cropIcon(id, 40)}<b>大きく育った姿</b></span></div>`
      + `<p>マイクログリーン（若い芽を食べる野菜）として育て、${c.part}を刈り取る。大きく育った姿は、何の植物かの目印。</p><p>${c.note}</p>` + table(valueLine('収穫まで', `${c.days}日`, z.days)
        + BANDS.map(([k, label, unit]) => valueLine(`${label} 適正`, `${c.bands[k][1].toFixed(1)}〜${c.bands[k][2].toFixed(1)}${unit}`, z[k])).join('')
        + valueLine('1トレイの収量', `${c.yieldG}g`, z.yield) + valueLine('直売の単価', `${c.pricePer100g.toLocaleString()}円/100g`, z.price)
        + valueLine('種（1トレイ）', `${b.seedG}g・${Math.round(b.seedG * b.seedYenPerG)}円`, z.seed)));
  }));
}

function symptomHtml(): string {
  return listHtml('zk', Object.entries(SYMPTOMS).map(([id, s]) => entry(seen.symptoms.includes(id), { lead: `<i class="ld">${symptomDot(id)}</i>`, title: s.name, sub: s.label, mark: '見た' }, () =>
    para('見た目', s.look) + para('原因', s.natural) + para('なぜ', `${s.why} ${chip(ZUKAN.symptoms[id])}`)
    + para('対処', s.fix + (s.tools.length ? `<small>使う資材：${s.tools.map(t => SUPPLIES[t].name).join('・')}</small>` : '')))));
}

function supplyHtml(): string {
  return listHtml('zk', [
    ...ZUKAN.supplies.map(e => entry(seen.supplies.includes(e.id), { lead: lead(e.icon, `var(--t-${e.id})`), title: SUPPLIES[e.id].name, mark: '使った' }, () => `<p>${e.note}</p>${table(values(e))}`)),
    entry(true, { lead: lead('yen'), title: '費用', sub: '1トレイ・経営モード' }, () =>
      `<p>栽培モードの結果画面と経営モードの損益で同じ値を使う。</p>${table(ZUKAN.costs.map(v => valueLine(v.label, fill(v.value), v)).join(''))}`),
  ]);
}

function equipmentHtml(): string {
  const basic = ZUKAN.equipment.map(e => entry(true, { lead: lead(e.icon), title: e.name! }, () => `<p>${e.note}</p>${e.fix ? para('コツ', e.fix) : ''}${table(values(e))}`));
  const biz = (Object.entries(BUSINESS.equipment) as [EquipmentId, (typeof BUSINESS.equipment)[EquipmentId]][]).map(([id, q]) => {
    const z = ZUKAN.equipmentBusiness[id];
    return entry(seen.equipment.includes(id), { lead: lead(z.icon), title: q.name, sub: `${q.price.toLocaleString()}円`, mark: '買った' }, () => `<p>${q.note}</p>`
      + table(valueLine('価格', `${q.price.toLocaleString()}円（${q.lifeMonths}か月で償却）`, { s: z.price, refs: z.price === 'game' ? [] : ['R'] })
        + valueLine('効き目の数値', '', { s: z.effect })));
  });
  return `<h3>栽培の設備</h3>${listHtml('zk', basic)}<h3>経営モードで買える設備</h3>${listHtml('zk', biz)}`;
}

function eventHtml(): string {
  return listHtml('zk', ZUKAN.events.map(e => entry(e.id === 'night' || seen.events.includes(e.id), { lead: lead(e.icon), title: e.name!, mark: e.id === 'night' ? '' : '起きた' }, () =>
    `<p>${e.note}</p>${para('対処', e.fix!)}${table(values(e))}`)));
}

function recordHtml(): string {
  const b = getBests(), done = SCENARIOS.filter(s => taskRecord(s.id)?.cleared).length;
  const tasks = SCENARIOS.map((sc, i) => {
    const r = taskRecord(sc.id), best = r?.best !== null && r?.best !== undefined ? bestText(sc.id, r.best) : r?.cleared ? '達成' : '—';
    return `<tr class="${r?.cleared ? '' : 'un'}"><td>${i + 1}. ${sc.title}<small>${MODE[sc.mode]}</small></td><td>${r?.cleared ? '✓ ' : ''}${best}</td></tr>`;
  }).join('');
  const grow = Object.entries(CROPS).map(([id, c]) => {
    const g = b.grow[id];
    return `<tr class="${g ? '' : 'un'}"><td>${cropIcon(id, 18)}${shortName(c.name)}${g ? `<small>収穫 ${g.harvests}回</small>` : ''}</td>`
      + `<td>${g ? `${qualityText(g.quality)}<br>利益 ${yen(g.profit)}` : '—'}</td></tr>`;
  }).join('');
  const auto = Object.entries(CROPS).map(([id, c]) => {
    const a = b.auto[id];
    return `<tr class="${a ? '' : 'un'}"><td>${cropIcon(id, 18)}${shortName(c.name)}${a ? `<small>無人で収穫 ${a.runs}回</small>` : ''}</td>`
      + `<td>${a ? `${qualityText(a.quality)}${a.supplies !== null ? `<br>S の最少：資材費 ${yen(a.supplies)}・操作 ${a.ops}回` : ''}` : '—'}</td></tr>`;
  }).join('');
  const q = b.quiz, f = b.farm;
  return `<h3>課題 ${done}/${SCENARIOS.length}</h3><table class="card zr">${tasks}</table>`
    + `<h3>栽培（自由に遊んだとき）</h3><table class="card zr">${grow}</table>`
    + `<h3>自動制御（ルールだけで収穫したとき）</h3><table class="card zr">${auto}</table>`
    + `<h3>症状診断・経営（自由に遊んだとき）</h3><table class="card zr">`
    + `<tr class="${q ? '' : 'un'}"><td>診断の最高の正答数${q ? `<small>${q.plays}周</small>` : ''}</td><td>${q ? `${q.best}/${q.of} 問` : '—'}</td></tr>`
    + `<tr class="${f ? '' : 'un'}"><td>最高の月の利益${f ? `<small>${f.month}か月目</small>` : ''}</td><td>${f ? yen(f.monthProfit) : '—'}</td></tr>`
    + `<tr class="${f ? '' : 'un'}"><td>評判の最高</td><td>${f ? f.reputation : '—'}</td></tr></table>`
    + '<p><small>記録はこのブラウザにだけ残ります（ほかの人とは比べません）。</small></p><button id="zclr" class="wd">記録を消す</button>';
}

const BODY: Record<Tab, () => string> = { crops: cropHtml, symptoms: symptomHtml, supplies: supplyHtml, equipment: equipmentHtml, events: eventHtml, records: recordHtml };
/** タブの見出しの「見た数/全部」 */
const TOTAL: Record<SeenTab, () => number> = {
  crops: () => Object.keys(CROPS).length, symptoms: () => Object.keys(SYMPTOMS).length, supplies: () => ZUKAN.supplies.length,
  equipment: () => Object.keys(BUSINESS.equipment).length, events: () => ZUKAN.events.length - 1,
};
const count = (t: Tab) => (t === 'records' ? '' : ` <small>${seen[t].filter(id => t !== 'events' || id !== 'night').length}/${TOTAL[t]()}</small>`);

/** 札の意味 */
const legend = () => '<div class="zlg"><b>数値の札</b>' + (Object.keys(ZUKAN.status) as SourceStatus[]).map(k => `<br>${chip({ s: k })} ${ZUKAN.status[k].desc}`).join('') + '</div>';

/** 図鑑を開く */
export function openZukan(tab: Tab = 'crops'): void {
  $('zp').innerHTML = `<div class="g3 zt">${TABS.map(([t, label]) => `<button data-t="${t}" class="${t === tab ? 'on' : ''}">${label}${count(t)}</button>`).join('')}</div>`
    + `<div class="zl">${BODY[tab]()}${tab === 'records' ? '' : legend()}</div>`
    + '<small class="zn">※簡略化したモデルです。数値の確かさは札（確認済み・推定・未確認・ゲーム都合）で示しています。</small>';
  showApp('zukan');
  for (const b of $('zp').querySelectorAll<HTMLButtonElement>('button[data-t]')) b.onclick = () => openZukan(b.dataset.t as Tab);
  const clr = document.getElementById('zclr');
  if (clr) clr.onclick = () => {
    if (!confirm('課題の達成と自己ベストを消しますか？（図鑑の「見た」は残ります）')) return;
    clearTasks();
    clearBests();
    openZukan('records');
  };
}
