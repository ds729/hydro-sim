// 常時表示のメーター（EC・pH・液量。操作盤のいちばん上）。栽培モードはセンサの読み、経営モードは選んだ棚の計器の読みを出す。
// 横の帯の緑が適正帯、縦の棒が今の値。適正帯の外に出たら数字と棒を黄・赤にする。
// 入れた資材が混ざりきっていない間は、混ざったときの見込みを白抜きの棒で出す

import type { Factor } from '../sim';

/** [要因, 表示名, 単位, 目盛りの下端, 上端] */
export const METERS: [Factor, string, string, number, number][] = [['ec', 'EC', '', 0, 3], ['ph', 'pH', '', 4, 8], ['water', '液量', 'L', 0, 3]];

/** 値が帯のどこか：ok＝適正帯、wa＝適合度が下がる帯、ng＝その外 */
export function bandState(v: number, b: readonly number[]): 'ok' | 'wa' | 'ng' {
  return v >= b[1] && v <= b[2] ? 'ok' : v >= b[0] && v <= b[3] ? 'wa' : 'ng';
}

/** 目盛りの中の位置（%。端で止める） */
export const pct = (v: number, lo: number, hi: number) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));

/** 帯の色。b は [適合度 0 の下端, 適正の下端, 適正の上端, 適合度 0 の上端]、null は帯なし */
export function bandTrack(b: readonly number[] | null, lo: number, hi: number): string {
  if (!b) return 'var(--tk)';
  const p = b.map(x => pct(x, lo, hi).toFixed(1) + '%');
  return `linear-gradient(90deg,var(--tk) 0 ${p[0]},var(--tw) 0 ${p[1]},var(--tg) 0 ${p[2]},var(--tw) 0 ${p[3]},var(--tk) 0)`;
}

export interface MeterView {
  values: Record<Factor, number>;
  /** 要因ごとの帯（null は帯なし。経営で棚が空のとき） */
  bands: Record<Factor, readonly number[] | null>;
  /** 入れた資材が混ざりきったときの見込み（混ざり中だけ） */
  ahead?: Record<Factor, number> | null;
  /** 読みが止まっている（停電でセンサが止まった） */
  stale?: boolean;
  /** まだ一度も測っていない（値の代わりに「—」） */
  none?: boolean;
  /** メーターに添える説明（押したときに何が起きるかなど） */
  title?: string;
}

const $ = (id: string) => document.getElementById(id)!;

/** メーター3つ（#mt）。部品は一度だけ作り、値・色・説明だけを変える（押している最中に作り直さない） */
export class Meters {
  private parts = new Map<Factor, { btn: HTMLButtonElement; track: HTMLElement; now: HTMLElement; ahead: HTMLElement; val: HTMLElement; key: string }>();

  constructor(root: HTMLElement, onClick: (k: Factor) => void) {
    for (const [k, label, unit] of METERS) {
      const btn = document.createElement('button');
      btn.className = 'mt';
      btn.id = 'mt-' + k;
      btn.innerHTML = `<span class="ml"><i>${label}</i><b></b>${unit ? `<u>${unit}</u>` : ''}</span><span class="mk"><s></s><em></em></span>`;
      btn.onclick = () => onClick(k);
      root.appendChild(btn);
      this.parts.set(k, { btn, track: btn.querySelector('.mk')!, now: btn.querySelector('em')!, ahead: btn.querySelector('s')!, val: btn.querySelector('b')!, key: '' });
    }
  }

  update(v: MeterView): void {
    for (const [k, label, unit, lo, hi] of METERS) {
      const p = this.parts.get(k)!, x = v.values[k], b = v.bands[k], a = v.ahead?.[k];
      const val = v.none ? '—' : x.toFixed(2), ah = a !== undefined && a.toFixed(2) !== val ? a.toFixed(2) : '';
      const state = b && !v.none ? bandState(x, b) : 'ok', track = bandTrack(b, lo, hi);
      const key = [val, ah, state, track, v.stale, v.title].join('|');
      if (key === p.key) continue;
      p.key = key;
      p.track.style.background = track;
      p.now.style.display = v.none ? 'none' : '';
      p.now.style.left = pct(x, lo, hi).toFixed(1) + '%';
      p.ahead.style.display = ah ? 'block' : 'none';
      if (ah) p.ahead.style.left = pct(a!, lo, hi).toFixed(1) + '%';
      p.val.textContent = val;
      p.btn.classList.toggle('wa', state === 'wa');
      p.btn.classList.toggle('ng', state === 'ng');
      p.btn.classList.toggle('stale', !!v.stale);
      const where = state === 'ok' ? '適正帯の中' : state === 'wa' ? '適正帯の外（品質が下がり始める）' : '大きく外れている';
      const text = v.none ? `${label}：まだ測っていない` : `${label} ${val}${unit}${ah ? `（混ざりきると ${ah} の見込み）` : ''}・${b ? where : '帯なし'}${v.stale ? '・停電でセンサが止まり、停電の前の読み' : ''}`;
      p.btn.title = text + (v.title ? '\n' + v.title : '');
      p.btn.setAttribute('aria-label', text);
    }
  }
}

/** 中身が変わったときだけ書き換える */
export function setClock(el: HTMLElement, html: string): void {
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
}

let shared: Meters | null = null;
let handler: (k: Factor) => void = () => {};
/** 栽培・経営で共有するメーター（#mt） */
export function meters(): Meters {
  return (shared ??= new Meters($('mt'), k => handler(k)));
}
/** メーターを押したときの動き（main.ts がモードに合わせて決める） */
export function onMeter(f: (k: Factor) => void): void {
  handler = f;
}
