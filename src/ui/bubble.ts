// 下の吹き出し（v1.2 区切り5）：案内・観察メモ・警報・結果・課題の判定を1つの吹き出しで読ませる。
// 名札はキャラクターでなく設備（作業手順書・栽培日誌・制御盤など。マスコットは置かないと決めている）。
// ページ送り（次へ）・選択肢（中のボタン）を持つ。文は一度に全部出す（1字ずつ送ると、読む人を待たせるため）。
// 出す物は2種類：出し続ける物（set。案内・警報）と、順に読む物（push。観察メモ・結果など）。優先度の高い方から1つだけ出す。
// 続けて来た観察メモは1つにまとめ、残りは件数だけ出す（1回閉じれば済むように）。
// どれを出すかは DOM のない BubbleQueue が決める（Vitest で検査する）

export type Tone = 'guide' | 'memo' | 'alarm' | 'result' | 'offer';

export interface Msg {
  /** 同じ key で出し直すと、出し直しの動きなしで中身だけ替える（警報の残り時間など） */
  key: string;
  /** 名札（設備の名前） */
  speaker: string;
  tone: Tone;
  /** ページごとの HTML（長ければこの部分だけがスクロールする） */
  pages: string[];
  /** 最後のページで選ぶボタンの HTML。本文が長くても隠れないように、スクロールの外に出す */
  actions?: string;
  /** 大きいほど先に出す（結果 40・警報 30・案内 20・申し出 15・観察メモ 10） */
  prio: number;
  /** 出している間は時間を止める。slow は閉じたら ×1 までに戻す（警報。速いままだと気づく前に根が傷む） */
  pause?: 'stop' | 'slow';
  /** 時間を止めない吹き出しを、触らなければこの秒数で閉じる */
  ttl?: number;
  /** 全部を読み返せるタブの名前（「記録」「帳簿」）。同じ名前の物が続けて来たら、1つにまとめて残りの件数を出す */
  log?: string;
  /** 「わかった」で閉じられるか（既定はできる。案内・結果は中のボタンで進める） */
  closable?: boolean;
  /** 中のボタンを押したとき。true を返すと開いたまま（既定は閉じる） */
  on?(b: HTMLButtonElement): boolean | void;
  /** 閉じたとき（押して閉じた・時間で閉じた・出す元が消した） */
  onClose?(): void;
}

/** 出す物の選び方（DOM なし）：出し続ける物と順に読む物から、優先度の高い順（同じなら先に来た方） */
export class BubbleQueue {
  private slots = new Map<string, { msg: Msg; seq: number }>();
  /** 順に読む物。rest はまとめた残りの key */
  private queue: { msg: Msg; seq: number; rest: Set<string> }[] = [];
  private seq = 0;
  /** 順に読む物の上限（あふれたら古い方から捨てる。全部は日誌で読み返せる） */
  constructor(private max = 4) {}

  /** 出し続ける物を置く・替える（null で消す）。slot は案内・警報など出す元ごとの名前 */
  set(slot: string, msg: Msg | null): void {
    const old = this.slots.get(slot);
    if (!msg) { if (old) { this.slots.delete(slot); old.msg.onClose?.(); } return; }
    // 中身を替えるだけなら順番は変えない
    this.slots.set(slot, { msg, seq: old && old.msg.key === msg.key ? old.seq : ++this.seq });
  }

  has(slot: string): boolean { return this.slots.has(slot); }

  /**
   * 順に読む物を足す。同じ key がまだ残っていれば新しい方に替える。
   * 観察メモ（log のある物）は、残っている1つにまとめる。出すのは先に来た方で、時間を止める物（初めての症状）が後から来たらそちらに替える
   */
  push(msg: Msg): void {
    const same = this.queue.find(q => q.msg.key === msg.key) ?? (msg.log ? this.queue.find(q => q.msg.log === msg.log) : undefined);
    if (same?.msg.key === msg.key) { same.msg = msg; return; }
    if (same) {
      const [lead, other] = msg.pause && !same.msg.pause ? [msg, same.msg] : [same.msg, msg];
      same.msg = lead;
      same.rest.add(other.key).delete(lead.key);
      return;
    }
    this.queue.push({ msg, seq: ++this.seq, rest: new Set() });
    while (this.queue.length > this.max) {
      // 捨てるのは優先度の低い物の古い方から
      const low = Math.min(...this.queue.map(q => q.msg.prio)), i = this.queue.findIndex(q => q.msg.prio === low);
      this.queue.splice(i, 1);
    }
  }

