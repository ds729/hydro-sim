// 記録の新しい分を、吹き出し（観察メモ・取引の申し出）と流れて消える通知（操作・朝の記録など）に振り分ける（v1.2 区切り5）。
// 停電・ポンプの停止は警報（alarm.ts）が設備の状態から出すので、ここでは扱わない。月の締めは帳簿を開く（farm.ts）。
// DOM なし（吹き出し・通知は受け口 FeedSinks に渡す）。Vitest で振り分けを検査する

import { cropSpec, type FarmCommand, type FarmEvent, type FarmState, type SimEvent, type SimState } from '../sim';
import type { Msg } from './bubble';
import { farmRow } from './farmlog';
import { adviceHtml, commandText, eventStyle, eventText, hypoxiaHtml } from './journal';

export interface FeedSinks {
  bubble(m: Msg): void;
  notice(icon: string, text: string, opts?: { cls?: string; merge?: string }): void;
  /** 観察メモを吹き出しに出さない（初回の案内の間。案内の吹き出しが同じことを教える） */
  quiet?(): boolean;
}

/** 時間を止めない観察メモを閉じるまでの秒数 */
export const MEMO_TTL = 15;

/** 記録の振り分け：memo＝観察メモの吹き出し、offer＝申し出の吹き出し、notice＝通知、null＝出さない */
export type Route = 'memo' | 'offer' | 'notice' | null;

export function growRoute(e: SimEvent): Route {
  switch (e.kind) {
    case 'advice': case 'hypoxia': return 'memo';
    case 'command': case 'morning': case 'powerBack': return 'notice';
    default: return null;
  }
}

export function farmRoute(e: FarmEvent): Route {
  switch (e.kind) {
    case 'advice': case 'hypoxia': case 'dead': case 'expired': case 'contractLost': return 'memo';
    case 'delivery': return e.cause ? 'memo' : 'notice';
    case 'offer': return 'offer';
    case 'outage': case 'pumpStop': case 'month': return null;
    default: return 'notice';
  }
}

/** 観察メモの種類（種類ごとに初めての1回だけ時間を止める。2回目からは止めずに出して、しばらくで閉じる） */
function memoKind(e: SimEvent | FarmEvent): string {
  switch (e.kind) {
    case 'advice': return `${e.factor}.${e.side}`;
    case 'hypoxia': return 'o2.low';
    case 'dead': return `dead.${e.reason}`;
    case 'delivery': return `short.${e.cause}`;
    default: return e.kind;
  }
}

/** 文の先頭のアイコン（emoji）と残り。アイコンがなければ fallback */
export function splitIcon(text: string, fallback: string): [string, string] {
  const m = /^(\S+)\s+(.*)$/su.exec(text);
  return m && /\p{Extended_Pictographic}/u.test(m[1]) ? [m[1], m[2]] : [fallback, text];
}

/** 記録を読んだ位置と、出した観察メモの種類。記録が替わった（始め直した・課題に入った）ら読み直す */
export class Feed {
  private log: readonly unknown[] | null = null;
  private n = 0;
  private seen = new Set<string>();

  constructor(private sinks: FeedSinks) {}

  /** 新しい記録か。替わったときは今までの分を読まずに、そこから先を読む */
  private fresh<T>(log: readonly T[]): T[] {
    if (log !== this.log) { this.log = log; this.n = log.length; this.seen.clear(); return []; }
    const out = log.slice(this.n);
    this.n = log.length;
    return out;
  }

  /** 観察メモの吹き出し：初めての種類は時間を止める */
  private memo(e: SimEvent | FarmEvent, key: string, speaker: string, html: string, journal: string) {
    if (this.sinks.quiet?.()) return;
    const kind = memoKind(e), first = !this.seen.has(kind);
    this.seen.add(kind);
    this.sinks.bubble({
      key, speaker, tone: 'memo', prio: 10, pages: [html + `<small class="gj">${journal}</small>`],
      ...(first ? { pause: 'stop' as const } : { ttl: MEMO_TTL }),
    });
  }

  /** 栽培モード */
  grow(s: SimState): void {
    for (const e of this.fresh(s.log)) {
      const r = growRoute(e);
      if (r === 'memo' && (e.kind === 'advice' || e.kind === 'hypoxia')) {
        const html = e.kind === 'advice' ? adviceHtml(e, cropSpec(s)) : hypoxiaHtml(e);
        this.memo(e, `memo:${e.hour}:${memoKind(e)}`, '📖 栽培日誌', html, '📱 タブレットの日誌でいつでも読み返せる');
      } else if (r === 'notice' && e.kind !== 'advice' && e.kind !== 'hypoxia') {
        if (e.kind === 'command' && e.auto) {
          // 自動の操作は続けて起きたら1つにまとめて数える
          this.sinks.notice('⚙', `自動（行${(e.rule ?? 0) + 1}）：${commandText(e.command)}`, { cls: 'u', merge: 'auto' });
        } else {
          const [cls, icon] = eventStyle(e), text = eventText(e);
          this.sinks.notice(icon, text.replace(/^朝の記録：/, '朝の記録　'), { cls, merge: text });
        }
      }
    }
  }

  /** 経営モード。send は申し出を受ける・断るとき */
  farm(f: FarmState, send: (c: FarmCommand) => void): void {
    for (const e of this.fresh(f.log)) {
      const r = farmRoute(e);
      if (!r) continue;
      const row = farmRow(f, e);
      if (!row) continue;
      if (r === 'memo') {
        // 同じ時刻の同じ種類（棚の苗がまとめて枯れたなど）は1つの吹き出しに
        this.memo(e, `fmemo:${e.hour}:${memoKind(e)}`, '📒 経営の記録', `<b>${row.text}</b>${row.memo ?? ''}`, '📱 タブレットの経営（記録）でいつでも読み返せる');
      } else if (r === 'offer' && e.kind === 'offer') {
        const offer = e.offer;
        this.sinks.bubble({
          key: `offer:${offer}`, speaker: '📠 ファクス', tone: 'offer', prio: 15, pause: 'stop',
          pages: [`<b>${row.text}</b>${row.memo ?? ''}<div class="g"><button data-ans="accept" class="on">受ける</button><button data-ans="decline">断る</button></div>`
            + '<small class="gj">「わかった」で閉じると、あとでタブレットの経営（契約）から答えられる。</small>'],
          on: b => { if (b.dataset.ans) send({ type: b.dataset.ans === 'accept' ? 'accept' : 'decline', offer }); },
        });
      } else {
        const [icon, text] = splitIcon(row.text, '📒');
        this.sinks.notice(icon, text, { cls: row.cls, merge: row.text });
      }
    }
  }
}
