// 下の吹き出し（v1.2 区切り5）：案内・観察メモ・警報・結果・課題の判定を1つの吹き出しで読ませる。
// 名札はキャラクターでなく設備（作業手順書・栽培日誌・制御盤など。マスコットは置かないと決めている）。
// 文字送り（1字ずつ出す。押すと全部出る）・ページ送り（次へ ▼）・選択肢（中のボタン）を持つ。
// 出す物は2種類：出し続ける物（set。案内・警報）と、順に読む物（push。観察メモ・結果など）。優先度の高い方から1つだけ出す。
// どれを出すかは DOM のない BubbleQueue が決める（Vitest で検査する）

export type Tone = 'guide' | 'memo' | 'alarm' | 'result' | 'offer';

export interface Msg {
  /** 同じ key で出し直すと、文字送りをせずに中身だけ替える（警報の残り時間など） */
  key: string;
  /** 名札（設備の名前） */
  speaker: string;
  tone: Tone;
  /** ページごとの HTML。最後のページで選択肢（中のボタン）を押す */
  pages: string[];
  /** 大きいほど先に出す（結果 40・警報 30・案内 20・申し出 15・観察メモ 10） */
  prio: number;
  /** 出している間は時間を止める。slow は閉じたら ×1 までに戻す（警報。速いままだと気づく前に根が傷む） */
  pause?: 'stop' | 'slow';
  /** 時間を止めない吹き出しを、触らなければこの秒数で閉じる（文字を出し終えてから数える） */
  ttl?: number;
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
  private queue: { msg: Msg; seq: number }[] = [];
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

