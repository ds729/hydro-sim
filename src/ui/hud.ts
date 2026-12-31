// 栽培モードの表示：左上の日数と作物、操作盤のメーターと引き出しの詳細（帯・生育・健康・助言・推移グラフ）、記録のページ（日誌・推移）

import { LIGHT, TRACE_HOURS, cropSpec, dayOf, diagnose, isLit, mixing, powered, valuesOf, type CropSpec, type DoseSupply, type Factor, type SimEvent, type SimState } from '../sim';
import { icon } from './icons';
import { journalHtml } from './journal';
import { cropIcon } from './cropicons';
import { bandState, meters, setClock } from './meters';
import { shortName } from './result';
import { autoHtml } from './rules';
import { appOpen } from './pages';
import { SYMPTOMS } from './symptoms';

const $ = (id: string) => document.getElementById(id)!;

/** 詳細に出す要因の見出しと単位 */
const DETAIL: [Factor, string, string][] = [['ec', 'EC', ' mS/cm'], ['ph', 'pH', ''], ['water', '液量', ' L']];
/** 推移グラフの縦軸（下端・上端）と線の色 */
const SCALE: Record<Factor, [number, number, string]> = { ec: [0, 3, '#2f9e5b'], ph: [4, 8, '#3b82d6'], water: [0, 3, '#d98a1a'] };
/** 操作の印を付ける線（資材が動かす値） */
const DOSE_FACTOR: Record<DoseSupply, Factor> = { fertilizer: 'ec', water: 'water', phDown: 'ph', phUp: 'ph' };

type Values = Record<Factor, number>;

/** 収穫までの残り。適正帯に保てた場合の見込み（生育の残り × 作物の日数） */
export function leftText(s: SimState, spec: CropSpec): string {
  if (s.result) return s.result.outcome === 'harvest' ? '収穫済み' : '終了';
  const d = (1 - s.crop.growth) * spec.days;
  return d < 1 ? '収穫まで 1日以内' : `収穫まで 約${Math.round(d)}日`;
}

/** 詳細の助言：適正帯から外れている要因のうち、成長への影響がいちばん大きいもの。資材が混ざれば戻るなら待つ */
export function tipOf(s: SimState, spec: CropSpec): { state: 'ok' | 'wa' | 'ng'; title: string; text: string } {
  if (!powered(s.facility)) return { state: 'wa', title: '停電中', text: 'センサが止まっているので、値は停電の前の読みのままです。' };
  const now = valuesOf(s, 'sensor'), out = (v: Values) => DETAIL.filter(([k]) => bandState(v[k], spec.bands[k]) !== 'ok');
  if (!out(now).length) return { state: 'ok', title: '3つとも適正帯の中', text: 'このまま保てば、品質は落ちません。' };
  if (mixing(s) && !out(valuesOf(s, 'settled')).length) return { state: 'wa', title: '混ざるのを待っています', text: '入れた資材が混ざると適正帯に戻る見込みです（30分〜1時間）。' };
  const w = diagnose(s, 'sensor').worst, [, label] = DETAIL.find(([k]) => k === w.key)!, side = now[w.key] < spec.bands[w.key][1] ? 'low' : 'high';
  return { state: bandState(now[w.key], spec.bands[w.key]), title: `${label} が${side === 'low' ? '低い' : '高い'}`, text: SYMPTOMS[`${w.key}.${side}`].fix };
}

export class Hud {
  /** 日誌の最新の記録（変わったときだけ日誌を描き直す） */
  private lastEvent: SimEvent | undefined;
  /** 推移グラフの期間：all＝植えてから全期間（2時間ごとの本当の値）、day＝直近24時間（30分ごとのセンサの読み） */
  private view: 'all' | 'day' = 'all';

  /** メーターを押すと何が起きるか（画面の大きさで変わる。main.ts の dock） */
  meterTitle = '';

  /** 記録の推移の段（要因ごと） */
  private lanes: [Factor, HTMLElement, HTMLElement, HTMLCanvasElement][] = [];

  constructor(private onAdvice: (e: Extract<SimEvent, { kind: 'advice' }>) => void) {
    for (const [k, label] of DETAIL) {
      const el = document.createElement('div');
      el.className = 'card lane';
      el.innerHTML = `<div class="lh"><i style="background:${SCALE[k][2]}"></i>${label}<b></b><small></small></div><canvas></canvas>`;
      $('lanes').appendChild(el);
      this.lanes.push([k, el.querySelector('b')!, el.querySelector('small')!, el.querySelector('canvas')!]);
    }
    for (const b of document.querySelectorAll<HTMLButtonElement>('.chv button')) b.onclick = () => this.setView(b.dataset.v as 'all' | 'day');
  }

  setView(v: 'all' | 'day'): void {
    this.view = v;
    for (const b of document.querySelectorAll<HTMLButtonElement>('.chv button')) b.classList.toggle('on', b.dataset.v === v);
  }

