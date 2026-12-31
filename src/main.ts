// 画面の組み立てとメインループ。sim は固定タイムステップ（1 tick ＝ 1時間）で進め、描画は毎フレーム

import './ui/style.css';
import {
  applyCommand, autoCount, BUSINESS, totals, createFarm, createSim, CROPS, farmTick, judgeScenario, manualCount, scenarioById, startOutage, setRules, startScenario, stopPump, templateRules, tick,
  type Command, type Rule, type FarmCommand, type FarmState, type ScenarioRun, type SimState, type Verdict,
} from './sim';
import { PRESETS, type PresetName, type Rect } from './render/camera';
import { modelStatus } from './render/models';
import { View, type Quality } from './render/view';
import { Hud } from './ui/hud';
import { resultMsg, shortName } from './ui/result';
import { mountLook, type Look } from './ui/look';
import { mountQuality } from './ui/quality';
import { mountTools } from './ui/tools';
import { QuizPanel } from './ui/quiz';
import { FarmPanel } from './ui/farm';
import { markSeen, markSeenFromLog, openZukan, type Tab } from './ui/zukan';
import { recordFarm, recordGrow, recordQuiz } from './ui/records';
import { alarmed, alarmHtml, alarmMsg, alarms, type Alarm } from './ui/alarm';
import { Sound, soundsOf } from './ui/sound';
import { goalHtml, noRecords, openTasks, recordTask, VERDICT_ACTIONS, verdictHtml, verdictMsg } from './ui/tasks';
import { Guide } from './ui/guide';
import { RulePanel, activeRules, loadRuleSet } from './ui/rules';
import { onMeter } from './ui/meters';
import { closePage, drawTabs, markApp, openTab, pageOpen, registerApps, showApp, type TabId } from './ui/pages';
import { cropIcon } from './ui/cropicons';
import { icon } from './ui/icons';
import { SpeedButton } from './ui/speed';
import { Sheet } from './ui/sheet';
import { Bubble } from './ui/bubble';
import { Notices } from './ui/notice';
import { Feed } from './ui/feed';
import { clearSave, load as loadSave, save as saveGame } from './ui/save';

const $ = (id: string) => document.getElementById(id)!;
const app = $('app');
/** スマホ用レイアウト（style.css の @media と同じ条件） */
const MOBILE = matchMedia('(max-width:720px),(max-height:500px)');
/** 横向きスマホ：左端にタブと日数・メーター、右端に道具（style.css と同じ条件） */
const LAND = matchMedia('(max-height:500px) and (min-aspect-ratio:4/3)');
/** 横長の大きい画面（PC・iPad の横・開いた iPhone Duo の横）：操作盤を右の列に置き、詳細は開いたまま（style.css と同じ条件） */
const WIDE = matchMedia('(min-width:900px) and (min-height:501px) and (min-aspect-ratio:6/5)');

/** 栽培モードで停電・ポンプの停止を起こすか（「その他」の「イベント」。既定はなし。このブラウザに保存） */
const EVENTS_KEY = 'hydro-sim.events';
let growEvents = false;
try { growEvents = localStorage.getItem(EVENTS_KEY) === '1'; } catch { /* 保存できない環境では既定のまま */ }
/** イベントの乱数のシード（画面では毎回変える。同じ日に同じことが起きないように） */
const newSeed = () => (Math.random() * 2 ** 32) >>> 0;

/** 保存先（このブラウザの localStorage。使えない環境では保存しない） */
const store = (() => { try { return localStorage; } catch { return null; } })();
/** 前回の続き（v1.3）。遊んでいる途中で閉じても、次に開いたときにここから */
const saved = store ? loadSave(store) : null;

let s: SimState = saved?.s ?? createSim({ crop: saved?.crop, events: growEvents, seed: newSeed(), rules: activeRules(loadRuleSet()) });
/** 1秒あたりに進める時間（h） */
let speed = 4;
/** HUD を描き直す必要があるか */
let dirty = true;
let resultShown = false;

const view = new View($('cv') as HTMLCanvasElement);
/** 下の吹き出し（案内・観察メモ・警報・結果・課題の判定）と、流れて消える通知（操作・朝の記録など） */
const bubble = new Bubble({ speed: () => speed, setSpeed: v => setSpeed(v), onChange: () => {
  // 時間を止める知らせ（警報・結果・案内）が新しく来たら、引き出しを閉じて読めるようにする
  const m = bubble.current, key = m?.key ?? '';
  if (m?.pause && key !== bubbleKey && sheet.open) sheet.toggle(false);
  bubbleKey = key;
  layout();
} });
let bubbleKey = '';
const notices = new Notices($('nt'));
const hud = new Hud(e => {
  markSeen('symptoms', `${e.factor}.${e.side}`);
  // 観察メモが増えたら、記録のタブに点を付ける
  markApp('journal');
});
markSeen('crops', s.crop.id);

type Mode = 'grow' | 'quiz' | 'farm';
let mode: Mode = 'grow';

/** 症状診断モード。診断中は栽培を止め、栽培の状態はそのまま残す */
const quiz = new QuizPanel(() => setMode('grow'));
/** 経営モード。栽培モードとは別の状態（FarmState）で、モードを切り替えても続きから。月を締めたら時間を止める */
const farm = new FarmPanel(saved?.farm ?? createFarm({ events: true, seed: newSeed() }), l => {
  setSpeed(0);
  // 自己ベスト（課題の経営は課題の記録に残すので数えない）
  if (!task) recordFarm(l.month, totals(l).profit, farm.state.reputation);
});

