// 画面の組み立てとメインループ。sim は固定タイムステップ（1 tick ＝ 1時間）で進め、描画は毎フレーム

import './ui/style.css';
import {
  applyCommand, autoCount, BUSINESS, totals, createFarm, createSim, CROPS, cropSpec, farmTick, judgeScenario, manualCount, scenarioById, startOutage, setRules, startScenario, stopPump, templateRules, tick,
  type Command, type Rule, type FarmCommand, type FarmState, type ScenarioRun, type SimState, type Verdict,
} from './sim';
import { PRESETS, type PresetName } from './render/camera';
import { modelStatus } from './render/models';
import { View, type Quality } from './render/view';
import { Hud } from './ui/hud';
import { resultMsg, shortName } from './ui/result';
import { mountQuality } from './ui/quality';
import { mountTools } from './ui/tools';
import { QuizPanel } from './ui/quiz';
import { FarmPanel } from './ui/farm';
import { markSeen, markSeenFromLog, openZukan, type Tab } from './ui/zukan';
import { recordFarm, recordGrow, recordQuiz } from './ui/records';
import { alarmed, alarmHtml, alarmMsg, alarms, type Alarm } from './ui/alarm';
import { Sound, soundsOf } from './ui/sound';
import { goalHtml, noRecords, openTasks, recordTask, verdictHtml, verdictMsg } from './ui/tasks';
import { Guide } from './ui/guide';
import { RulePanel, activeRules, loadRuleSet } from './ui/rules';
import { onMeter } from './ui/meters';
import { closeTablet, home, markApp, registerApps, setStatus, showApp, tabletOpen, toggleTablet } from './ui/tablet';
import { Bubble } from './ui/bubble';
import { Notices } from './ui/notice';
import { Feed } from './ui/feed';
import { clearSave, load as loadSave, save as saveGame } from './ui/save';

const $ = (id: string) => document.getElementById(id)!;
const app = $('app');
/** スマホ用レイアウト（style.css の @media と同じ条件） */
const MOBILE = matchMedia('(max-width:720px),(max-height:500px)');
/** 横向きスマホ：HUD は左の縦長、道具バーは右の縦並び（style.css と同じ条件） */
const LAND = matchMedia('(max-height:500px) and (min-aspect-ratio:4/3)');

/** 栽培モードで停電・ポンプの停止を起こすか（タブレットの設定の「イベント」。既定はなし。このブラウザに保存） */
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
const bubble = new Bubble({ speed: () => speed, setSpeed: v => setSpeed(v), onChange: () => layout() });
const notices = new Notices($('nt'));
const hud = new Hud(cropSpec(s), e => {
  markSeen('symptoms', `${e.factor}.${e.side}`);
  // 観察メモが増えたら、タブレットの日誌に点を付ける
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

/** 道具バーの操作。経営モードでは選んでいる棚に効かせる */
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
    // タブレットを閉じて新しいモードの 3D を見せる
    closeTablet();
  };
  $('md').appendChild(b);
  return [k, b] as const;
});