  /** 作物を変えて始め直すときに呼ぶ（日誌を描き直す） */
  setCrop(): void {
    this.lastEvent = undefined;
  }

  update(s: SimState): void {
    // メーターはセンサの読み。入れた資材がまだ混ざっていなければ、混ざったときの見込みを添える。
    // 停電中はセンサ（制御器）も止まり、停電の前の読みのまま（薄く出す）
    const values = valuesOf(s, 'sensor'), ahead = mixing(s) ? valuesOf(s, 'settled') : null, spec = cropSpec(s), dy = dayOf(s);
    const stale = !powered(s.facility), lit = isLit(s.hour);
    meters().update({ values, bands: spec.bands, ahead, stale, title: this.meterTitle });
    setClock($('day'), `${dy}日目 ${s.hour % 24}時${icon(stale ? 'bolt' : lit ? 'sun' : 'moon', 20)}`);
    $('day').title = stale ? '停電中：照明とポンプが止まっている' : lit ? `照明 点灯中（${LIGHT.on}〜${LIGHT.off}時）` : `照明 消灯中（${LIGHT.off}〜${LIGHT.on}時）。夜は吸水が少ない`;
    setClock($('cn'), `${cropIcon(s.crop.id, 18)}${shortName(spec.name)}・${leftText(s, spec)}`);
    $('gb').style.width = s.crop.growth * 100 + '%';
    if (document.getElementById('app')!.classList.contains('dto')) this.detail(s, spec, values, ahead);
    const last = s.log.at(-1);
    if (last !== this.lastEvent) {
      this.lastEvent = last;
      if (last?.kind === 'advice') this.onAdvice(last);
      // 開いている「なぜ？」は描き直しても開いたままにする
      const jl = $('jl'), open = new Set([...jl.querySelectorAll<HTMLDetailsElement>('details[open]')].map(d => d.dataset.k));
      jl.innerHTML = journalHtml(s.log, spec);
      for (const d of jl.querySelectorAll<HTMLDetailsElement>('details')) d.open = open.has(d.dataset.k);
    }
    const au = $('au'), ah = autoHtml(s);
    if (au.dataset.h !== ah) { au.dataset.h = ah; au.innerHTML = ah; }
    // 推移グラフは詳細・記録の推移を開いているときだけ描く
    if (document.getElementById('app')!.classList.contains('dto')) this.chart($('ch') as HTMLCanvasElement, s, spec);
    if (appOpen('trend')) this.trend(s, spec, values);
  }

  /** 記録の推移：EC・pH・液量を1段ずつ。見出しに今の値と適正帯、下に日の目盛り */
  private trend(s: SimState, spec: CropSpec, values: Values) {
    for (const [k, val, band, c] of this.lanes) {
      const b = spec.bands[k], unit = k === 'water' ? 'L' : '';
      val.textContent = values[k].toFixed(2) + unit;
      val.className = bandState(values[k], b);
      band.textContent = `適正 ${b[1].toFixed(1)}〜${b[2].toFixed(1)}${unit}`;
      this.chart(c, s, spec, k);
    }
    setClock($('tax'), this.view === 'day' ? '<span>24時間前</span><span>今</span>' : Array.from({ length: spec.days }, (_, i) => `<i>${i + 1}${i ? '' : '日目'}</i>`).join(''));
  }