/** 道具の操作。経営モードでは選んでいる棚に効かせる */
function send(c: Command) {
  if (mode === 'farm') { if (farm.send({ ...c, target: farm.rackId() })) dirty = true; }
  else if (mode === 'grow' && applyCommand(s, c)) dirty = true;
}

/** モードを切り替える（栽培・症状診断・経営）。seed は診断の問題の乱数 */
function setMode(m: Mode, seed = Date.now()) {
  if (task && m !== scenarioById(task.id).mode) endTask();
  if (m === 'quiz') quiz.start(seed); else quiz.stop();
  if (m !== 'farm') farm.closeBook();
  // 吹き出し・通知は前のモードの物なので消す（案内は課題が受け持つ）
  if (m !== mode) { bubble.clear(['guide']); notices.clear(); }
  mode = m;
  app.classList.toggle('qm', m === 'quiz');
  app.classList.toggle('fm', m === 'farm');
  for (const [k, b] of modeBtns) b.classList.toggle('on', k === m);
  dock();
  drawTabs();
  setToolScale(m === 'farm' ? BUSINESS.slotsPerRack : 1);
  goCam(m === 'quiz' ? '寄り' : '全景');
  dirty = true;
}
const modeBtns = ([['grow', '栽培'], ['quiz', '症状診断'], ['farm', '経営']] as const).map(([k, label]) => {
  const b = document.createElement('button');
  b.textContent = label;
  if (k === 'grow') b.className = 'on';
  b.onclick = () => {
    if (k === mode) return;
    setMode(k);
    // ページを閉じて新しいモードの 3D を見せる
    closePage();
  };
  $('md').appendChild(b);
  return [k, b] as const;
});

/** 栽培の状態を差し替える（始め直す・課題を始める・課題をやめて元に戻す） */
function setSim(next: SimState) {
  s = next;
  markSeen('crops', s.crop.id);
  hud.setCrop();
  markCrop();
  // 終わった状態に戻したときは結果を出し直さない
  resultShown = !!s.result;
  bubble.clear(['guide']);
  notices.clear();
  dirty = true;
}

/** 始め直す。作物を省くと今の作物のまま。課題中なら課題をやめる */
function restart(crop = s.crop.id) {
  if (task) endTask();
  setSim(createSim({ crop, events: growEvents, seed: newSeed(), rules: activeRules(rules.set) }));
}

// 作物の選択（「その他」）。育てている途中で変えるときは確かめる
const cropBtns = Object.entries(CROPS).map(([id, c]) => {
  const b = document.createElement('button');
  b.className = 'nm';
  b.innerHTML = cropIcon(id) + shortName(c.name);
  b.title = c.note;
  b.onclick = () => {
    if (id === s.crop.id) return;
    if (s.hour > 0 && !s.result && !confirm(`${shortName(c.name)}に変えて、最初から育て直しますか？`)) return;
    restart(id);
  };
  $('cr').appendChild(b);
  return [id, b] as const;
});
function markCrop() {
  for (const [id, b] of cropBtns) b.classList.toggle('on', id === s.crop.id);
}
markCrop();

// イベント（栽培モードの「その他」）：あり にすると停電・ポンプの停止が起きる。なし に戻しても、起きている停電・止まったポンプはそのまま
const evBtns = ([[false, 'なし'], [true, 'あり']] as const).map(([v, label]) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.title = v ? '停電とポンプの停止が起きる（平均 10日・12日に1回）。警報が出たら ×1 に落とす' : 'EC・pH・液量の管理に絞る';
  b.onclick = () => {
    growEvents = v;
    // 課題の栽培は課題の設定のまま（やめて元に戻すときに反映する）
    if (!task || scenarioById(task.id).mode !== 'grow') s.facility.events = v;
    for (const [k, x] of evBtns) x.classList.toggle('on', k === v);
    try { localStorage.setItem(EVENTS_KEY, v ? '1' : '0'); } catch { /* 保存できなくても今回は効く */ }
  };
  b.classList.toggle('on', v === growEvents);
  $('ev').appendChild(b);
  return [v, b] as const;
});

// 自動制御（「その他」の自動制御と HUD の「自動運転中」）。ルールはこのブラウザに保存する。
// 栽培の課題の途中は、自動制御の課題（rules）でなければ使えない
const rules = new RulePanel({
  sim: () => s,
  locked: () => !!task && scenarioById(task.id).mode === 'grow' && !scenarioById(task.id).rules,
  apply: r => { setRules(s, r); dirty = true; },
});
$('au').addEventListener('click', e => { if ((e.target as HTMLElement).closest('button[data-ru]')) rules.open(); });

// ---- 課題（「課題」のタブ）。課題の栽培・経営は別の状態で遊び、やめたら課題の前の続きに戻す ----

/** 課題中の状態。finished は終わって記録したか、stash は課題を始める前の栽培・経営 */
let task: { id: string; finished: boolean; stash: { s: SimState; farm: FarmState | null } } | null = null;
const GUIDED_KEY = 'hydro-sim.guided';
/** 初回の案内つきの課題 */
const SCENARIOS_FIRST = 'first';

/** 初回の案内（課題に guide があるとき）。止めるのは時間だけで、sim はふだんどおり */
const guide = new Guide({
  speed: () => speed,
  setSpeed: v => setSpeed(v),
  say: m => bubble.set('guide', m),
  onEnd: () => { try { localStorage.setItem(GUIDED_KEY, '1'); } catch { /* 保存できなくても今回は効く */ } },
});