/** 栽培の状態を差し替える（始め直す・課題を始める・課題をやめて元に戻す） */
function setSim(next: SimState) {
  s = next;
  markSeen('crops', s.crop.id);
  hud.setCrop(cropSpec(s));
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

// 作物の選択（タブレットの設定）。育てている途中で変えるときは確かめる
const cropBtns = Object.entries(CROPS).map(([id, c]) => {
  const b = document.createElement('button');
  b.textContent = shortName(c.name);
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

// イベント（栽培モードのタブレットの設定）：あり にすると停電・ポンプの停止が起きる。なし に戻しても、起きている停電・止まったポンプはそのまま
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

// 自動制御（タブレットの「⚙ ルール」と HUD の「⚙ 自動運転中」）。ルールはこのブラウザに保存する。
// 栽培の課題の途中は、自動制御の課題（rules）でなければ使えない
const rules = new RulePanel({
  sim: () => s,
  locked: () => !!task && scenarioById(task.id).mode === 'grow' && !scenarioById(task.id).rules,
  apply: r => { setRules(s, r); dirty = true; },
});
$('au').addEventListener('click', e => { if ((e.target as HTMLElement).closest('button[data-ru]')) rules.open(); });

// ---- 課題（タブレットの「課題」）。課題の栽培・経営は別の状態で遊び、やめたら課題の前の続きに戻す ----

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
  closeTablet();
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

// 効果音（タブレットの設定の「音」。既定はなし）。記録の新しい分から鳴らす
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

// 警報：起きたら制御盤の吹き出し（時間を止め、閉じたら ×1）、続いている間は HUD の上に1行の札（止まったポンプの「🔧 直す」）。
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
  notice: (icon: string, text: string, o?: { cls?: string; merge?: string }) => notices.push(icon, text, o),
};
const growFeed = new Feed({ ...sinks, quiet: () => !!task && guide.running });
const farmFeed = new Feed(sinks);

// 画面サイズ・パネル位置から、3D がパネルに隠れない領域を決めてカメラを合わせ直す
function layout() {
  const w = app.clientWidth, h = app.clientHeight, hb = $('hud').getBoundingClientRect(), bb = $('bar').getBoundingClientRect();
  // 右上のボタン（🎥・📱）：横向きスマホは右の道具バーの左に寄せる
  $('tr').style.right = LAND.matches ? w - bb.left + 8 + 'px' : '';
  const tb = $('tr').getBoundingClientRect();
  const gd = $('gd').style, dt = $('dt').style;
  // 栽培槽の詳細カード：PC は HUD の下（同じ幅）、スマホ縦は道具バーの上に下から、横向きスマホは HUD の右。3D の上に重ねる（3D の領域は変えない）
  if (LAND.matches) Object.assign(dt, { left: hb.right + 8 + 'px', right: '', top: '8px', bottom: '', width: '260px', maxHeight: h - 16 + 'px' });
  else if (MOBILE.matches) Object.assign(dt, { left: '8px', right: '8px', top: '', bottom: h - bb.top + 8 + 'px', width: '', maxHeight: bb.top - hb.bottom - 16 + 'px' });
  else Object.assign(dt, { left: hb.left + 'px', right: '', top: hb.bottom + 8 + 'px', bottom: '', width: hb.width + 'px', maxHeight: bb.top - hb.bottom - 16 + 'px' });
  // 下の吹き出し：道具バーの上（横向きスマホは HUD と道具バーの間の下）。上の端は名札のぶん空ける
  // （真ん中に寄せるのは left・right と margin auto で。transform を使うと出るときのばねの transform と重なってずれる）
  if (LAND.matches) Object.assign(gd, { left: hb.right + 8 + 'px', right: w - bb.left + 8 + 'px', bottom: '8px', maxHeight: h - 34 + 'px' });
  else Object.assign(gd, { left: '12px', right: '12px', bottom: h - bb.top + 10 + 'px', maxHeight: bb.top - (MOBILE.matches ? 60 : 90) + 'px' });
  // 通知：右上のボタン（🎥・📱）の下。スマホ縦は HUD がその下まで横いっぱいなので HUD の下
  const nt = $('nt').style;
  if (MOBILE.matches && !LAND.matches) Object.assign(nt, { top: Math.max(hb.bottom, tb.bottom) + 8 + 'px', right: '8px' });
  else Object.assign(nt, { top: tb.bottom + 8 + 'px', right: (LAND.matches ? w - bb.left + 8 : 10) + 'px' });
  // タブレットは 3D の上に重ねる窓なので、3D の領域には入れない
  if (LAND.matches) view.resize(w, h, [[hb.right + 8, 8, bb.left - 8, h - 8]]);
  else if (MOBILE.matches) {
    const top = Math.max(hb.bottom, tb.bottom);
    view.resize(w, h, [[10, top + 8, w - 10, bb.top - 8]]);
  } else {
    // PC：HUD の右（右上のボタンの左／下）と、HUD の下（横長）の候補から大きく映る方。縦長の画面（タブレット縦など）では下が広くなる
    view.resize(w, h, [[hb.right + 10, 10, tb.left - 10, bb.top - 8], [hb.right + 10, tb.bottom + 8, w - 10, bb.top - 8], [10, hb.bottom + 8, w - 10, bb.top - 8]]);
  }
}

// 時間（時計のピルの中）・カメラ（右上の 🎥 で一覧）・作業用タブレット（右上の 📱）
const sp = $('sp');
const speedBtns = ([['⏸', 0], ['×1', 1], ['×4', 4], ['×16', 16]] as const).map(([label, v]) => {
  const b = document.createElement('button');
  b.textContent = label;
  if (v === speed) b.className = 'on';
  b.title = v ? `1秒で ${v}時間進める` : '時間を止める（止めたままでも操作できる）';
  b.onclick = () => setSpeed(v);
  sp.appendChild(b);
  return [v, b] as const;
});
function setSpeed(v: number) {
  speed = v;
  for (const [k, b] of speedBtns) b.classList.toggle('on', k === v);
}
const camBtn = $('cmb'), tr = $('tr');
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
  tr.classList.toggle('co', open);
  camBtn.setAttribute('aria-expanded', String(open));
}
camBtn.onclick = () => openCam(!tr.classList.contains('co'));
// 一覧の外を押したら閉じる
addEventListener('pointerdown', e => { if (!tr.contains(e.target as Node)) openCam(false); });

// 栽培槽の詳細カード（3D の栽培槽・丸メーター・作物の名前を押して開閉。時間は止めない）
function toggleDetail(open = !app.classList.contains('dto')) {
  app.classList.toggle('dto', open);
  $('cn').setAttribute('aria-expanded', String(open));
  dirty = true;
}
$('cn').onclick = () => toggleDetail();
$('dtx').onclick = () => toggleDetail(false);
onMeter(() => { if (mode === 'grow') toggleDetail(); });
// 3D を押した（ドラッグで回したのではない）ときに栽培槽に当たれば開閉する。経営モードはトレイに当たれば選ぶ
{
  const cv = $('cv');
  let down: [number, number] | null = null;
  cv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  cv.addEventListener('pointerup', e => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) {
      if (mode === 'grow' && view.hitsTank(e.clientX, e.clientY)) toggleDetail();
      else if (mode === 'farm') {
        // 経営モード：3D のトレイを押して選ぶ（棚カードと同じ選び方）
        const t = view.hitsTray(e.clientX, e.clientY, farm.state.racks.length);
        if (t) { farm.select(t.rack, t.slot); dirty = true; }
      }
    }
    down = null;
  });
}
// 作業用タブレット：アプリはモードごとに出し分ける（栽培＝課題・図鑑・日誌・推移・ルール・設定、症状診断＝課題・図鑑・設定、経営＝経営・帳簿・課題・図鑑・設定）
$('tbm').onclick = () => { toggleTablet(); openCam(false); };
registerApps([
  { id: 'farm', icon: '📒', label: '経営', color: '#d9952f', visible: () => mode === 'farm', open: () => { farm.update(); showApp('farm'); } },
  { id: 'book', icon: '🧾', label: '帳簿', color: '#b9814f', visible: () => mode === 'farm', open: () => farm.openBook('pl') },
  { id: 'tasks', icon: '🎯', label: '課題', color: '#e07b67', visible: () => true, open: () => openTasks(startTask, task?.id ?? null) },
  { id: 'zukan', icon: '📗', label: '図鑑', color: '#3f9b6b', visible: () => true, open: () => openZukan() },
  { id: 'journal', icon: '📖', label: '日誌', color: '#8a7a5c', visible: () => mode === 'grow', open: () => showApp('journal') },
  { id: 'trend', icon: '📈', label: '推移', color: '#3fa7c4', visible: () => mode === 'grow', open: () => showApp('trend') },
  { id: 'rules', icon: '⚙️', label: 'ルール', color: '#3b78c8', visible: () => mode === 'grow', open: () => rules.open() },
  { id: 'settings', icon: '🔧', label: '設定', color: '#7f8c6e', visible: () => true, open: () => showApp('settings') },
], () => { dirty = true; });
/** タブレットの上の帯の時刻（開いている間だけ書き換える） */
function tabletStatus() {
  if (tabletOpen()) setStatus($(mode === 'farm' ? 'fd' : mode === 'quiz' ? 'qh' : 'day').textContent ?? '');
}
const setToolScale = mountTools($('bar'), send);
mountQuality($('qa'), q => view.setQuality(q));

