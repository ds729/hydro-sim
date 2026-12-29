// 経営の記録の文（DOM なし）：帳簿の記録・吹き出し・通知で使う。sim はイベントと数値だけを出す

import { BUSINESS, CROPS, contractById, totals, type FarmEvent, type FarmState, type ShortCause } from '../sim';
import { shortName } from './result';
import { icon, type IconName } from './icons';
import { SYMPTOMS, symptomDot } from './symptoms';

const B = BUSINESS;
/** 1日目を月曜とする（契約の曜日 0〜6 ＝ 月〜日） */
export const WD = '月火水木金土日';
export const yen = (x: number) => '¥' + Math.round(x).toLocaleString('ja-JP');
export const signed = (x: number) => (x < 0 ? '−' : '+') + yen(Math.abs(x));
export const cropName = (id: string) => shortName(CROPS[id].name);
const dayOf = (hour: number) => Math.floor(hour / 24) + 1;
export const when = (hour: number) => `${dayOf(hour)}日目 ${hour % 24}時`;

/** 記録の1件：左の印（線画のアイコンか、症状の色の丸）・文・表示のクラス（o＝目立たせる、ng＝悪い）・観察メモ（原因・結果・対処） */
export interface Row { mark: string; text: string; cls?: string; memo?: string }

/** 欠品の原因と対処（観察メモ） */
const SHORT: Record<ShortCause, [string, string]> = {
  notHarvested: ['育ち終えたトレイを収穫していなかった。収穫して在庫にしないと納品できない。', '「収穫できる」になったトレイは早めに収穫する。在庫は日持ちの間なら納品に使える。'],
  died: ['この作物のトレイが枯れた（または育ちすぎて売れなくなった）。', '枯れた原因（この記録に出ている）を直す。納品に要る枚数より1枚多く播いておくと、1枚だめになっても間に合う。'],
  expired: ['収穫が早すぎて、納品日の前に日持ちが切れた。', '納品日の 0〜2日前に育ち終わるよう、播く日をずらす。業務用冷蔵庫があれば日持ちが延びる。'],
  slow: ['間に合う日に播いたが、育ちが遅れた。養液が適正帯から外れていた時間が長い。', 'EC・pH・液量を適正帯に保つ（「測る」で確かめる）。適正帯の違う作物を同じ棚に混ぜない。'],
  sownLate: ['播くのが遅く、納品日までに育ち終わらなかった。', '納品日から「育つ日数＋1〜2日」さかのぼって播く（育つ日数は帳簿の見込み）。'],
  lowYield: ['収穫した量が納品量に足りなかった。', '1トレイの収量は等級と健康で変わる。納品量に対して余裕のある枚数を播く。'],
  soldOff: ['取り置き（納品の2日前から）より前に、在庫を卸に出していた。', '卸に出すのは、次の納品に要る分を残してから。'],
  notSown: ['この作物を播いていなかった。', '「帳簿」の契約で次の納品日を見て、そこから育つ日数をさかのぼって播く。'],
};

/** 原因・結果・対処の行（栽培日誌の観察メモと同じ形） */
const memo = (cause: string, fix: string, result?: string) =>
  `<div class="jw"><i>原因</i>${cause}</div>${result ? `<div class="jw"><i>結果</i>${result}</div>` : ''}<div class="jw"><i>対処</i>${fix}</div>`;

