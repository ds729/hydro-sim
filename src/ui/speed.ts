// 速度のボタン（右下の丸いボタン）：押すと止める・動かす。長押しか上への滑らせで ×1・×4・×16 の一覧を出し、
// 指を離した所の速さにする（一覧の外で離したら出したままにして、押して選べる）。マウスは乗せると一覧が出る

import { icon } from './icons';

export const SPEEDS = [1, 4, 16] as const;
/** 長押しとみなす時間（ms）と、滑らせたとみなす動き（px） */
const HOLD = 320, SLIDE = 14;

/** 押したときの次の速さ：動いていれば止め、止まっていれば前の速さに戻す */
export const toggled = (speed: number, last: number) => (speed > 0 ? 0 : last);

export class SpeedButton {
  private btn: HTMLButtonElement;
  private menu: HTMLElement;
  /** 止める前の速さ（止めている間もボタンに出す） */
  private last = 4;
  private speed = 4;

  constructor(private root: HTMLElement, private onPick: (v: number) => void) {
    root.innerHTML = `<div class="spm" role="group" aria-label="時間の速さ">${[...SPEEDS].reverse().map(v => `<button data-sp="${v}">×${v}<small>1秒で${v}時間</small></button>`).join('')}</div>`
      + '<button class="fb spb"></button>';
    this.menu = root.querySelector('.spm')!;
    this.btn = root.querySelector('.spb')!;
    this.menu.addEventListener('click', e => {
      const v = (e.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.sp;
      if (v) this.pick(+v);
    });
    this.press();
    // マウスは乗せると一覧を出し、離れたら閉じる
    root.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') this.open(true); });
    root.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') this.open(false); });
    // 一覧の外を押したら閉じる
    addEventListener('pointerdown', e => { if (!root.contains(e.target as Node)) this.open(false); });
    this.draw();
  }

  /** 今の速さを映す（吹き出し・警報などが速さを変えたときも呼ぶ） */
  set(v: number): void {
    if (v > 0) this.last = v;
    this.speed = v;
    this.draw();
  }

  open(on: boolean): void { this.root.classList.toggle('so', on); }

  private pick(v: number) {
    this.open(false);
    this.onPick(v);
  }

  private draw() {
    const run = this.speed > 0;
    this.btn.innerHTML = `${icon(run ? 'pause' : 'play', 26, 2.6)}<small>×${this.last}</small>`;
    this.btn.classList.toggle('st', !run);
    this.btn.setAttribute('aria-label', run ? `×${this.speed} で進めている。押すと時間を止める` : `時間を止めている。押すと ×${this.last} で進める`);
    this.btn.title = `${run ? '時間を止める（止めたままでも操作できる）' : `×${this.last} で進める`}。長押しで速さを選ぶ`;
    for (const b of this.menu.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', +b.dataset.sp! === this.last);
  }

  /** 押す・長押し・滑らせ */
  private press() {
    const b = this.btn;
    let at: [number, number] | null = null, held = false, timer = 0, over: HTMLButtonElement | null = null;
    const hover = (x: number, y: number) => {
      const t = document.elementFromPoint(x, y)?.closest<HTMLButtonElement>('.spm button') ?? null;
      if (t === over) return;
      over?.classList.remove('ov');
      t?.classList.add('ov');
      over = t;
    };
    b.addEventListener('pointerdown', e => {
      if (e.button) return;
      at = [e.clientX, e.clientY];
      held = false;
      b.setPointerCapture(e.pointerId);
      timer = window.setTimeout(() => { held = true; this.open(true); }, HOLD);
    });
    b.addEventListener('pointermove', e => {
      if (!at) return;
      if (!held && at[1] - e.clientY > SLIDE) { clearTimeout(timer); held = true; this.open(true); }
      if (held) hover(e.clientX, e.clientY);
    });
    const end = (cancel: boolean) => {
      clearTimeout(timer);
      if (!at) return;
      at = null;
      const t = over;
      over?.classList.remove('ov');
      over = null;
      if (cancel) return;
      if (t) this.pick(+t.dataset.sp!);
      else if (!held) this.onPick(toggled(this.speed, this.last));
    };
    b.addEventListener('pointerup', () => end(false));
    b.addEventListener('pointercancel', () => end(true));
    // 押した動きは pointerup で受けるので、click はキーボード（detail が 0）だけ
    b.addEventListener('click', e => { if (e.detail === 0) this.onPick(toggled(this.speed, this.last)); });
  }
}