  /** 1段の縦軸：適正帯の少し外までと、線・しきい値の全部が入る範囲 */
  private range(s: SimState, spec: CropSpec, k: Factor): [number, number] {
    const b = spec.bands[k], out = (b[2] - b[1]) / 2, vs = [b[1] - out, b[2] + out, ...(this.view === 'day' ? s.trace : s.history).map(q => q[k]), ...s.control.rules.filter(r => r.on && r.sensor === k).map(r => r.threshold)];
    const lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo) * 0.06;
    return [lo - pad, hi + pad];
  }

  /** 引き出しの詳細：適正帯と混ざったときの見込み（メーターの下に並ぶ）・生育と健康・助言 */
  private detail(s: SimState, spec: CropSpec, values: Values, ahead: Values | null) {
    setClock($('gs'), DETAIL.map(([k, , unit]) => {
      const b = spec.bands[k], a = ahead?.[k].toFixed(2);
      return `<div>適正 ${b[1].toFixed(1)}〜${b[2].toFixed(1)}${k === 'water' ? unit : ''}${a && a !== values[k].toFixed(2) ? `<b>混ざると ${a}</b>` : ''}</div>`;
    }).join(''));
    const g = Math.round(s.crop.growth * 100), h = Math.max(0, Math.round(s.crop.health));
    setClock($('gh'), [['生育', g], ['健康', h]].map(([t, v]) => `<div><span>${t}</span><div class="bar"><i style="width:${v}%"></i></div><b>${v}%</b></div>`).join(''));
    const t = tipOf(s, spec);
    setClock($('tip'), `<b>${t.title}</b>${t.text}`);
    $('tip').className = t.state;
  }

  /**
   * 推移グラフ（緑＝EC、青＝pH、橙＝液量。灰の帯＝照明の消灯）。破線＝自動制御ルールのしきい値、
   * 下の印＝自動の操作・上の印＝手の操作（資材が動かす値の色）。only を渡すとその要因だけを、適正帯の緑の帯の上に描く。全期間は 2時間ごとの本当の値、直近24時間は 30分ごとのセンサの読み
   */
  private chart(c: HTMLCanvasElement, s: SimState, spec: CropSpec, only?: Factor) {
    // 描画バッファを表示の大きさ×画素比に合わせる（詳細カードの幅は画面で変わる）。描くのは CSS の px で
    const x = c.getContext('2d')!, w = c.clientWidth, h = c.clientHeight, dpr = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const day = this.view === 'day', to = s.hour * 60, from = day ? to - TRACE_HOURS * 60 : 0, span = day ? TRACE_HOURS * 60 : spec.days * 1440;
    const mx = (minute: number) => ((minute - from) / span) * w, one = only && this.range(s, spec, only);
    const my = (k: Factor, v: number) => { const [lo, hi] = one ?? SCALE[k]; return h - ((v - lo) / (hi - lo)) * h; };
    x.clearRect(0, 0, w, h);
    x.fillStyle = 'rgba(110,120,150,.16)';
    for (let d = Math.floor(from / 1440) - 1; d * 1440 < from + span; d++) {
      const a = Math.max(from, (d * 24 + LIGHT.off) * 60), b = Math.min(from + span, ((d + 1) * 24 + LIGHT.on) * 60);
      if (b > a) x.fillRect(mx(a), 0, mx(b) - mx(a), h);
    }
    x.lineWidth = 1;
    if (only) {
      // 適正帯と、その上下の値
      const b = spec.bands[only], top = my(only, b[2]), bottom = my(only, b[1]);
      x.fillStyle = 'rgba(47,158,91,.17)';
      x.fillRect(0, top, w, bottom - top);
      x.fillStyle = getComputedStyle(c).color;
      x.font = '12px -apple-system,BlinkMacSystemFont,sans-serif';
      x.textAlign = 'right';
      x.fillText(b[2].toFixed(1), w - 6, top - 4);
      x.fillText(b[1].toFixed(1), w - 6, bottom + 13);
    } else {
      x.strokeStyle = 'rgba(128,128,128,.35)';
      x.strokeRect(0, 0, w, h);
    }
    // しきい値（有効な行だけ）
    x.setLineDash([3, 3]);
    for (const r of s.control.rules) {
      if (!r.on || (only && r.sensor !== only)) continue;
      x.strokeStyle = SCALE[r.sensor][2];
      const Y = Math.round(my(r.sensor, r.threshold)) + 0.5;
      x.beginPath(); x.moveTo(0, Y); x.lineTo(w, Y); x.stroke();
    }
    x.setLineDash([]);
    x.lineWidth = only ? 2 : 1.5;
    for (const k of only ? [only] : (['ec', 'ph', 'water'] as const)) {
      x.strokeStyle = SCALE[k][2];
      x.beginPath();
      if (day) {
        // センサの読みは次に取り直すまで同じ値（階段）
        s.trace.forEach((q, j) => {
          const X = mx(q.minute), Y = my(k, q[k]);
          if (j) x.lineTo(X, my(k, s.trace[j - 1][k])); else x.moveTo(X, Y);
          x.lineTo(X, Y);
        });
        const lastQ = s.trace.at(-1);
        if (lastQ) x.lineTo(mx(to), my(k, lastQ[k]));
      } else {
        s.history.forEach((q, j) => {
          const X = mx((j + 1) * 120), Y = my(k, q[k]);
          if (j) x.lineTo(X, Y); else x.moveTo(X, Y);
        });
      }
      x.stroke();
    }
    // 操作の印（同じ画素の列は1本にまとめる）
    const seen = new Set<string>();
    for (let i = s.log.length - 1; i >= 0; i--) {
      const e = s.log[i];
      if (e.hour * 60 < from - 60) break;
      if (e.kind !== 'command' || e.command.type !== 'dose' || (only && DOSE_FACTOR[e.command.supply] !== only)) continue;
      const X = Math.round(mx(e.minute ?? e.hour * 60)), key = `${X}${e.auto ? 'a' : 'm'}${e.command.supply}`;
      if (X < 0 || seen.has(key)) continue;
      seen.add(key);
      x.fillStyle = SCALE[DOSE_FACTOR[e.command.supply]][2];
      x.fillRect(X, e.auto ? h - 5 : 0, 1.5, 5);
    }
  }
}