// 前回の課題の途中から（課題の前の栽培・経営も戻す。終わった回なら同じ作物で始めから）
if (saved?.task) {
  const st = saved.task.stash;
  task = { id: saved.task.id, finished: false, stash: { s: st.s ?? createSim({ crop: st.crop, events: growEvents, seed: newSeed(), rules: activeRules(loadRuleSet()) }), farm: st.farm } };
  // 案内つきの課題なら案内も始めから。速度のボタンを作ったあとで（下の「前回の続きから」）
}

/** 今の課題を判定するための状態（モードごとに今遊んでいる sim の状態） */
function taskRun(): ScenarioRun | null {
  if (!task) return null;
  const m = scenarioById(task.id).mode;
  if (m === 'grow') return { scenario: task.id, mode: 'grow', sim: s };
  if (m === 'farm') return { scenario: task.id, mode: 'farm', farm: farm.state };
  return quiz.state ? { scenario: task.id, mode: 'quiz', quiz: quiz.state } : null;
}

/** 課題を始める（課題中なら今の課題をやめてから） */
function startTask(id: string) {
  if (task) endTask();
  // 自動制御の課題は遊ぶ人の保存したルールで始める（ほかの課題には入らない）
  const sc = scenarioById(id), run = startScenario(id, newSeed(), activeRules(rules.set));
  task = { id, finished: false, stash: { s, farm: null } };
  bubble.clear();
  if (run.mode === 'grow') { setSim(run.sim); setMode('grow'); }
  else if (run.mode === 'quiz') { setMode('quiz'); quiz.load(run.quiz); }
  else { task.stash.farm = farm.state; farm.reset(run.farm); setMode('farm'); }
  if (sc.guide) guide.start(); else guide.stop();
  closePage();
  dirty = true;
}

/** 課題をやめて、課題の前の栽培・経営に戻す */
function endTask() {
  if (!task) return;
  const { stash, id } = task;
  task = null;
  guide.stop();
  const sc = scenarioById(id);
  if (sc.mode === 'grow') {
    stash.s.facility.events = growEvents;
    // 自動制御の課題の途中でルールを組み直したら、元の続きにも入れる
    if (sc.rules) setRules(stash.s, activeRules(rules.set));
    setSim(stash.s);
  }
  if (stash.farm) farm.reset(stash.farm);
  dirty = true;
}

/** 課題のボタン（目標の欄・結果画面・終わりの窓）：quit＝やめる、retry＝もう一度、list＝一覧、rules＝ルールの窓 */
function taskAction(a: string) {
  if (a === 'rules') rules.open();
  else if (a === 'retry' && task) startTask(task.id);
  else if (a === 'list') openTasks(startTask, task?.id ?? null);
  else if (a === 'quit' && task) {
    const quizTask = scenarioById(task.id).mode === 'quiz';
    endTask();
    if (quizTask) setMode('grow');
  }
}
quiz.again = () => (task ? startTask(task.id) : quiz.start(Date.now()));
quiz.onDone = (score, of) => (task ? '' : recordQuiz(score, of));
$('tg').addEventListener('click', e => {
  const a = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ta]')?.dataset.ta;
  if (a) taskAction(a);
});

/** 課題の目標を描き直し、終わったら記録して判定を出す（栽培の判定は結果画面に入れる）。HUD と同じ間隔で呼ぶ */
let taskVerdict: Verdict | null = null;
function updateTask() {
  const tg = $('tg'), run = taskRun();
  let html = '';
  taskVerdict = null;
  if (task && run) {
    const sc = scenarioById(task.id), v = judgeScenario(run);
    taskVerdict = v;
    html = goalHtml(sc, v);
    const finished = run.mode === 'grow' ? !!run.sim.result
      : run.mode === 'quiz' ? run.quiz.answers.every(a => a) : run.farm.hour >= (sc.goal.days ?? 30) * 24;
    if (finished && !task.finished) {
      task.finished = true;
      recordTask(task.id, v);
      if (run.mode === 'farm') { setSpeed(0); farm.closeBook(); }
      if (run.mode !== 'grow') bubble.push(verdictMsg(sc, v, taskAction));
    }
    if (sc.guide && mode === 'grow') guide.update(s);
  }
  if (tg.dataset.h !== html) { tg.dataset.h = html; tg.innerHTML = html; }
}

// 効果音（「その他」の「音」。既定はなし）。記録の新しい分から鳴らす
const sound = new Sound();
const sndBtns = ([[false, 'なし'], [true, 'あり']] as const).map(([v, label]) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.title = v ? '操作・警報・収穫の音を鳴らす（Web Audio で作る音）' : '音を鳴らさない';
  b.onclick = () => { sound.set(v); for (const [k, x] of sndBtns) x.classList.toggle('on', k === v); };
  b.classList.toggle('on', v === sound.enabled);
  $('snd').appendChild(b);
  return [v, b] as const;
});
let heard: { log: readonly unknown[]; n: number } = { log: [], n: 0 };
/** 記録の新しい分の音を鳴らす。警報の音は、まだ続いているときだけ（予備ポンプがすぐ切り替えたときは鳴らさない） */
function hear(log: readonly { kind: string }[], fs: { outage: number; pumpDown: string[] }) {
  if (log !== heard.log) { heard = { log, n: log.length }; return; }
  const fresh = log.slice(heard.n);
  heard.n = log.length;
  markSeenFromLog(fresh as Parameters<typeof markSeenFromLog>[0]);
  const names = soundsOf(fresh as Parameters<typeof soundsOf>[0]);
  for (const n of names) if (n !== 'alarm' || fs.outage > 0 || fs.pumpDown.length) sound.play(n);
}

