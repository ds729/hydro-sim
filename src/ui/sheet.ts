// 操作盤の引き出し：つまみかメーターを上に滑らせると、メーターと道具の間に詳細（#dt）が開く。下に滑らせて閉じる（横向きスマホは上下が逆）。
// 指に付いて動き、離したときの速さと位置で開く・閉じるを決める。道具とタブは出たまま

/** 離したときの速さ（px/ms）がこれより速ければ、位置によらずその向きに動かす */
const FLICK = 0.35;

/** 離したときに開くか：h は今の高さ、full は開ききった高さ、v は開く向きの速さ（px/ms） */
export function settle(h: number, full: number, v: number): boolean {
  return Math.abs(v) > FLICK ? v > 0 : h > full / 2;
}

export interface SheetHooks {
  /** 開ける状態か（栽培モードだけ） */
  enabled(): boolean;
  /** 開いてよい高さの上限（px） */
  room(): number;
  /** 下へ開くか（横向きスマホはメーターの下に詳細が出るので、下に滑らせて開く） */
  down(): boolean;
  /** 開いた・閉じた */
  onChange(open: boolean): void;
}

export class Sheet {
  private isOpen = false;
  /** 今の高さ（px。開き始めたときと、閉じきったあとの 0） */
  private h = 0;
  /** 指で滑らせている間（高さを合わせ直さない） */
  private busy = false;

  /** el は高さを変える箱、inner は中身、handles は滑らせる所 */
  constructor(private el: HTMLElement, private inner: HTMLElement, handles: HTMLElement[], private hooks: SheetHooks) {
    for (const h of handles) this.drag(h);
    // 閉じきったら中身を隠す（読み上げ・Tab の対象から外す）
    el.addEventListener('transitionend', e => { if (e.target === el && !this.isOpen) el.style.visibility = 'hidden'; });
    el.style.visibility = 'hidden';
  }

  get open(): boolean { return this.isOpen; }

  /** 開ききった高さ：中身の高さ。画面に収まらなければ上限までにして、中を縦に流す */
  private full(): number { return Math.max(0, Math.min(this.inner.scrollHeight, this.hooks.room())); }

  toggle(open = !this.isOpen): void {
    if (open && !this.hooks.enabled()) return;
    const changed = open !== this.isOpen;
    this.isOpen = open;
    if (open) this.el.style.visibility = 'visible';
    // 開く前に中身を描いてもらい、その高さで開く
    if (changed) this.hooks.onChange(open);
    this.settleTo(open);
  }

  /** 画面の大きさ・中身が変わったときに高さを合わせ直す */
  fit(): void {
    if (!this.isOpen || this.busy) return;
    const f = this.full();
    if (Math.abs(f - this.h) > 1) this.size(f, false);
  }

  /** 開ききる・閉じきる所まで動かす。下へ開く配置は、閉じると同時にメーターの並びが戻るので動かさずに閉じる */
  private settleTo(open: boolean) {
    const jump = !open && (this.h === 0 || this.hooks.down() || matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.size(open ? this.full() : 0, !jump);
    if (jump) this.el.style.visibility = 'hidden';
  }

  private size(h: number, move: boolean) {
    this.h = h;
    this.el.classList.toggle('mv', move);
    this.el.style.height = h + 'px';
  }

  private drag(el: HTMLElement) {
    let y0 = 0, h0 = 0, id = -1, dir = 1, moved = false, last: [number, number] = [0, 0], v = 0, full = 0;
    el.addEventListener('pointerdown', e => {
      if (!this.hooks.enabled() || e.button) return;
      id = e.pointerId; y0 = e.clientY; h0 = this.h; moved = false; v = 0; dir = this.hooks.down() ? -1 : 1;
      last = [e.clientY, e.timeStamp];
    });
    el.addEventListener('pointermove', e => {
      if (e.pointerId !== id) return;
      const d = (y0 - e.clientY) * dir;
      if (!moved) {
        if (Math.abs(d) < 6) return;
        moved = this.busy = true;
        el.setPointerCapture(id);
        this.el.style.visibility = 'visible';
        if (!this.isOpen) this.hooks.onChange(true);
        full = this.full();
      }
      const dt = e.timeStamp - last[1];
      if (dt > 0) v = 0.6 * v + 0.4 * (((last[0] - e.clientY) * dir) / dt);
      last = [e.clientY, e.timeStamp];
      this.size(Math.max(0, Math.min(full, h0 + d)), false);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      this.busy = false;
      if (!moved) return;
      // 止めてから離したら速さは 0 とみなす
      const open = settle(this.h, full, e.timeStamp - last[1] > 80 ? 0 : v);
      this.isOpen = open;
      if (!open) this.hooks.onChange(false);
      this.settleTo(open);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    // 滑らせたあとの click（メーターの開閉）は捨てる
    el.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  }
}