  /** 今出す物 */
  current(): Msg | null {
    let best: { msg: Msg; seq: number } | null = null;
    for (const c of [...this.slots.values(), ...this.queue]) if (!best || c.msg.prio > best.msg.prio || (c.msg.prio === best.msg.prio && c.seq < best.seq)) best = c;
    return best?.msg ?? null;
  }

  /** 今出している物のあとに待っている数 */
  waiting(): number {
    return this.slots.size + this.queue.length - (this.current() ? 1 : 0);
  }

  /** 今出している物にまとめた残りの数 */
  rest(): number {
    const m = this.current();
    return this.queue.find(q => q.msg === m)?.rest.size ?? 0;
  }

  /** key の物を閉じる（出し続ける物なら置き場から外す） */
  close(key: string): void {
    for (const [slot, c] of this.slots) if (c.msg.key === key) { this.slots.delete(slot); c.msg.onClose?.(); }
    const q = this.queue.find(c => c.msg.key === key);
    if (q) { this.queue = this.queue.filter(c => c !== q); q.msg.onClose?.(); }
  }

  /** 全部閉じる（モードを変えた・始め直した）。keep に入れた置き場は残す */
  clear(keep: string[] = []): void {
    for (const slot of [...this.slots.keys()]) if (!keep.includes(slot)) this.set(slot, null);
    const q = this.queue;
    this.queue = [];
    for (const c of q) c.msg.onClose?.();
  }
}

export interface BubbleHooks {
  speed(): number;
  setSpeed(v: number): void;
  /** 吹き出しの大きさが変わったとき（3D の領域は変えないが、通知の位置を合わせ直す） */
  onChange?(): void;
}

/** 吹き出しの表示（#gd）。update は HUD と同じ間隔で呼ぶ */
export class Bubble {
  readonly q = new BubbleQueue();
  private el: HTMLElement;
  private spk: HTMLElement;
  private body: HTMLElement;
  private act: HTMLElement;
  private foot: HTMLElement;
  private shown: Msg | null = null;
  private page = 0;
  /** 描いた中身（変わったときだけ書き換える。本文と下の段を分ける） */
  private drawn = { body: '', act: '', foot: '', page: -1, key: '' };
  /** 時間で閉じる時刻（触ったら null） */
  private closeAt: number | null = null;
  /** 吹き出しで止める前の速さ（閉じたら戻す）と、戻すときに ×1 までにするか */
  private held: number | null = null;
  private slow = false;

  constructor(private hooks: BubbleHooks) {
    this.el = document.getElementById('gd')!;
    this.el.innerHTML = '<div class="spk"></div><div class="gdb"></div><div class="gda"></div><div class="gdf"></div><i class="gtt"></i>';
    [this.spk, this.body, this.act, this.foot] = [...this.el.children] as HTMLElement[];
    this.el.addEventListener('click', e => this.onClick(e));
    // 触ったら（読んでいる）時間では閉じない
    this.el.addEventListener('pointerenter', () => this.keep());
    this.el.addEventListener('toggle', () => this.keep(), true);
    requestAnimationFrame(t => this.frame(t));
  }

  set(slot: string, msg: Msg | null): void { this.q.set(slot, msg); this.update(); }
  has(slot: string): boolean { return this.q.has(slot); }
  push(msg: Msg): void { this.q.push(msg); this.update(); }
  close(key: string): void { this.q.close(key); this.update(); }
  clear(keep: string[] = []): void { this.q.clear(keep); this.update(); }
  /** 今出している物（確認用） */
  get current(): Msg | null { return this.shown; }