// 警報：起きたら制御盤の吹き出し（時間を止め、閉じたら ×1）、閉じてもまだ続いていれば左上に1行の札（止まったポンプの「直す」）。
// 札は中身が変わったときだけ書き換える（押している最中のボタンを作り直さない）
const al = $('al');
/** 吹き出しで知らせた警報（モード＋警報の key）。終わったら外し、また起きたら知らせ直す */
const alarmSeen = new Set<string>();
function updateAlarm() {
  let list: Alarm[] = [];
  const labor = mode === 'farm';
  if (mode === 'grow') list = alarms(s.facility, [[s.setup.bed, '栽培槽']]);
  else if (mode === 'farm') {
    const f = farm.state;
    list = alarms(f.facility, f.racks.map((r, i) => [r.id, f.racks.length > 1 ? `棚${i + 1}` : '棚']), { ups: f.equipment.ups > 0 });
  }
  const html = alarmHtml(list, { labor });
  if (al.dataset.h !== html) { al.dataset.h = html; al.innerHTML = html; alarmAt = performance.now(); }
  // 警報が続いている間は 8秒ごとに小さく鳴らす
  if (html && performance.now() - alarmAt > 8000) { alarmAt = performance.now(); sound.play('alarmRepeat'); }
  const keys = list.map(a => `${mode}:${a.key}`);
  for (const k of [...alarmSeen]) if (k.startsWith(mode + ':') && !keys.includes(k)) alarmSeen.delete(k);
  const fresh = keys.some(k => !alarmSeen.has(k));
  for (const k of keys) alarmSeen.add(k);
  if (!list.length) bubble.set('alarm', null);
  else if (fresh || bubble.has('alarm')) bubble.set('alarm', alarmMsg(list, { labor, onFix: fixPump }));
}
let alarmAt = 0;
function fixPump(id: string) {
  const cmd = { type: 'fixPump', target: id } as const;
  if (mode === 'farm') farm.send(cmd); else if (mode === 'grow') applyCommand(s, cmd);
  dirty = true;
}
al.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-fix]');
  if (b) fixPump(b.dataset.fix!);
});
/** 警報が出たら（停電・ポンプの停止が起きて、まだ続いていたら）時間を ×1 に落とす。速いままだと 1日が数秒で過ぎ、気づく前に根が傷む */
function slowOnAlarm(log: readonly { kind: string }[], from: number, fs: { outage: number; pumpDown: string[] }) {
  if (speed > 1 && alarmed(log, from) && (fs.outage > 0 || fs.pumpDown.length)) setSpeed(1);
}

// 記録の新しい分を吹き出し（観察メモ・申し出）と通知（操作・朝の記録など）に振り分ける。栽培と経営で別に数える（初めての観察メモで時間を止めるため）
const sinks = {
  bubble: (m: Parameters<typeof bubble.push>[0]) => bubble.push(m),
  notice: (text: string, o?: { cls?: string; merge?: string }) => notices.push(text, o),
};
const growFeed = new Feed({ ...sinks, quiet: () => !!task && guide.running });
const farmFeed = new Feed(sinks);

// 画面サイズ・部品の位置から、3D が部品に隠れない領域を決めてカメラを合わせ直す
let viewKey = '';
/** 横向きスマホの 3D の領域の候補（l はタブの右、r は道具の左、b は画面の下の端、bar は経営のメーターの段と札の下の端）。
 *  栽培と経営は左の列の右で高さいっぱい。右下の丸いボタンは建物の角の外に来るので空けない */
function landSafes(hud: DOMRect, l: number, r: number, b: number, bar: number): Rect[] {
  const side: Rect = [hud.right + 6, bar + 6, r - 6, b - 6];
  const top = Math.max(hud.bottom, bar) + 4;
  // 左上の札が画面の下まで届くときは、札の下の候補はない
  return mode !== 'quiz' || top > b - 80 ? [side] : [side, [l + 4, top, r - 6, b - 6]];
}

/** 左右の端の、時計・カメラ・電波の帯のために空ける幅（px。iPhone Duo は縦でも片側だけに付く。左右は別の値） */
const inset = (side: 'l' | 'r') => parseFloat(getComputedStyle(app).getPropertyValue('--s' + side)) || 0;

