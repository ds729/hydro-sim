// 課題の画面：「課題」のページの一覧、課題中の目標（HUD の上）、達成の判定の表示。中身は scenarios.json と sim の judgeScenario から作る。
// 達成の記録と自己ベストはこのブラウザに保存する

import { CROPS, SCENARIOS, scenarioById, type GoalCheck, type Scenario, type Verdict } from '../sim';
import { cropIcon } from './cropicons';
import { icon } from './icons';
import type { Msg } from './bubble';
import { qualityText, yen } from './records';
import { shortName } from './result';
import { readStore, writeStore } from './store';
import { closePage, showApp } from './pages';
import { lead, listHtml } from './rows';

const KEY = 'hydro-sim.tasks';
const $ = (id: string) => document.getElementById(id)!;

export interface TaskRecord {
  cleared: boolean;
  /** 達成したときの最高の score（栽培は品質、診断は正答数、経営は利益） */
  best: number | null;
}

function load(): Record<string, TaskRecord> {
  try {
    const v = JSON.parse(readStore(KEY) ?? 'null');
    if (v && typeof v === 'object') return v;
  } catch { /* 保存値が壊れている・ストレージが使えない */ }
  return {};
}

let records = load();
/** 直近に自己ベストを更新した課題（判定の表示で「更新」と出す） */
let improved: string | null = null;

export const taskRecord = (id: string): TaskRecord | undefined => records[id];
/** 記録が1つもない（初めて開いた）か */
export const noRecords = () => Object.keys(records).length === 0;

/** 終わった課題を記録する（達成したら達成の印と最高の score）。自己ベストを更新したら true */
export function recordTask(id: string, v: Verdict): boolean {
  const r = (records[id] ??= { cleared: false, best: null });
  improved = null;
  if (v.status === 'cleared') {
    r.cleared = true;
    if (v.score !== null && (r.best === null || v.score > r.best)) { r.best = v.score; improved = id; }
  }
  save();
  return improved === id;
}

const save = () => writeStore(KEY, JSON.stringify(records));

/** 課題の記録を消す（初回の案内の印は残す） */
export function clearTasks(): void {
  records = {};
  improved = null;
  save();
}

/** 自己ベストの表示（栽培は等級と品質か、課題の best に合わせて資材費・自動の操作の回数。症状診断は正答数、経営は期間の利益） */
export function bestText(id: string, score: number): string {
  const sc = scenarioById(id), m = sc.mode;
  if (m === 'grow') return sc.best === 'supplies' ? `資材費 ${yen(-score)}` : sc.best === 'autoOps' ? `自動の操作 ${-score} 回` : qualityText(score);
  return m === 'quiz' ? `${score} 問正解` : `利益 ${yen(score)}`;
}

export const MODE: Record<Scenario['mode'], string> = { grow: '栽培', quiz: '症状診断', farm: '経営' };

/** 条件の文と今の値 */
function checkText(c: GoalCheck): [string, string] {
  const v = c.value;
  switch (c.key) {
    case 'harvest': return ['収穫する', v === null ? '育成中' : v ? '収穫' : '収穫できず'];
    case 'grade': return [`等級 ${c.target} 以上`, v === null ? '—' : `${v}`];
    case 'maxSupplies': return [`養液・調整剤 ¥${c.target} 以内`, yen(v as number)];
    case 'minProfit': return [`利益 ${yen(c.target as number)} 以上`, v === null ? '—' : yen(v as number)];
    case 'minScore': return [`${c.target} 問正解`, `${v} 問`];
    case 'days': return [`${c.target} 日回す`, `${v} 日`];
    case 'maxMisses': return [`欠品 ${c.target} 回以内`, `${v} 回`];
    case 'minReputation': return [`評判 ${c.target} 以上`, `${v}`];
    case 'maxManual': return [c.target === 0 ? '養液に手を入れない' : `手の操作 ${c.target} 回まで`, `${v} 回`];
    case 'maxAuto': return [`自動の操作 ${c.target} 回まで`, `${v} 回`];
  }
}

/** 上限の条件（途中で超えたら「だめ」が決まる。超えるまでは「できた」） */
const UPPER: GoalCheck['key'][] = ['maxSupplies', 'maxMisses', 'maxManual', 'maxAuto'];

/** 条件の一覧。左の印は、できた＝チェック・だめ＝ばつ・進行中で未達成＝「・」 */
export function checksHtml(v: Verdict): string {
  return '<ul class="tc">' + v.checks.map(c => {
    const [t, val] = checkText(c), mark = c.ok ? 'ok' : v.status === 'running' && !UPPER.includes(c.key) ? '' : 'ng';
    return `<li class="${mark}"><i>${mark ? icon(mark === 'ok' ? 'check' : 'close', 14, 2.5) : '・'}</i>${t}<span>${val}</span></li>`;
  }).join('') + '</ul>';
}

const STATUS: Record<Verdict['status'], string> = { running: '', cleared: '<b class="ok">達成！</b>', failed: '<b class="ng">未達</b>' };