/** 経営の記録の1件（文・表示のクラス・観察メモの原因と対処）。出さない記録（養液の操作・測定）は null */
export function farmRow(f: FarmState, e: FarmEvent): Row | null {
  const spot = (rack: string, slot?: number) => `棚${rack.replace(/\D/g, '')}${slot === undefined ? '' : `-${slot + 1}`}`;
  const shelf = (crop: string) => B.crops[crop].shelfDays * (f.equipment.fridge ? B.fridgeShelfMult : 1);
  {
    let text = '', cls: string | undefined, note: string | undefined, ic: IconName = 'check', dot = '';
    switch (e.kind) {
      case 'command': {
        const c = e.command;
        if (c.type === 'sow') { ic = 'sprout'; text = `${cropName(c.crop)}を播いた`; }
        else if (c.type === 'clear') { ic = 'bin'; text = '枯れたトレイを片付けた'; }
        else if (c.type === 'fixPump') { ic = 'wrench'; text = e.auto ? `${spot(c.target)}：予備ポンプに切り替えた（止まった方を掃除）` : `${spot(c.target)}のポンプを直した`; }
        else if (c.type === 'wholesale') { ic = 'box'; text = `${c.crop ? cropName(c.crop) : '在庫'}を卸に出した`; }
        else if (c.type === 'buy') { ic = 'yen'; text = `${B.equipment[c.item].name}を買った（${yen(B.equipment[c.item].price)}）`; cls = 'o'; }
        else if (c.type === 'accept') { const o = contractById(c.offer); ic = 'mail'; text = `${o.name}と契約した（${f.contracts[o.id].startDay}日目から毎週${WD[o.weekday]}）`; cls = 'o'; }
        else if (c.type === 'decline') { ic = 'mail'; text = `${contractById(c.offer).name}の申し出を断った`; }
        break;
      }
      case 'harvest': ic = 'basket'; text = `${cropName(e.crop)}を収穫（等級 ${e.grade}）`; break;
      case 'delivery': {
        const c = contractById(e.contract);
        if (e.cause) {
          ic = 'warn';
          text = `${c.name}に欠品（${e.grams.toFixed(0)}/${c.grams}g ${cropName(c.crop)}）`;
          cls = 'ng';
          note = memo(...SHORT[e.cause]);
        } else { ic = 'truck'; text = `${c.name}に納品 ${e.grams.toFixed(0)}g ${yen(e.yen)}`; }
        break;
      }
      case 'contractLost': ic = 'stop'; text = `${contractById(e.contract).name}との契約が切れた（評判が下がった）`; cls = 'ng'; break;
      case 'offer': {
        const o = contractById(e.offer);
        ic = 'mail';
        text = `${o.name}から取引の申し出（${cropName(o.crop)} ${o.grams}g・毎週${WD[o.weekday]}）`;
        cls = 'o';
        note = '<div class="jw"><i>なぜ</i>納品を守って評判が上がった。「帳簿」の契約で受けるか断る。</div>';
        break;
      }
      case 'direct': ic = 'yen'; text = `直売 ${e.grams.toFixed(0)}g ${yen(e.yen)}`; break;
      case 'expired':
        ic = 'bin';
        text = `${cropName(e.crop)} ${e.grams.toFixed(0)}g が日持ち切れで廃棄`;
        cls = 'ng';
        note = memo(`売り先がないまま日持ち（${shelf(e.crop).toFixed(0)}日）が過ぎた。直売は1日 ${B.directDemandGPerDay}g しか売れない。`,
          `播く量を売れる量（契約＋直売）に合わせる。余りそうなら早めに卸に出す${f.equipment.fridge ? '' : '。業務用冷蔵庫で日持ちが延びる'}。`);
        break;
      case 'dead': {
        ic = 'warn';
        text = `${spot(e.rack, e.slot)} ${cropName(e.crop)}が${e.reason === 'overgrown' ? '育ちすぎて売れなくなった' : '枯れた'}`;
        cls = 'ng';
        if (e.reason === 'hypoxia') {
          const sy = SYMPTOMS['o2.low'];
          dot = 'o2.low';
          note = memo(`${sy.name}が続いた。${sy.natural}`, `${sy.fix}${f.equipment.sparePump ? '' : '予備ポンプがあれば止まってもすぐ切り替わる。'}`);
        } else if (e.reason === 'overgrown') {
          note = memo(`育ち終えてから収穫しないまま、適期（${B.crops[e.crop].windowDays}日）を ${B.overgrowDiscardDays}日過ぎた。`, '育ち終えたら適期の間に収穫する。収穫しきれないなら播く枚数を減らす。');
        } else if (e.factor) {
          const sy = SYMPTOMS[`${e.factor}.${e.side}`];
          dot = `${e.factor}.${e.side}`;
          note = memo(`${sy.label}（${sy.name}）が続いた。${sy.natural}`, `${sy.fix}棚の養液は8枚で共通なので、同じ棚のほかの苗も弱る。`);
        }
        break;
      }
      case 'advice': {
        const sy = SYMPTOMS[`${e.factor}.${e.side}`];
        dot = `${e.factor}.${e.side}`;
        text = `${spot(e.rack)}：${cropName(e.crop)}に${sy.name}のサイン`;
        cls = 'o';
        note = memo(`${sy.label}（${sy.name}）かもしれない。${sy.natural}`, `「測る」で値を確かめてから、${sy.fix}`, sy.look);
        break;
      }
      case 'outage':
        ic = 'bolt';
        text = `停電（${e.hours}時間ほど）`;
        cls = 'ng';
        note = memo('電力会社の停電。照明とポンプが止まる。', f.equipment.ups ? '非常用電源でポンプは動いている。照明が点く時間帯は育たない。' : '待つしかない。長い停電は根が酸欠になる。非常用電源があればポンプは止まらない。');
        break;
      case 'powerBack': ic = 'bulb'; text = '電気が戻った'; break;
      case 'pumpStop':
        ic = 'stop';
        text = `${spot(e.target)}のポンプが止まった`;
        cls = 'ng';
        note = memo('吸い込み口に根やごみが詰まった。養液が循環せず、酸素が減っていく。', `ポンプを直す（作業 ${B.laborMin.fixPump}分）。1日放っておくと根が酸欠になる。`);
        break;
      case 'hypoxia': {
        const sy = SYMPTOMS['o2.low'];
        dot = 'o2.low';
        text = `${spot(e.target)}：${sy.name}のサイン（溶存酸素 ${Math.round(e.o2 * 100)}%）`;
        cls = 'o';
        note = memo(e.pump ? '止まっていた間に減った酸素がまだ戻っていない。' : sy.natural, e.pump ? '数時間で戻る。' : sy.fix, sy.look);
        break;
      }
      case 'month': ic = 'chart'; text = `${e.ledger.month}か月目を締めた：利益 ${signed(totals(e.ledger).profit)}`; cls = 'o'; break;
    }
    return text ? { mark: dot ? symptomDot(dot) : icon(ic, 18), text, cls, memo: note } : null;
  }
}