function layout() {
  // 部品の位置は #app の中の座標で測る（画面いっぱいに開いたときは、時計の下に空ける余白のぶん #app が下にずれている）
  const w = app.clientWidth, h = app.clientHeight, o = app.getBoundingClientRect();
  const box = (id: string) => { const r = $(id).getBoundingClientRect(); return new DOMRect(r.x - o.x, r.y - o.y, r.width, r.height); };
  const land = LAND.matches, wide = WIDE.matches, phone = MOBILE.matches && !land;
  const bb = box('bar');
  // 下に出す物（吹き出し・通知・丸いボタン）の下の端：操作盤の上。横向きスマホは画面の下で、左の端がタブの右、右の端が道具（診断は選択肢）の左。
  // 横長の大きい画面はタブの上で、右の端が操作盤の左
  const floor = land ? h : wide ? box('tabs').top : bb.top, left = land ? box('tabs').right : inset('l');
  const right = land ? w - box(mode === 'quiz' ? 'qb' : 'tls').left : wide ? w - bb.left : inset('r');
  // 引き出しを開いて上に読める高さが残らないときは、吹き出しを引っ込める（閉じると戻る）
  const away = !wide && $('dt').offsetHeight > 0 && (land || floor < 280);
  app.classList.toggle('gdno', away);
  // 警報を吹き出しで読んでいる間は、同じことを書いた左上の札を出さない
  app.classList.toggle('alb', bubble.current?.tone === 'alarm' && !away);
  // 結果・課題の判定を吹き出しで読んでいる間も、同じ中身の目標の札を出さない
  app.classList.toggle('tvb', bubble.current?.tone === 'result' && !away);
  const hb = box('hud');
  const gd = $('gd').style, nt = $('nt').style, fab = $('fab').style;
  // 横向きの経営は、上のメーターの段の下に警報・目標の札が並ぶ
  const hx = box('hx'), bar = mode === 'farm' ? Math.max(bb.bottom, hx.height ? hx.bottom : 0) : 0;
  // 横向きの吹き出しは左上の列と丸いボタンの間（狭ければ列に重ねる。経営はメーターの段の下まで）
  const beside = hb.right + 8, gl = land && w - right - 98 - beside >= 280 ? beside : left + 12;
  Object.assign(gd, { left: gl + 'px', right: right + (land ? 98 : 12) + 'px', bottom: h - floor + 12 + 'px', maxHeight: floor - (land ? (mode === 'farm' ? bb.bottom + 20 : 24) : 60) + 'px' });
  const gb = box('gd'), over = gb.height > 0 ? gb.top : floor;
  // 吹き出しを出している間は、丸いボタンをその上に逃がす（PC は吹き出しの幅が狭いので重ならない）
  const clash = !land && gb.height > 0 && gb.right > w - right - 96, base = clash ? over : phone || wide ? floor : land ? h : bb.bottom;
  Object.assign(fab, { right: right + 14 + 'px', bottom: h - base + 14 + 'px' });
  // 逃がした先が左上の札に重なるなら、カメラ、次に速度の順で隠す（吹き出しを読む間・引き出しを開いている間・小さい画面で札が出ている間）
  const lifted = clash ? gb.right > hb.right - 90 : phone;
  const room = base - (lifted && !wide && hb.right > w - right - 96 ? hb.bottom : 0);
  $('cmw').classList.toggle('no', room < 146);
  $('fab').classList.toggle('no', room < 86);
  // 通知は操作盤のすぐ上。吹き出しを読んでいる間は隠し、横向きの経営では左の列のトレイに重ねない
  Object.assign(nt, { left: (land && mode === 'farm' ? hb.right + 8 : left + 14) + 'px', right: right + 96 + 'px', bottom: h - floor + 14 + 'px', visibility: gb.height > 0 ? 'hidden' : '' });
  // 引き出しで上に伸びても 3D の領域は変えない（上に重ねる）
  const top = bb.top + $('dt').offsetHeight;
  const safes: Rect[] = land ? landSafes(hb, left, w - right, box('cv').bottom, bar)
    // 日数と札は操作盤の中にあるので、操作盤の左を高さいっぱい
    : wide ? [[left + 12, 10, w - right - 12, floor - 8]]
    : phone ? [[left + 10, hb.bottom + 8, w - right - 10, top - 8]]
      // PC：HUD の右と、HUD の下（横長）の候補から大きく映る方。縦長の画面（iPad 縦など）では下が広くなる
      : [[hb.right + 10, 10, w - right - 90, top - 8], [left + 10, hb.bottom + 8, w - right - 10, top - 8]];
  // 3D は時計とホームバーの下まで画面いっぱいに描く（#cv は #app より上下に大きい）ので、領域をその座標に直す。
  // 描画の大きさを変えるのは重いので、変わったときだけ
  const cv = box('cv'), at = safes.map(([a, b, c, d]) => [a - cv.x, b - cv.y, c - cv.x, d - cv.y].map(Math.round) as Rect);
  const key = JSON.stringify([cv.width, cv.height, at]);
  if (key !== viewKey) { viewKey = key; view.resize(cv.width, cv.height, at); }
  sheet.fit();
}

// 速度（右下の丸いボタン）
const speedBtn = new SpeedButton($('spw'), v => setSpeed(v));
speedBtn.set(speed);
function setSpeed(v: number) {
  speed = v;
  speedBtn.set(v);
}
// カメラ（速度の上の丸いボタンで一覧）
const camBtn = $('cmb'), cmw = $('cmw');
camBtn.innerHTML = icon('camera', 22);
const camBtns = (Object.keys(PRESETS) as PresetName[]).map(k => {
  const b = document.createElement('button');
  b.textContent = k;
  b.onclick = () => { goCam(k); openCam(false); };
  $('cm').appendChild(b);
  return [k, b] as const;
});
function goCam(k: PresetName, instant = false) {
  view.rig.goTo(k, instant);
  for (const [n, b] of camBtns) b.classList.toggle('on', n === k);
}
function openCam(open: boolean) {
  cmw.classList.toggle('co', open);
  camBtn.setAttribute('aria-expanded', String(open));
}
camBtn.onclick = () => openCam(!cmw.classList.contains('co'));
// 一覧の外を押したら閉じる
addEventListener('pointerdown', e => { if (!cmw.contains(e.target as Node)) openCam(false); });

