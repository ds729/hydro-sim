// 常時表示の丸メーター（EC・pH・液量）。栽培モードはセンサの読み、経営モードは選んだ棚の計器の読みを出す。
// 輪は 270° の弧で、色は適正帯（赤・黄・緑・黄・赤）、点が今の値。帯の外に出たら縁を黄・赤にする

import type { Factor } from '../sim';

/** [要因, 表示名, 目盛りの下端, 上端]。HUD の詳細のゲージ・経営の計器と同じ目盛り */
export const METERS: [Factor, string, number, number][] = [['ec', 'EC', 0, 3], ['ph', 'pH', 4, 8], ['water', '液量 L', 0, 3]];
/** 弧の始まり（真上から時計回り。7時半の位置）と開き */
const FROM = 225, SPAN = 270;

/** 値が帯のどこか：ok＝適正帯、wa＝適合度が下がる帯、ng＝その外 */
export function bandState(v: number, b: readonly number[]): 'ok' | 'wa' | 'ng' {
  return v >= b[1] && v <= b[2] ? 'ok' : v >= b[0] && v <= b[3] ? 'wa' : 'ng';
}

/** 輪の色（conic-gradient）。b は [適合度 0 の下端, 適正の下端, 適正の上端, 適合度 0 の上端]、null は帯なし（灰） */
export function bandConic(b: readonly number[] | null, lo: number, hi: number): string {
  if (!b) return `conic-gradient(from ${FROM}deg,var(--bt) 0 ${SPAN}deg,transparent 0)`;
  const d = (x: number) => (Math.max(0, Math.min(1, (x - lo) / (hi - lo))) * SPAN).toFixed(1) + 'deg';
  return `conic-gradient(from ${FROM}deg,var(--ng) 0 ${d(b[0])},var(--wa) 0 ${d(b[1])},var(--ok) 0 ${d(b[2])},var(--wa) 0 ${d(b[3])},var(--ng) 0 ${SPAN}deg,transparent 0)`;
}

export interface MeterView {
  values: Record<Factor, number>;
  /** 要因ごとの帯（null は帯なし。経営で棚が空のとき） */
  bands: Record<Factor, readonly number[] | null>;
  /** 入れた資材が混ざりきったときの見込み（混ざり中だけ） */
  ahead?: Record<Factor, number> | null;
  /** 読みが止まっている（停電でセンサが止まった） */
  stale?: boolean;
  /** メーターに添える説明（押したときに何が起きるかなど） */
  title?: string;
}

const $ = (id: string) => document.getElementById(id)!;

/** 丸メーター3つ（#mt）。部品は一度だけ作り、値・色・説明だけを変える（押している最中に作り直さない） */
export class Meters {
  private parts = new Map<Factor, { btn: HTMLButtonElement; ring: HTMLElement; dot: HTMLElement; val: HTMLElement; key: string }>();

  constructor(root: HTMLElement, onClick: (k: Factor) => void) {
    for (const [k, label] of METERS) {
      const btn = document.createElement('button');
      btn.className = 'mt';
      btn.id = 'mt-' + k;
      btn.innerHTML = '<span class="mc"><i class="rg"></i><i class="nd"></i><b></b></span><span class="ml">' + label + '</span>';
      btn.onclick = () => onClick(k);
      root.appendChild(btn);
      this.parts.set(k, { btn, ring: btn.querySelector('.rg')!, dot: btn.querySelector('.nd')!, val: btn.querySelector('b')!, key: '' });
    }
  }

  update(v: MeterView): void {
    for (const [k, label, lo, hi] of METERS) {
      const p = this.parts.get(k)!, x = v.values[k], b = v.bands[k], a = v.ahead?.[k];
      const val = x.toFixed(2), ah = a !== undefined && a.toFixed(2) !== val ? a.toFixed(2) : '';
      const state = b ? bandState(x, b) : 'ok', ring = bandConic(b, lo, hi);
      const deg = FROM + Math.max(0, Math.min(1, (x - lo) / (hi - lo))) * SPAN;
      const key = [val, ah, state, ring, v.stale, v.title].join('|');
      if (key === p.key) continue;
      p.key = key;
      p.ring.style.background = ring;
      p.dot.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      p.val.innerHTML = ah ? `${val}<small>→${ah}</small>` : val;
      p.btn.classList.toggle('wa', state === 'wa');
      p.btn.classList.toggle('ng', state === 'ng');
      p.btn.classList.toggle('stale', !!v.stale);
      const where = state === 'ok' ? '適正帯の中' : state === 'wa' ? '適正帯の外（品質が下がり始める）' : '大きく外れている';
      p.btn.title = `${label} ${val}${ah ? `（混ざりきると ${ah} の見込み）` : ''}・${b ? where : '帯なし'}${v.stale ? '・停電でセンサが止まり、停電の前の読み' : ''}${v.title ? '\n' + v.title : ''}`;
    }
  }
}

/**
 * 時計のピルの数字。書体（Zen Maru Gothic）に等幅数字（tnum）がなく、数字の幅が 0.40〜0.51 文字ぶんでばらつくので、
 * digits 桁ぶんの決まった幅の箱に右寄せで入れる（時刻が進んでもピルの幅が変わらないように）
 */
export const numBox = (n: number, digits = 2) => `<span class="nm" style="--d:${digits}">${n}</span>`;

/** 中身が変わったときだけ書き換える */
export function setClock(el: HTMLElement, html: string): void {
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
}

let shared: Meters | null = null;
let handler: (k: Factor) => void = () => {};
/** 栽培・経営で共有する丸メーター（#mt） */
export function meters(): Meters {
  return (shared ??= new Meters($('mt'), k => handler(k)));
}
/** メーターを押したときの動き（main.ts がモードに合わせて決める） */
export function onMeter(f: (k: Factor) => void): void {
  handler = f;
}
