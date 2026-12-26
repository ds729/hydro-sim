// 道具（操作盤の下の段）。ボタンはコマンドを sim に渡すだけ。値段は supplies.json から出す

import { SUPPLIES, type Command } from '../sim';
import { icon, type IconName } from './icons';

interface Tool { key: string; icon: IconName; label: string; title: string; command: Command }

const BED = 'bed';
export const TOOLS: Tool[] = [
  { key: '1', icon: 'flask', label: '肥料', title: '肥料を10mL追加（ECが上がる）', command: { type: 'dose', target: BED, supply: 'fertilizer', amount: 10 } },
  { key: '2', icon: 'drop', label: '水', title: '水を0.2L追加（ECが下がり、液量が増える）', command: { type: 'dose', target: BED, supply: 'water', amount: 0.2 } },
  { key: '3', icon: 'down', label: 'pH を下げる', title: 'pHを0.3下げる', command: { type: 'dose', target: BED, supply: 'phDown', amount: 1 } },
  { key: '4', icon: 'up', label: 'pH を上げる', title: 'pHを0.3上げる', command: { type: 'dose', target: BED, supply: 'phUp', amount: 1 } },
  { key: '5', icon: 'swap', label: '全交換', title: '養液を初期状態に入れ替える', command: { type: 'replaceSolution', target: BED } },
];

const price = (c: Command) =>
  c.type === 'dose' ? SUPPLIES[c.supply].pricePerUnit * c.amount : SUPPLIES.solution.pricePerUnit;

/**
 * 道具を作り、クリックとキー 1〜5 でコマンドを送る。
 * 返す関数で値段の表示を n 倍にする（経営モードは棚＝トレイ8枚分に効くので 8 倍）
 */
export function mountTools(bar: HTMLElement, send: (c: Command) => void): (n: number) => void {
  const prices: [HTMLElement, number][] = [];
  for (const t of TOOLS) {
    const b = document.createElement('button'), p = price(t.command);
    b.className = 'tl';
    b.dataset.k = t.key;
    // 道具ごとの色（淡い地に色の線画）。pH はリトマス紙に合わせて下げる＝赤・上げる＝青（style.css の --t-*）
    b.style.setProperty('--tc', `var(--t-${t.command.type === 'dose' ? t.command.supply : 'solution'})`);
    b.title = `${t.title}（キー${t.key}）`;
    b.innerHTML = `<b>${icon(t.icon, 28)}</b><span>${t.label}</span><em>${p ? '¥' + p : '無料'}</em>`;
    b.onclick = () => {
      send(t.command);
      // 押した感触（縮んで戻る）
      b.classList.remove('tap');
      void b.offsetWidth;
      b.classList.add('tap');
    };
    bar.appendChild(b);
    prices.push([b.querySelector('em')!, p]);
  }
  addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    // 欄に入力しているとき（ルールのしきい値など）は数字キーを道具に使わない
    if ((e.target as HTMLElement | null)?.closest?.('input,select,textarea')) return;
    (bar.querySelector(`[data-k="${e.key}"]`) as HTMLButtonElement | null)?.click();
  });
  return n => { for (const [em, p] of prices) em.textContent = p ? '¥' + p * n : '無料'; };
}