  /** 出す物を選び直して描く（同じなら触らない） */
  update(): void {
    const m = this.q.current(), fresh = !!m && m.key !== this.drawn.key;
    if (fresh) this.page = 0;
    this.shown = m;
    this.hold(m, fresh);
    if (!m) {
      if (this.drawn.key) {
        this.drawn = { body: '', act: '', foot: '', page: -1, key: '' };
        this.keep();
        this.el.style.display = 'none';
        this.body.innerHTML = this.act.innerHTML = this.foot.innerHTML = '';
        this.hooks.onChange?.();
      }
      return;
    }
    this.page = Math.min(this.page, m.pages.length - 1);
    const body = m.pages[this.page], foot = this.footHtml(m), act = (this.page === m.pages.length - 1 && m.actions) || '', turned = fresh || this.page !== this.drawn.page;
    if (fresh) {
      this.el.className = `pn t-${m.tone}`;
      this.spk.innerHTML = m.speaker;
      this.el.style.display = 'flex';
      // 出るときのばね（同じ要素で出し直すので、アニメーションを掛け直す）
      this.el.style.animation = 'none';
      void this.el.offsetWidth;
      this.el.style.animation = '';
    }
    if (fresh || act !== this.drawn.act) { this.act.innerHTML = act; this.act.style.display = act ? '' : 'none'; }
    if (fresh || foot !== this.drawn.foot) { this.foot.innerHTML = foot; this.foot.style.display = foot ? '' : 'none'; }
    if (body !== this.drawn.body || turned) {
      this.body.innerHTML = body;
      if (turned) { this.body.scrollTop = 0; this.timer(m); }
    }
    const changed = fresh || turned || act !== this.drawn.act || foot !== this.drawn.foot || body !== this.drawn.body;
    this.drawn = { body, act, foot, page: this.page, key: m.key };
    if (changed) this.hooks.onChange?.();
  }

  private footHtml(m: Msg): string {
    const last = this.page >= m.pages.length - 1, more = this.q.waiting();
    const btns: string[] = [];
    if (this.page > 0) btns.push('<button data-bn="prev">戻る</button>');
    if (!last) btns.push('<button data-bn="next" class="on">次へ</button>');
    else if (m.closable !== false) btns.push(`<button data-bn="close"${more ? '' : ' class="on"'}>${more ? `次（あと${more}件）` : 'わかった'}</button>`);
    const n = this.q.rest(), note = m.pages.length > 1 ? `${this.page + 1}/${m.pages.length}`
      : m.log ? (n ? `ほか${n}件は「${m.log}」に` : `「${m.log}」で読み返せる`) : '';
    const pg = note ? `<small class="gpg">${note}</small>` : '';
    return btns.length || pg ? pg + btns.join('') : '';
  }

  /** 時間を止めない吹き出しは、出したときに閉じる時刻を決める（減っていく線で見せる） */
  private timer(m: Msg) {
    this.keep();
    if (!m.ttl || m.pause || this.page < m.pages.length - 1) return;
    this.closeAt = performance.now() + m.ttl * 1000;
    this.el.style.setProperty('--ttl', m.ttl + 's');
    void this.el.offsetWidth;
    this.el.classList.add('tt');
  }

  /** 読んでいるので時間では閉じない */
  private keep() {
    this.closeAt = null;
    this.el.classList.remove('tt');
  }

  private frame(now: number) {
    if (this.closeAt !== null && now >= this.closeAt && this.shown) { this.closeAt = null; this.q.close(this.shown.key); this.update(); }
    requestAnimationFrame(x => this.frame(x));
  }

  private onClick(e: Event) {
    const m = this.shown;
    if (!m) return;
    this.keep();
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b) return;
    const nav = b.dataset.bn;
    if (nav === 'next') { this.page++; this.update(); return; }
    if (nav === 'prev') { this.page--; this.update(); return; }
    if (nav === 'close') { this.q.close(m.key); this.update(); return; }
    if (b.disabled) return;
    if (m.on?.(b) === true) { this.update(); return; }
    this.q.close(m.key);
    this.update();
  }

  /**
   * 時間を止める吹き出しを新しく出したら止め、なくなったら元の速さに戻す。
   * 出している間に遊ぶ人が速さを変えていたら戻さない
   */
  private hold(m: Msg | null, fresh: boolean) {
    if (m?.pause) {
      if (m.pause === 'slow') this.slow = true;
      if (fresh && this.hooks.speed() > 0) { this.held ??= this.hooks.speed(); this.hooks.setSpeed(0); }
    } else if (this.held !== null) {
      if (this.hooks.speed() === 0) this.hooks.setSpeed(this.slow ? Math.min(this.held, 1) : this.held);
      this.held = null;
      this.slow = false;
    } else this.slow = false;
  }
}