/** 課題中の目標（HUD の上、#tg）。やめる・もう一度・一覧・終える・ルール（自動制御の課題）のボタンは data-ta で main が受ける */
export function goalHtml(sc: Scenario, v: Verdict): string {
  if (v.status === 'running') {
    const ru = sc.rules ? '<button data-ta="rules" title="自動制御のルールを組む">ルール</button>' : '';
    return `<div class="th"><b>${sc.title}</b><span>${ru}<button data-ta="quit">やめる</button></span></div>${checksHtml(v)}`;
  }
  return `<div class="th"><b>${sc.title}</b>${STATUS[v.status]}</div>${checksHtml(v)}`
    + '<div class="g3 tb"><button data-ta="retry">もう一度</button><button data-ta="list">一覧</button><button data-ta="quit" title="課題を終えて、元の続きに戻る">終える</button></div>';
}

/** 判定のあとの選択肢（ボタンは data-ta） */
export const VERDICT_ACTIONS = '<div class="g3"><button data-ta="retry">もう一度</button><button data-ta="list">課題の一覧</button><button data-ta="quit" title="課題を終えて、元の続きに戻る">元の続きへ</button></div>';

/** 結果の判定（結果の吹き出し・課題の終わりの吹き出し） */
export function verdictHtml(sc: Scenario, v: Verdict): string {
  const head = v.status === 'cleared' ? '達成！' : '未達', best = records[sc.id]?.best;
  const bestLine = best === null || best === undefined ? ''
    : `<small>${improved === sc.id && v.score === best ? '自己ベスト更新：' : '自己ベスト：'}${bestText(sc.id, best)}</small>`;
  return `<div class="tv ${v.status === 'cleared' ? 'ok' : 'ng'}"><b>${head}</b>「${sc.title}」${checksHtml(v)}${bestLine}`
    + (v.status === 'cleared' ? '' : `<div class="jw"><i>ヒント</i>${sc.hint}</div>`)
    + '</div>';
}

/** 課題の終わりの吹き出し（症状診断・経営。栽培は結果の吹き出しに入れる）。「わかった」で閉じて結果を見られる */
export function verdictMsg(sc: Scenario, v: Verdict, onAction: (a: string) => void): Msg {
  return {
    key: `verdict:${sc.id}:${v.status}:${v.score}`, speaker: '課題', tone: 'result', prio: 40, pages: [verdictHtml(sc, v)], actions: VERDICT_ACTIONS,
    on: b => { if (b.dataset.ta) onAction(b.dataset.ta); else return true; },
  };
}

/** 種類・作物・案内や自動制御の有無（HTML） */
function metaText(sc: Scenario): string {
  return [MODE[sc.mode], ...(sc.crop ? [`${cropIcon(sc.crop, 18)}${shortName(CROPS[sc.crop].name)}`] : []), ...(sc.guide ? ['案内つき'] : []), ...(sc.rules ? ['自動制御'] : [])].join('・');
}

/** 上に大きく出す課題：挑戦中の課題、なければまだ達成していない最初の課題。全部達成していればなし */
export function nextTask(recs: Record<string, TaskRecord>, current: string | null): Scenario | undefined {
  return SCENARIOS.find(s => s.id === current) ?? SCENARIOS.find(s => !recs[s.id]?.cleared);
}

/** 課題の一覧を開く。onStart に課題の id を渡す */
export function openTasks(onStart: (id: string) => void, current: string | null): void {
  const done = SCENARIOS.filter(s => records[s.id]?.cleared).length, next = nextTask(records, current);
  const best = (id: string) => { const b = records[id]?.best; return b === null || b === undefined ? '' : `<p class="mu">自己ベスト ${bestText(id, b)}</p>`; };
  const num = (sc: Scenario) => SCENARIOS.indexOf(sc) + 1;
  $('tsp').innerHTML = '<div class="zl">'
    + (next ? `<h3>${next.id === current ? '挑戦中' : '次の課題'}</h3><div class="card nx"><b>${num(next)}. ${next.title}</b><small>${metaText(next)}</small><p>${next.brief}</p>${best(next.id)}`
      + `<button class="on wd" data-id="${next.id}">${next.id === current ? 'はじめからやり直す' : '挑戦する'}</button></div>` : '<div class="card nx"><b>すべて達成しました</b><p>もう一度挑戦して、自己ベストを更新できます。</p></div>')
    + `<h3>${next ? 'ほかの課題' : '課題'}</h3>`
    + listHtml('tasks', SCENARIOS.filter(sc => sc !== next).map(sc => {
      const ok = !!records[sc.id]?.cleared;
      return {
        lead: ok ? lead('check', 'var(--okt)') : `<i class="ld">${num(sc)}</i>`, title: sc.title, sub: metaText(sc), mark: ok ? '達成' : '',
        body: `<p>${sc.brief}</p>${best(sc.id)}<button class="wd" data-id="${sc.id}">${ok ? 'もう一度挑戦する' : '挑戦する'}</button>`,
      };
    }))
    + '<small class="zn">課題の途中で別のモード・作物に変えると、課題をやめて元の続きに戻ります。</small></div>';
  showApp('tasks', `課題 ${done}/${SCENARIOS.length}`);
  for (const b of $('tsp').querySelectorAll<HTMLButtonElement>('button[data-id]')) b.onclick = () => { closePage(); onStart(b.dataset.id!); };
}
