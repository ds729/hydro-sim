// 警報：停電・ポンプの停止。栽培モードと経営モードで共用する。文言はここで作る（sim は設備の状態を持つだけ）。
// 起きたときは制御盤の吹き出しで説明し（時間を止める）、閉じてもまだ続いていれば左上に1行の札（止まったポンプの「直す」つき）を出す

import { BUSINESS, type FacilityState } from '../sim';
import type { Msg } from './bubble';

/** 続いている警報の1件。key は起きたことごとに違う（新しく起きたものだけ吹き出しで知らせる） */
export interface Alarm { key: string; /** 止まった区画の名前（ポンプの停止だけ） */ name?: string; title: string; /** 札に出す短い名前（なければ title） */ chip?: string; sub?: string; note: string; fix?: string }

/** 今続いている警報。pumps は [区画の id, 表示名]。ups は非常用電源（停電中もポンプが回る） */
export function alarms(fs: FacilityState, pumps: readonly [string, string][], opts: { ups?: boolean } = {}): Alarm[] {
  const out: Alarm[] = [];
  if (fs.outage > 0) {
    out.push({
      key: 'outage', title: '停電中', sub: `あと約 ${fs.outage}時間`,
      note: `照明とポンプが止まっている。${opts.ups ? '非常用電源でポンプは動いている。' : '電気が戻るのを待つ。'}照明が点く時間帯は育たない。`,
    });
  }
  for (const [id, name] of pumps) {
    if (!fs.pumpDown.includes(id)) continue;
    out.push({ key: `pump:${id}`, name, title: `${name}のポンプ停止`, ...(pumps.length > 1 ? {} : { chip: 'ポンプ停止' }), note: '吸い込み口の詰まり。養液が循環せず、酸素が減っていく。1日放っておくと根が酸欠になる。', fix: id });
  }
  return out;
}

const fixBtn = (a: Alarm, labor: boolean, name = '') => `<button data-fix="${a.fix}">${name ? `${name}を` : ''}直す${labor ? `<small>${BUSINESS.laborMin.fixPump}分</small>` : ''}</button>`;

/** 左上の札（1件1行。説明は吹き出しに出したので書かない）。何も起きていなければ空 */
export function alarmHtml(list: readonly Alarm[], opts: { labor?: boolean } = {}): string {
  return list.map(a => `<div class="alr"><b>${a.chip ?? a.title}</b>${a.sub ? `<span>${a.sub}</span>` : ''}${a.fix ? fixBtn(a, !!opts.labor) : ''}</div>`).join('');
}

/** 制御盤の吹き出し（続いている警報を全部）。直せる物があれば「直す」と「あとで」（閉じて札だけ残す）、なければ「わかった」。止まったポンプが2つ以上なら、説明は1回だけにしてボタンを並べる */
export function alarmMsg(list: readonly Alarm[], opts: { labor?: boolean; onFix(id: string): void }): Msg {
  const fixes = list.filter(a => a.fix), one = fixes.length === 1, later = '<button data-bn="close">あとで</button>';
  const head = (a: Alarm) => `<b>${a.title}</b>${a.sub ? `（${a.sub}）` : ''}<p>${a.note}</p>`;
  const all = list.filter(a => !a.fix);
  if (fixes.length) all.push({ ...fixes[0], title: `${fixes.map(a => a.name).join('・')}のポンプ停止` });
  return {
    key: 'alarm:' + list.map(a => a.key).join(','),
    speaker: '制御盤', tone: 'alarm', prio: 30, pause: 'slow', closable: !fixes.length,
    pages: [all.map(head).join('')],
    actions: fixes.length ? `<div class="g">${fixes.map(a => fixBtn(a, !!opts.labor, one ? '' : a.name)).join('')}${later}</div>` : '',
    on: b => {
      if (!b.dataset.fix) return true;
      opts.onFix(b.dataset.fix);
      // ほかにも止まったポンプがあれば、開いたまま続けて直せるようにする
      return !one;
    },
  };
}

/** 記録の from 番目以降に、警報を出すイベント（停電・ポンプの停止）があるか。あれば時間の速さを落とす */
export const alarmed = (log: readonly { kind: string }[], from: number) => log.slice(from).some(e => e.kind === 'outage' || e.kind === 'pumpStop');
