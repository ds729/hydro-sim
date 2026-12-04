// 流れて消える通知（v1.2 区切り5）：操作・自動の操作・朝の記録などを右上に出して数秒で消す。全部は日誌（経営は記録）で読み返せる

/** 出しておく秒数と、同時に出す数 */
const LIFE = 4.2, MAX = 4;

interface Item { el: HTMLElement; merge?: string; n: number; timer: number }

export class Notices {
  private items: Item[] = [];
  constructor(private box: HTMLElement) {}

  /**
   * 通知を出す。merge が直前の通知と同じなら、新しく出さずに回数を数えて出し直す
   * （自動の操作・同じ時刻の同じ操作。文は新しい方に替える）
   */
  push(icon: string, text: string, opts: { cls?: string; merge?: string } = {}): void {
    const last = this.items.at(-1);
    if (opts.merge && last?.merge === opts.merge) {
      last.n++;
      last.el.innerHTML = this.html(icon, text, last.n);
      clearTimeout(last.timer);
      last.el.classList.remove('nt-out');
      last.timer = this.later(last);
      return;
    }
    const el = document.createElement('div');
    el.className = 'nt' + (opts.cls ? ' ' + opts.cls : '');
    el.innerHTML = this.html(icon, text, 1);
    this.box.appendChild(el);
    const it: Item = { el, merge: opts.merge, n: 1, timer: 0 };
    it.timer = this.later(it);
    this.items.push(it);
    while (this.items.length > MAX) this.drop(this.items[0], true);
  }

  /** 全部消す（モードを変えた・始め直した） */
  clear(): void {
    for (const it of [...this.items]) this.drop(it, true);
  }

  private html(icon: string, text: string, n: number) {
    return `<b>${icon}</b><span>${text}${n > 1 ? `<em> ×${n}</em>` : ''}</span>`;
  }

  private later(it: Item) {
    return window.setTimeout(() => this.drop(it, false), LIFE * 1000);
  }

  /** 消す（now でなければ、消える動きのあとで外す） */
  private drop(it: Item, now: boolean) {
    clearTimeout(it.timer);
    this.items = this.items.filter(x => x !== it);
    if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) { it.el.remove(); return; }
    it.el.classList.add('nt-out');
    setTimeout(() => it.el.remove(), 300);
  }
}