/** 記録に出す件数 */
const LOG_SIZE = 40;

/** 経営の記録（日ごとにまとめ、新しい順）。養液の操作と測定は多いので出さない。同じ時刻の同じ記録はまとめる。欠品・廃棄・枯死・症状は原因と対処を付ける */
export function logHtml(f: FarmState): string {
  const rows: (Row & { hour: number; n: number })[] = [];
  for (const e of f.log) {
    const r = farmRow(f, e);
    if (!r) continue;
    const last = rows.at(-1);
    if (last && last.hour === e.hour && last.text === r.text && !r.memo) last.n++;
    else rows.push({ hour: e.hour, n: 1, ...r });
  }
  if (!rows.length) return '<small>空きのトレイを選んで種を播こう。契約の納品日から逆算して播くのがコツ。</small>';
  const days = new Map<number, string[]>();
  for (const r of rows.slice(-LOG_SIZE).reverse()) {
    const d = dayOf(r.hour), list = days.get(d) ?? days.set(d, []).get(d)!;
    list.push(`<div class="jn ${r.cls ?? ''}"><small class="jh">${r.hour % 24}時</small><div><div class="jt">${r.mark}<span>${r.text}${r.n > 1 ? ` ×${r.n}` : ''}</span></div>${r.memo ?? ''}</div></div>`);
  }
  return [...days].map(([d, list]) => `<section class="jd"><h4>${d}日目（${WD[(d - 1) % 7]}）</h4><div class="card">${list.join('')}</div></section>`).join('');
}
