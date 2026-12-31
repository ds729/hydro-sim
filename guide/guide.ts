// 遊び方と概要のページ（/hydro-sim/guide/）：作物の帯・道具の値段・症状・契約・設備・課題の表を、ゲームと同じデータから作る
// （ページに数値を書き写すと、ゲームの数値を直したときにずれるため）

import { BUSINESS, CROPS, SCENARIOS, SUPPLIES } from '../src/sim';
import { cropIcon } from '../src/ui/cropicons';
import { icon, type IconName } from '../src/ui/icons';
import { TOOLS } from '../src/ui/tools';
import { SYMPTOMS, symptomDot } from '../src/ui/symptoms';
import pkg from '../package.json';

const $ = (id: string) => document.getElementById(id)!;
const yen = (x: number) => '¥' + Math.round(x).toLocaleString('ja-JP');
const short = (name: string) => name.replace(/（.*）/, '');
/** 作物の絵と名前 */
const crop = (id: string) => cropIcon(id, 22) + short(CROPS[id].name);
const range = (b: readonly number[], unit = '') => `${b[1].toFixed(1)}〜${b[2].toFixed(1)}${unit}`;
const WD = '月火水木金土日';
const MODE: Record<string, string> = { grow: '栽培', quiz: '症状診断', farm: '経営' };

// 文の中の線画（<i data-ic="名前">）はゲームと同じ物を差し込む
for (const e of document.querySelectorAll<HTMLElement>('[data-ic]')) e.innerHTML = icon(e.dataset.ic as IconName, 20);

$('ver').textContent = `v${pkg.version.replace(/\.0$/, '')}`;

$('crops').innerHTML = '<tr><th>作物</th><th>日数</th><th>収穫する部分</th><th>EC の適正</th><th>pH の適正</th><th>液量の適正</th><th>ひとこと</th></tr>'
  + Object.entries(CROPS).map(([id, c]) => `<tr><td>${crop(id)}</td><td>${c.days}日</td><td>${c.part}</td><td>${range(c.bands.ec)}</td><td>${range(c.bands.ph)}</td><td>${range(c.bands.water, 'L')}</td><td>${c.note}</td></tr>`).join('');

$('tools').innerHTML = '<tr><th>キー</th><th>道具</th><th>効き目</th><th>値段</th></tr>'
  + TOOLS.map(t => {
    const p = t.command.type === 'dose' ? SUPPLIES[t.command.supply].pricePerUnit * t.command.amount : SUPPLIES.solution.pricePerUnit;
    return `<tr><td><kbd>${t.key}</kbd></td><td>${icon(t.icon, 20)}${t.label}</td><td>${t.title}</td><td>${p ? yen(p) : '無料'}</td></tr>`;
  }).join('');

$('symptomTable').innerHTML = '<tr><th>状態</th><th>見た目</th><th>よくある原因</th><th>対処</th></tr>'
  + Object.entries(SYMPTOMS).map(([id, s]) => `<tr><td>${symptomDot(id)}${s.label}<small>${s.name}</small></td><td>${s.look}</td><td>${s.natural}</td><td>${s.fix}</td></tr>`).join('');

$('contracts').innerHTML = '<tr><th>取引先</th><th>作物</th><th>量</th><th>納品日</th></tr>'
  + BUSINESS.contracts.map(c => `<tr><td>${c.name}</td><td>${crop(c.crop)}</td><td>${c.grams}g</td><td>毎週${WD[c.weekday]}（${c.startDay}日目から）</td></tr>`).join('');

$('equipment').innerHTML = '<tr><th>設備</th><th>値段</th><th>効き目</th></tr>'
  + Object.values(BUSINESS.equipment).map(e => `<tr><td>${e.name}</td><td>${yen(e.price)}</td><td>${e.note ?? ''}</td></tr>`).join('');

$('taskList').innerHTML = SCENARIOS.map(s =>
  `<li><b>${s.title}</b><small>${MODE[s.mode]}${s.crop ? `・${crop(s.crop)}` : ''}${s.guide ? '・案内つき' : ''}${s.rules ? '・自動制御' : ''}</small>${s.brief}</li>`).join('');