// 栽培槽の詳細（操作盤の引き出し。つまみ・メーターを上に滑らせるか、メーター・3D の栽培槽を押して開閉。時間は止めない）
const sheet = new Sheet($('dt'), $('dti'), [$('grb'), $('mt')], {
  enabled: () => mode === 'grow' && !WIDE.matches,
  down: () => LAND.matches,
  room: () => {
    // 横向きはメーターから下へ、画面の下まで
    if (LAND.matches) return app.clientHeight - $('bar').offsetTop - $('mt').offsetHeight - $('grb').offsetHeight - 12;
    // 操作盤のほかの段（つまみ・メーター・道具）と余白を除いた残り
    const bar = $('bar'), st = getComputedStyle(bar), rest = parseFloat(st.paddingTop) + parseFloat(st.paddingBottom)
      + [...bar.children].reduce((a, c) => a + (c.id === 'dt' ? 0 : (c as HTMLElement).offsetHeight), 0);
    // 上は日数の行まで（半分だけ隠れると崩れて見える）
    return bar.getBoundingClientRect().bottom - app.getBoundingClientRect().top - rest - 42;
  },
  onChange: open => {
    app.classList.toggle('dto', open);
    $('grb').setAttribute('aria-expanded', String(open));
    if (open && mode === 'grow') hud.update(s);
    dirty = true;
  },
});
$('grb').onclick = () => sheet.toggle();
// 経営はメーターを押すと養液の道具に替える（詳細の引き出しは栽培だけ）。横長の大きい画面はどちらも出ているので、栽培は記録の推移を開く
onMeter(() => {
  if (mode === 'farm') { if (!WIDE.matches) farm.showSolution(true); }
  else if (WIDE.matches) showApp('trend');
  else sheet.toggle();
});
/** 横長の大きい画面では、栽培の詳細を開いたままにし、左上の日数と札（警報・目標・自動運転中）も操作盤の上の段に入れる */
function dock() {
  const wide = WIDE.matches;
  if (mode !== 'grow' || wide) sheet.toggle(false);
  app.classList.toggle('dto', mode === 'grow' && (wide || sheet.open));
  hud.meterTitle = wide ? '押すと、記録の推移を開く' : '押すか上に滑らせると、詳しい値と推移';
  if (wide) $('bar').prepend($('hud')); else app.insertBefore($('hud'), $('fab'));
  if (wide && mode === 'farm') farm.showSolution(false);
  dirty = true;
}
WIDE.addEventListener('change', () => { dock(); layout(); });
// 3D を押した（動かしたのではない）ときに栽培槽に当たれば開閉する。経営モードはトレイに当たれば選ぶ。
// 回す・拡大で見え方を変えてあるときは、2回押すと元に戻す（2回目を待つあいだ、1回押しの動きを少し遅らせる）
{
  const cv = $('cv'), on = new Set<number>();
  let down: [number, number] | null = null, wait = 0, upAt = -1e9;
  const tap = (x: number, y: number) => {
    if (mode === 'grow' && view.hitsTank(x, y)) sheet.toggle();
    else if (mode === 'farm') {
      // 経営モード：3D のトレイを押して選ぶ（操作盤のトレイと同じ選び方）
      const t = view.hitsTray(x, y, farm.state.racks.length);
      if (t) { farm.select(t.rack, t.slot); dirty = true; }
    }
  };
  // 2本目の指が触れたら押したことにしない
  cv.addEventListener('pointerdown', e => { on.add(e.pointerId); down = on.size === 1 ? [e.clientX, e.clientY] : null; });
  cv.addEventListener('pointercancel', e => { on.delete(e.pointerId); down = null; });
  cv.addEventListener('pointerup', e => {
    on.delete(e.pointerId);
    const p = down, x = e.clientX, y = e.clientY;
    down = null;
    if (!p || Math.hypot(x - p[0], y - p[1]) >= 8) return;
    // 2回押したかは指を離した時刻の差で決める（描画が重くてタイマーが先に動いても取りこぼさない）
    const twice = e.timeStamp - upAt < 350;
    upAt = -1e9;
    if (!view.rig.moved) { tap(x, y); return; }
    clearTimeout(wait);
    if (twice) { view.rig.reset(); return; }
    upAt = e.timeStamp;
    wait = window.setTimeout(() => tap(x, y), 360);
  });
}
// 下のタブとページ：モードごとに出し分ける（栽培＝記録・課題・図鑑・その他、症状診断＝課題・図鑑・その他、経営＝帳簿・課題・図鑑・その他）
registerApps([
  { id: 'play', label: () => (mode === 'farm' ? '経営' : mode === 'quiz' ? '診断' : '栽培'), icon: () => (mode === 'farm' ? 'shelf' : mode === 'quiz' ? 'search' : 'sprout') },
  { id: 'log', label: () => (mode === 'farm' ? '帳簿' : '記録'), icon: () => 'chart', visible: () => mode !== 'quiz' },
  { id: 'tasks', label: () => '課題', icon: () => 'flag' },
  { id: 'zukan', label: () => '図鑑', icon: () => 'book' },
  { id: 'more', label: () => 'その他', icon: () => 'menu' },
], [
  { id: 'journal', tab: 'log', label: '日誌', visible: () => mode === 'grow', open: () => showApp('journal') },
  { id: 'trend', tab: 'log', label: '推移', visible: () => mode === 'grow', open: () => showApp('trend') },
  { id: 'farm', tab: 'log', label: '今月', visible: () => mode === 'farm', open: () => { farm.update(); showApp('farm'); } },
  ...([['pl', '損益'], ['est', '見込み'], ['equip', '設備']] as const).map(([id, label]) => ({ id, tab: 'log' as const, label, visible: () => mode === 'farm', open: () => farm.openBook(id) })),
  { id: 'tasks', tab: 'tasks', label: '課題', visible: () => true, open: () => openTasks(startTask, task?.id ?? null) },
  { id: 'zukan', tab: 'zukan', label: '図鑑', visible: () => true, open: () => openZukan() },
  { id: 'settings', tab: 'more', label: 'その他', visible: () => true, open: () => { $('rub').innerHTML = rules.linkHtml(); showApp('settings'); } },
  { id: 'rules', tab: 'more', parent: 'settings', label: '自動制御', visible: () => mode === 'grow', open: () => rules.open() },
], () => { dirty = true; openCam(false); speedBtn.open(false); });
$('rub').onclick = () => rules.open();
const setToolScale = mountTools($('tls'), send);
mountQuality($('qa'), q => view.setQuality(q));
const setLook = mountLook($('lk'));

