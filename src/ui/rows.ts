// ページの一覧（課題・図鑑・帳簿）の1行：押すと下に中身が開く（details。同じ一覧の中で開くのは1つだけ）

import { icon, type IconName } from './icons';

export interface Row {
  /** 左の印（アイコン・番号・色の丸の HTML） */
  lead: string;
  title: string;
  /** 題の下の小さい字 */
  sub?: string;
  /** 右端の印（達成・見た など） */
  mark?: string;
  /** まだ見ていない・達成していない（題を薄くする） */
  dim?: boolean;
  /** はじめから開いておく */
  open?: boolean;
  body: string;
}

/** 左の印：アイコンを淡い地の四角に載せる。color は CSS の色 */
export const lead = (name: IconName, color = 'var(--mu)') => `<i class="ld" style="--tc:${color}">${icon(name, 22)}</i>`;

const rowHtml = (group: string, r: Row) =>
  `<details class="li${r.dim ? ' un' : ''}" name="${group}"${r.open ? ' open' : ''}><summary>${r.lead}<span><b>${r.title}</b>${r.sub ? `<small>${r.sub}</small>` : ''}</span>`
  + `${r.mark ? `<em>${r.mark}</em>` : ''}${icon('next', 18)}</summary><div class="lb">${r.body}</div></details>`;

/** 一覧。group は開くのを1つだけにする組の名前 */
export const listHtml = (group: string, rows: Row[]) => `<div class="card">${rows.map(r => rowHtml(group, r)).join('')}</div>`;
