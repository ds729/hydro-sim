// 続きの保存（v1.3 区切り1）。遊んでいる途中の栽培・経営・課題を1つの文字列にして保存し、次に開いたときに続きから遊ぶ。
// スマホでは裏に回ったときに OS が画面を閉じることがあるので、裏に回るたびと、遊んでいる間はしばらくごとに保存する（main.ts）。
// sim の状態はプレーンなデータなので JSON にそのまま入れる。DOM なし（保存先は Store で渡す）。Vitest で保存して読み直す流れを検査する

import { CROPS, scenarioById, type FarmState, type SimState } from '../sim';

/** 保存先の名前（このブラウザの localStorage） */
export const SAVE_KEY = 'hydro-sim.save';
/** 保存形式の版。sim の状態の形を変えたら上げる（古い保存は読まずに始めから。読み替えを書くより安全） */
export const SAVE_VERSION = 1;

type Mode = 'grow' | 'quiz' | 'farm';

/** 画面が持っている遊びの状態（main.ts と同じ形） */
export interface Game {
  mode: Mode;
  speed: number;
  s: SimState;
  farm: FarmState;
  task: { id: string; finished: boolean; stash: { s: SimState; farm: FarmState | null } } | null;
}

/** 保存する形。症状診断は短いので保存せず、栽培に戻す */
export interface SaveData {
  v: number;
  /** 保存した時刻（Date.now()） */
  at: number;
  mode: 'grow' | 'farm';
  speed: number;
  /** 栽培の続き。収穫・枯れで終わった回は null（次は同じ作物で始めから） */
  s: SimState | null;
  crop: string;
  farm: FarmState;
  /** 途中の課題と、課題を始める前の栽培・経営（やめたら戻す） */
  task: { id: string; stash: { s: SimState | null; crop: string; farm: FarmState | null } } | null;
}

/** 保存先（localStorage と同じ口） */
export interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const ended = (s: SimState) => (s.result ? null : s);

/** 保存する形にする。終わった課題・症状診断の課題は、課題の前の続きとして保存する */
export function pack(g: Game, at = Date.now()): SaveData {
  let { mode, s, farm, task } = g;
  if (task && (task.finished || scenarioById(task.id).mode === 'quiz')) {
    s = task.stash.s;
    farm = task.stash.farm ?? farm;
    if (scenarioById(task.id).mode === 'quiz') mode = 'grow';
    task = null;
  }
  return {
    v: SAVE_VERSION, at,
    mode: mode === 'farm' ? 'farm' : 'grow',
    speed: g.speed,
    s: ended(s), crop: s.crop.id,
    farm,
    task: task && { id: task.id, stash: { s: ended(task.stash.s), crop: task.stash.s.crop.id, farm: task.stash.farm } },
  };
}

/** 保存を読む。版が違う・壊れている・知らない作物や課題なら null（始めから） */
export function unpack(text: string | null): SaveData | null {
  if (!text) return null;
  try {
    const d = JSON.parse(text) as SaveData;
    if (d?.v !== SAVE_VERSION || !d.farm || !(d.crop in CROPS)) return null;
    if (d.s && !(d.s.crop.id in CROPS)) return null;
    if (d.task) {
      const m = scenarioById(d.task.id).mode;
      if (!(d.task.stash.crop in CROPS)) return null;
      // 栽培の課題の回が終わっていたら（判定の前に保存した）、課題の前の続きに戻す
      if (m === 'grow' && !d.s) return { ...d, s: d.task.stash.s, crop: d.task.stash.crop, farm: d.task.stash.farm ?? d.farm, task: null };
    }
    return d;
  } catch {
    return null;
  }
}

/** 保存する。保存できない（容量・プライベートブラウズ）ときは何もしない＝次は始めから */
export function save(store: Store, g: Game): boolean {
  try { store.setItem(SAVE_KEY, JSON.stringify(pack(g))); return true; } catch { return false; }
}

export function load(store: Store): SaveData | null {
  try { return unpack(store.getItem(SAVE_KEY)); } catch { return null; }
}

export function clearSave(store: Store): void {
  try { store.removeItem(SAVE_KEY); } catch { /* 消せなくても次の保存で上書きされる */ }
}