  /** 順に読む物を足す。同じ key がまだ残っていれば新しい方に替える */
  push(msg: Msg): void {
    this.queue = this.queue.filter(q => q.msg.key !== msg.key);
    this.queue.push({ msg, seq: ++this.seq });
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

/** 文字送りの速さ（字/秒） */
const CPS = 70;
const REDUCED = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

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
  private foot: HTMLElement;
  private shown: Msg | null = null;
  private page = 0;
  /** 描いた中身（変わったときだけ書き換える。文字送りの途中で書き換えないように本文と下の段を分ける） */
  private drawn = { body: '', foot: '', page: -1, key: '' };
  /** 文字送り中の文字（テキストノードと全文） */
  private typing: { nodes: [Text, string][]; total: number; at: number; start: number } | null = null;
  /** 時間で閉じる時刻（触ったら null） */
  private closeAt: number | null = null;
  /** 吹き出しで止める前の速さ（閉じたら戻す）と、戻すときに ×1 までにするか */
  private held: number | null = null;
  private slow = false;

  constructor(private hooks: BubbleHooks) {
    this.el = document.getElementById('gd')!;
    this.el.innerHTML = '<div class="spk"></div><div class="gdb"></div><div class="gdf"></div><i class="gtt"></i>';
    [this.spk, this.body, this.foot] = [...this.el.children] as HTMLElement[];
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
        this.drawn = { body: '', foot: '', page: -1, key: '' };
        this.typing = null;
        this.closeAt = null;
        this.el.style.display = 'none';
        this.body.innerHTML = this.foot.innerHTML = '';
        this.hooks.onChange?.();
      }
      return;
    }
    this.page = Math.min(this.page, m.pages.length - 1);
    const body = m.pages[this.page], foot = this.footHtml(m), turned = fresh || this.page !== this.drawn.page;
    if (fresh) {
      this.el.className = `pn t-${m.tone}`;
      this.spk.innerHTML = m.speaker;
      this.el.style.display = 'flex';
      // 出るときのばね（同じ要素で出し直すので、アニメーションを掛け直す）
      this.el.style.animation = 'none';
      void this.el.offsetWidth;
      this.el.style.animation = '';
    }
    if (fresh || foot !== this.drawn.foot) { this.foot.innerHTML = foot; this.foot.style.display = foot ? '' : 'none'; }
    if (body !== this.drawn.body || turned) {
      this.typing = null;
      this.body.innerHTML = body;
      // 文字送りは新しく出した・ページを送ったときだけ（警報の残り時間などの書き換えでは全部出す）
      if (turned) this.type();
    }
    const changed = fresh || turned || foot !== this.drawn.foot || body !== this.drawn.body;
    this.drawn = { body, foot, page: this.page, key: m.key };
    if (changed) this.hooks.onChange?.();
  }

  private footHtml(m: Msg): string {
    const last = this.page >= m.pages.length - 1, more = this.q.waiting();
    const btns: string[] = [];
    if (this.page > 0) btns.push('<button data-bn="prev">戻る</button>');
    if (!last) btns.push('<button data-bn="next" class="on">次へ ▼</button>');
    else if (m.closable !== false) btns.push(`<button data-bn="close"${more ? '' : ' class="on"'}>${more ? `次（あと${more}件）▼` : 'わかった'}</button>`);
    const pg = m.pages.length > 1 ? `<small class="gpg">${this.page + 1}/${m.pages.length}</small>` : '';
    return btns.length || pg ? pg + btns.join('') : '';
  }

  /** 文字送り：本文のテキストノードを空にして、frame で少しずつ戻す */
  private type() {
    this.closeAt = null;
    this.el.classList.remove('tt');
    if (REDUCED?.matches) { this.typed(); return; }
    const nodes: [Text, string][] = [];
    const w = document.createTreeWalker(this.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) { const t = n as Text; nodes.push([t, t.data]); t.data = ''; }
    const total = nodes.reduce((a, [, s]) => a + s.length, 0);
    if (!total) { this.typed(); return; }
    this.el.classList.add('typ');
    this.typing = { nodes, total, at: 0, start: performance.now() };
  }

  /** 文字送りを終える（全部出す） */
  private finish() {
    if (!this.typing) return;
    for (const [t, s] of this.typing.nodes) t.data = s;
    this.typing = null;
    this.typed();
  }

  /** 出し終えたら：時間を止めない吹き出しは閉じる時刻を決める（減っていく線で見せる） */
  private typed() {
    this.el.classList.remove('typ');
    const m = this.shown;
    if (m?.ttl && !m.pause && this.page === m.pages.length - 1) {
      this.closeAt = performance.now() + m.ttl * 1000;
      this.el.style.setProperty('--ttl', m.ttl + 's');
      this.el.classList.remove('tt');
      void this.el.offsetWidth;
      this.el.classList.add('tt');
    }
  }

  /** 読んでいるので時間では閉じない */
  private keep() {
    this.closeAt = null;
    this.el.classList.remove('tt');
  }

  private frame(now: number) {
    const t = this.typing;
    if (t) {
      const n = Math.min(t.total, Math.floor(((now - t.start) / 1000) * CPS));
      if (n > t.at) {
        let left = n;
        for (const [node, s] of t.nodes) {
          const k = Math.min(s.length, Math.max(0, left));
          if (node.data.length !== k) node.data = s.slice(0, k);
          left -= s.length;
        }
        t.at = n;
      }
      if (n >= t.total) { this.typing = null; this.typed(); }
    }
    if (this.closeAt !== null && now >= this.closeAt && this.shown) { this.closeAt = null; this.q.close(this.shown.key); this.update(); }
    requestAnimationFrame(x => this.frame(x));
  }

  private onClick(e: Event) {
    const m = this.shown;
    if (!m) return;
    this.keep();
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    // 本文を押したら文字送りを終える（ボタンは文字送りの途中でも効く）
    if (!b) { if (this.typing && !(e.target as HTMLElement).closest('summary')) this.finish(); return; }
    const nav = b.dataset.bn;
    if (nav === 'next') { if (this.typing) this.finish(); else { this.page++; this.update(); } return; }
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
