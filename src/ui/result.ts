// 結果（収穫・枯死・時間切れ）：v1.2 区切り5 から窓ではなく下の吹き出しに出す

import { CROPS, type Result } from '../sim';
import type { Msg } from './bubble';
import { cropIcon } from './cropicons';
import { SYMPTOMS, symptomDot } from './symptoms';

/** 品質を下げた原因（品質の低下分が 1% 以上のものを大きい順に3つまで） */
function lossHtml(r: Result): string {
  const top = r.losses.filter(l => l.value >= 0.01).slice(0, 3);
  if (!top.length) return '<div class="ls"><b>品質を下げた原因</b>なし。ずっと適正帯に保てました。</div>';
  return '<div class="ls"><b>品質を下げた原因</b>' + top.map(l => {
    const sy = SYMPTOMS[l.key];
    return `${symptomDot(l.key)}${sy.label}（${sy.name}） −${(l.value * 100).toFixed(0)}%`;
  }).join('<br>') + '</div>';
}

const TITLE: Record<Result['outcome'], (r: Result, crop: string) => [string, string]> = {
  harvest: (r, crop) => ['収穫できました', `${CROPS[crop].part}を刈り取りました。<br>等級 ${r.grade}（品質 ${(r.quality * 100).toFixed(0)}%）`],
  dead: () => ['枯死しました', '健康度が0になりました。'],
  late: () => ['収穫に至りませんでした', '成長が遅れすぎました。'],
};

/**
 * 結果の吹き出し（名札は栽培日誌。1ページ目に等級と品質を下げた原因、2ページ目に収量・お金と次の選択肢）。
 * onRestart には次に育てる作物を渡す（「もう一度」は同じ作物、下の段で別の作物）。
 * 課題中は task を渡し、課題の判定（verdictHtml）を足し、選択肢を actions（ボタンは data-ta）に替える。note は自己ベストの更新など
 */
export function resultMsg(r: Result, crop: string, onRestart: (crop: string) => void, task?: { html: string; actions: string; onAction: (a: string) => void }, note = ''): Msg {
  const [title, sub] = TITLE[r.outcome](r, crop), c = r.costs, yen = (v: number) => `¥${Math.round(v).toLocaleString()}`;
  // 利益は先頭に（低い画面では表の下の方がスクロールしないと見えない）
  const money = '<table>'
    + `<tr><td><b>利益</b></td><td><b>${r.profit < 0 ? '−' : ''}${yen(Math.abs(r.profit))}</b></td></tr>`
    + `<tr><td>収量（1トレイ）</td><td>${r.yieldG.toFixed(0)} g</td></tr><tr><td>売上（直売）</td><td>${yen(r.sales)}</td></tr>`
    + `<tr><td>種・培地</td><td>−${yen(c.seed + c.medium)}</td></tr><tr><td>電気代</td><td>−${yen(c.power)}</td></tr>`
    + `<tr><td>包装</td><td>−${yen(c.pack)}</td></tr><tr><td>養液・調整剤</td><td>−${yen(c.supplies)}</td></tr>`
    + '</table><small class="rn">家賃・人件費は含めない。経営モードと同じ単価・費用（推定）</small>';
  const actions = task ? task.actions : `<button data-crop="${crop}" class="wd on">もう一度育てる</button>`
    + `<small>別の作物で</small><div class="g3">${Object.entries(CROPS).filter(([id]) => id !== crop)
      .map(([id, c]) => `<button data-crop="${id}" class="nm">${cropIcon(id, 18)}${shortName(c.name)}</button>`).join('')}</div>`;
  return {
    key: `result:${r.outcome}:${crop}:${r.quality}:${r.profit}`, speaker: '栽培日誌', tone: 'result', prio: 40, closable: false,
    pages: [`<h2>${title}</h2><div>${sub}</div>${note}${lossHtml(r)}`, `<div class="rs">${money}${task?.html ?? ''}</div>`], actions,
    on: b => {
      if (b.dataset.crop) onRestart(b.dataset.crop);
      else if (b.dataset.ta && task) task.onAction(b.dataset.ta);
      else return true;
    },
  };
}

/** ボタン用の短い名前（括弧の補足を外す） */
export const shortName = (name: string) => name.replace(/（.*）/, '');