// 初めて開いたとき（課題の記録がなく、案内を見ていない）は案内つきの課題から始める
let guided = false;
try { guided = localStorage.getItem(GUIDED_KEY) === '1'; } catch { /* 保存できない環境では毎回案内する */ }
if (saved) {
  setMode(saved.mode);
  setSpeed(saved.speed);
  if (task && scenarioById(task.id).guide) guide.start();
  notices.push('前回の続きから');
} else if (!guided && noRecords()) startTask(SCENARIOS_FIRST);

/** 続きを保存する。裏に回ったとき・閉じるとき（スマホは裏で OS に閉じられることがある）と、遊んでいる間は 5 秒ごと */
function saveNow() {
  if (store && !saveOff) saveGame(store, { mode, speed, s, farm: farm.state, task });
}
/** 保存を消したら、開き直すまで保存しない（閉じるときの保存で戻らないように） */
let saveOff = false;
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); sound.pause(document.hidden); });
// 指の長押しで出るメニュー（Android の画像・リンクのメニューなど）を出さない。入力欄とマウスの右クリックはそのまま
addEventListener('contextmenu', e => {
  const t = e.target as HTMLElement | null;
  if (t?.closest('input,select,textarea')) return;
  if ((e as PointerEvent).pointerType === 'touch' || matchMedia('(pointer:coarse)').matches) e.preventDefault();
});
addEventListener('pagehide', saveNow);
let savedAt = performance.now();
// オフラインで遊べるように（v1.3）：service worker（ビルドのときに tools/pwa/plugin.mjs が dist/sw.js を書く）。開発サーバーでは入れない。
// 最初の読み込みを遅らせないよう、読み終わってから入れる
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const reg = () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => { /* 入れられない環境（プライベートブラウズなど）ではネットから読むだけ */ }); };
  if (document.readyState === 'complete') reg(); else addEventListener('load', reg);
}

dock();
hud.update(s);
layout();
goCam('全景', true);
addEventListener('resize', layout);
document.fonts?.ready.then(layout);
// 警報・課題の目標などで HUD の大きさが変わったとき、文字送りで吹き出しが伸びたときも合わせ直す
const ro = new ResizeObserver(() => layout());
for (const id of ['hud', 'bar', 'gd']) ro.observe($(id));