// 初めて開いたとき（課題の記録がなく、案内を見ていない）は案内つきの課題から始める
let guided = false;
try { guided = localStorage.getItem(GUIDED_KEY) === '1'; } catch { /* 保存できない環境では毎回案内する */ }
if (saved) {
  setMode(saved.mode);
  setSpeed(saved.speed);
  if (task && scenarioById(task.id).guide) guide.start();
  notices.push('💾', '前回の続きから');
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

hud.update(s);
layout();
goCam('全景', true);
addEventListener('resize', layout);
document.fonts?.ready.then(layout);
// 警報・課題の目標などで HUD の大きさが変わったときも合わせ直す
const ro = new ResizeObserver(() => layout());
for (const id of ['hud', 'bar', 'tr']) ro.observe($(id));

let last = performance.now(), acc = 0, sinceHud = 0;
/** fps の表示（画質の見出しの右）。1秒ごとに直近1秒の平均を出す。実機で画質を選ぶ目安 */
const fpsEl = $('fps');
let frames = 0, fpsAt = last, fps = 0;
function loop(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (mode === 'grow' && !s.result && speed) {
    acc += dt * speed;
    const n = s.log.length;
    while (acc >= 1 && !s.result) { acc--; tick(s); dirty = true; }
    slowOnAlarm(s.log, n, s.facility);
  } else if (mode === 'farm' && speed) {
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
    if (dirty || sinceHud > 0.1) { hud.update(s); updateAlarm(); updateTask(); rules.refresh(); tabletStatus(); dirty = false; sinceHud = 0; }
    if (s.result && !resultShown) {
      resultShown = true;
      const t = task && taskVerdict ? { html: verdictHtml(scenarioById(task.id), taskVerdict), onAction: taskAction } : undefined;
      // 自由に遊んだ収穫は自己ベストに（課題は課題の記録）
      bubble.push(resultMsg(s.result, s.crop.id, restart, t, t ? '' : recordGrow(s.crop.id, s.result, { manual: manualCount(s), auto: autoCount(s) })));
      if (s.result.outcome === 'harvest') sound.play('harvest');
    }
  } else if (dirty || sinceHud > 0.1) { if (mode === 'farm') farm.update(); updateAlarm(); updateTask(); tabletStatus(); dirty = false; sinceHud = 0; }
  // 部屋の時計：進めている途中の端数（acc）も足して、朝夕の光を滑らかに変える。症状診断は昼の光で見せる
  if (mode === 'farm') view.frameFarm(farm.state, farm.rack, farm.slot, farm.sim ?? s, now / 1000, farm.blind, farm.state.hour + (speed ? acc : 0));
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
    /** 栽培槽の詳細カードを開く・閉じる（引数なしで切り替え） */
    detail(open?: boolean) { toggleDetail(open); },
    /** タブレットを開く・閉じる（toggleMenu は昔の名前。撮影の手順の互換） */
    toggleMenu() { toggleTablet(); },
    /** タブレット：tablet() でホーム、tablet('journal') などでアプリ、tablet(null) で閉じる */
    tablet(id?: string | null) {
      if (id === null) { closeTablet(); return; }
      home();
      if (id) document.querySelector<HTMLButtonElement>(`#tbo [data-app="${id}"]`)?.click();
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
     * 抽選（栽培はタブレットの設定のイベント あり、経営は常に）を待たずに起こす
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
     * 自動制御ルール（v1.1）：rules('template') で今の作物のひな形、rules([...]) で任意の行、rules([]) で外す（保存しない。画面はタブレットの ⚙ ルール）。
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
    /** 描画の調整用（露出・ライトの強度などをコンソールから試す） */
    view,
    /** .glb の読み込み状態（'ok' / 'error: <URL>'） */
    models: modelStatus,
  },
});