let last = performance.now(), acc = 0, sinceHud = 0;
/** fps の表示（画質の見出しの右）。1秒ごとに直近1秒の平均を出す。実機で画質を選ぶ目安 */
const fpsEl = $('fps');
let frames = 0, fpsAt = last, fps = 0;
function loop(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  // ページを見ている間は時間を止める（3D とメーターが隠れていて、変化に気づけないため）
  const page = pageOpen(), run = page ? 0 : speed;
  if (mode === 'grow' && !s.result && run) {
    acc += dt * speed;
    const n = s.log.length;
    while (acc >= 1 && !s.result) { acc--; tick(s); dirty = true; }
    slowOnAlarm(s.log, n, s.facility);
  } else if (mode === 'farm' && run) {
    acc += dt * speed;
    // 月を締めると setSpeed(0) で止まるので、そこで抜ける
    const f = farm.state, n = f.log.length;
    while (acc >= 1 && speed) { acc--; farmTick(f); farm.update(); dirty = true; }
    slowOnAlarm(f.log, n, f.facility);
  }
  if (mode === 'grow') { hear(s.log, s.facility); growFeed.grow(s); }
  else if (mode === 'farm') { hear(farm.state.log, farm.state.facility); farmFeed.farm(farm.state, c => { farm.send(c); farm.update(); }); }
  sinceHud += dt;
  if (mode === 'grow') {
    if (dirty || sinceHud > 0.1) { hud.update(s); updateAlarm(); updateTask(); rules.refresh(); dirty = false; sinceHud = 0; }
    if (s.result && !resultShown) {
      resultShown = true;
      const t = task && taskVerdict ? { html: verdictHtml(scenarioById(task.id), taskVerdict), actions: VERDICT_ACTIONS, onAction: taskAction } : undefined;
      // 自由に遊んだ収穫は自己ベストに（課題は課題の記録）
      bubble.push(resultMsg(s.result, s.crop.id, restart, t, t ? '' : recordGrow(s.crop.id, s.result, { manual: manualCount(s), auto: autoCount(s) })));
      if (s.result.outcome === 'harvest') sound.play('harvest');
    }
  } else if (dirty || sinceHud > 0.1) { if (mode === 'farm') farm.update(); updateAlarm(); updateTask(); dirty = false; sinceHud = 0; }
  // ページで隠れている間は 3D を描かない（電池を使わない）
  if (page) { frames = 0; fpsAt = now; }
  // 部屋の時計：進めている途中の端数（acc）も足して、朝夕の光を滑らかに変える。症状診断は昼の光で見せる
  else if (mode === 'farm') view.frameFarm(farm.state, farm.rack, farm.slot, farm.sim ?? s, now / 1000, farm.blind, farm.state.hour + (speed ? acc : 0));
  else if (quiz.sim) view.frame(quiz.sim, now / 1000, quiz.blind, 12);
  else view.frame(s, now / 1000, false, s.hour + (speed && !s.result ? acc : 0));
  if (now - savedAt > 5000) { savedAt = now; saveNow(); }
  frames++;
  if (now - fpsAt >= 1000) {
    fps = (frames * 1000) / (now - fpsAt);
    fpsEl.textContent = `${Math.round(fps)} fps`;
    frames = 0;
    fpsAt = now;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// 確認用の口（tools/screenshot.mjs やブラウザのコンソールから使う）
Object.assign(window, {
  hydro: {
    get state() { return s; },
    /** n 時間進める（速度とは無関係に即時） */
    tick(n = 1) { for (let i = 0; i < n && !s.result; i++) tick(s); dirty = true; },
    send,
    /** 始め直す（作物 id を渡すとその作物で。確認なし） */
    restart,
    setSpeed,
    /** 続きをすぐ保存する／保存を消す（開き直すまで保存しない。次に開くと始めから） */
    save: saveNow,
    clearSave() { saveOff = true; if (store) clearSave(store); },
    camera(name: PresetName, instant = true) { goCam(name, instant); },
    /** 下の吹き出し（bubble.current で今出している物）と通知 */
    bubble,
    notices,
    /** 栽培槽の詳細（操作盤の引き出し）を開く・閉じる（引数なしで切り替え） */
    detail(open?: boolean) { sheet.toggle(open); },
    /** タブ：tab('log')・tab('tasks')・tab('zukan')・tab('more')、tab('play') で 3D に戻る */
    tab(id: TabId) { openTab(id); },
    /** ページ：page('journal')・page('rules') など。page(null) で閉じる */
    page(id: string | null) {
      if (id === null) closePage(); else if (id === 'rules') rules.open(); else if (id === 'book' || id === 'pl') farm.openBook('pl'); else if (id === 'est' || id === 'equip') farm.openBook(id);
      else if (id === 'tasks') openTasks(startTask, task?.id ?? null); else if (id === 'zukan') openZukan(); else showApp(id as Parameters<typeof showApp>[0]);
    },
    renderInfo() { return { ...view.renderer.info.render }; },
    /** 症状診断モード：mode('quiz', seed) で始める。quiz.answer({factor:'ec',side:'high'})・quiz.next() で進める */
    mode: setMode,
    /** 経営モード：mode('farm') で切り替え、farm.state で状態、farm.send({type:'sow',rack:'rack1',slot:0,crop:'radish'}) で操作 */
    farm,
    /** 経営モードを n 時間進める（速度とは無関係に即時） */
    farmTick(n = 1) { for (let i = 0; i < n; i++) farmTick(farm.state); farm.update(); },
    /** 経営モードを始め直す（既定は画面と同じくイベントあり。docs/scripts/farm-month.js は {events:false} で回す） */
    farmReset(opts: { events?: boolean; seed?: number } = {}) { farm.reset(createFarm({ events: true, seed: newSeed(), ...opts })); farm.update(); },
    farmSend(c: FarmCommand) { const ok = farm.send(c); farm.update(); return ok; },
    /**
     * 設備のイベントを今のモードで起こす（確認用。停電は hours 時間、ポンプは栽培槽か選んでいる棚）。
     * 抽選（栽培は「その他」のイベント あり、経営は常に）を待たずに起こす
     */
    event(kind: 'outage' | 'pumpStop', hours = 4) {
      if (mode === 'farm') {
        const f = farm.state, e = kind === 'outage' ? startOutage(f.facility, hours) : stopPump(f.facility, farm.rackId());
        f.log.push({ hour: f.hour, ...e });
        farm.update();
      } else {
        const e = kind === 'outage' ? startOutage(s.facility, hours) : stopPump(s.facility, s.setup.bed);
        s.log.push({ hour: s.hour, ...e });
      }
      dirty = true;
    },
    /**
     * 自動制御ルール（v1.1）：rules('template') で今の作物のひな形、rules([...]) で任意の行、rules([]) で外す（保存しない。画面は「その他」の自動制御）。
     * 引数なしで今のルールを返す
     */
    rules(r?: Rule[] | 'template') {
      if (r !== undefined) { setRules(s, r === 'template' ? templateRules(s.crop.id) : r); dirty = true; }
      return s.control.rules;
    },
    /** 自動制御の窓（rulePanel.open()）と推移グラフの期間（chartView('day')） */
    rulePanel: rules,
    chartView(v: 'all' | 'day') { hud.setView(v); dirty = true; },
    /** 課題：task('thin') で始める、task(null) でやめる。taskState で今の課題と判定 */
    task(id: string | null) { if (id) startTask(id); else endTask(); },
    get taskState() { updateTask(); return task && { ...task, verdict: taskVerdict }; },
    /** 課題の一覧を開く */
    tasks() { openTasks(startTask, task?.id ?? null); },
    /** 図鑑を開く（'crops'・'symptoms'・'supplies'・'equipment'・'events'・'records'） */
    zukan(tab?: Tab) { openZukan(tab); },
    quiz,
    /** 効果音（sound.set(true) でオン。確認用） */
    sound,
    /** 直近1秒の平均 fps */
    get fps() { return fps; },
    /** 画質を変える（例 hydro.quality({shadows:false,dpr:1})）。ボタンの表示と保存値は変えない */
    quality(q: Quality) { view.setQuality(q); },
    /** 見た目を変える：'light'＝明るい計器、'panel'＝制御盤 */
    look(v: Look) { setLook(v); },
    /** 描画の調整用（露出・ライトの強度などをコンソールから試す） */
    view,
    /** .glb の読み込み状態（'ok' / 'error: <URL>'） */
    models: modelStatus,
  },
});
