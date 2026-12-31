// 経営モードの画面：左上に時計と現金、操作盤に選んだ棚のメーター（計器の読み）と「トレイ｜養液」の切り替え
// （トレイ8枚と選んだトレイの操作か、養液の道具。横向きスマホは両方出す）、帳簿のタブに今月の損益・在庫・契約・記録、
// 帳簿（設備・月次損益・1トレイの見込み）は図鑑と同じ重ねた窓に出す。文言はここで作り、sim はイベントと数値だけを出す

import {
  BUSINESS, CROPS, applyFarmCommand, canBuy, contractById, contractsOf, createSim, farmDay, freshness, isLit, powered, rackValues, resampleSensors, reserved, totals, trayEstimate,
  type Band, type Contract, type EquipmentId, type Factor, type FarmCommand, type FarmState, type Ledger,
  type SimState, type Tray,
} from '../sim';
import { cropIcon } from './cropicons';
import { icon } from './icons';
import { meters, setClock } from './meters';
import { WD, cropName, logHtml, signed, when, yen } from './farmlog';
import { appOpen, closePage, showApp } from './pages';
import { lead, listHtml } from './rows';
import { ZUKAN } from './zukan';

const $ = (id: string) => document.getElementById(id)!;
const B = BUSINESS;
/** 中身が変わったときだけ書き換える（毎回書き換えると、押している最中のボタンが作り直されてクリックが効かない） */
function setHtml(el: HTMLElement, html: string) {
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
}

const EQUIP_ORDER: EquipmentId[] = ['rack', 'autoWater', 'probe', 'autoPh', 'fridge', 'led', 'sparePump', 'ups'];
/** 帳簿の画面：損益・見込み・設備（「今月」は side() が描く） */
type BookTab = 'pl' | 'est' | 'equip';
const BOOK: BookTab[] = ['pl', 'est', 'equip'];

/** 棚に植わっている（枯れていない）作物の適正帯の重なり。重ならなければ緑の幅 0 */
function rackBand(f: FarmState, rack: number, k: Factor): Band | null {
  const specs = f.racks[rack].slots.filter((t): t is Tray => !!t && t.crop.health > 0).map(t => CROPS[t.crop.id].bands[k]);
  if (!specs.length) return null;
  const a = Math.max(...specs.map(b => b[0])), b = Math.max(...specs.map(b => b[1])), c = Math.min(...specs.map(b => b[2])), d = Math.min(...specs.map(b => b[3]));
  return b <= c ? [a, b, c, d] : [a, (b + c) / 2, (b + c) / 2, d];
}

/** トレイの状態 */
type TrayKind = 'empty' | 'grow' | 'ripe' | 'dead';
const kindOf = (t: Tray | null): TrayKind => (!t ? 'empty' : t.crop.health <= 0 ? 'dead' : t.ripeAt !== null ? 'ripe' : 'grow');
/** 見た目で分かる元気さ（健康度そのものは見えないので言葉にする） */
const vigor = (h: number) => (h >= 80 ? '元気' : h >= 50 ? '少し弱っている' : 'かなり弱っている');

export class FarmPanel {
  /** 選んでいる棚（番号）とトレイ */
  rack = 0;
  slot = 0;
  /** 制御盤のランプとモニタに出す見かけの栽培槽（選んだトレイ） */
  private view: SimState | null = null;
  private trayBtns: HTMLButtonElement[] = [];
  /** 操作盤に養液の道具を出しているか（トレイと入れ替え。横向きスマホは両方出ているので見た目は変わらない） */
  private sol = false;
  /** 種を、選んでいる棚の空きトレイ全部に播くか（播いたら戻す） */
  private all = false;
  /** 開いたままにする設備（買ったあとに書き換えても閉じない） */
  private bought: EquipmentId | null = null;
  private seenLog = 0;

  constructor(private f: FarmState, private onMonth: (l: Ledger) => void) {
    $('fms').onclick = () => this.send({ type: 'measure' });
    // 在庫・契約・トレイの操作は書き換わる中身なので、押したボタンは data 属性で見分ける
    for (const id of ['fsr', 'frn', 'fda', 'fst', 'fct', 'bequip']) $(id).addEventListener('click', e => this.onClick(e));
    this.seenLog = f.log.length;
  }

  get state(): FarmState { return this.f; }
  /** 始め直す（確認用の口から） */
  reset(f: FarmState): void {
    this.f = f;
    this.rack = this.slot = 0;
    this.seenLog = f.log.length;
    this.trayBtns = [];
    $('ftr').innerHTML = '';
  }

  send(c: FarmCommand): boolean {
    return applyFarmCommand(this.f, c);
  }

  /** 操作盤をトレイ・養液に切り替える */
  showSolution(on: boolean): void {
    this.sol = on;
    this.all = false;
    $('app').classList.toggle('sol', on);
    this.update();
  }

  /** トレイを選ぶ（操作盤か 3D のトレイを押したとき。棚が変われば棚も） */
  select(rack: number, slot: number): void {
    if (rack !== this.rack) { this.rack = rack; this.trayBtns = []; $('ftr').innerHTML = ''; }
    this.slot = slot;
    this.showSolution(false);
  }

  /** 道具（養液）の操作を選んでいる棚に向ける */
  rackId(): string { return this.f.racks[this.rack].id; }

  private onClick(e: Event) {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    const d = b.dataset, f = this.f, r = f.racks[this.rack];
    if (d.rk) this.select(+d.rk, 0);
    else if (d.sol) this.showSolution(true);
    else if (b.id === 'frn') this.select((this.rack + 1) % f.racks.length, 0);
    else if (d.em) {
      // 空きトレイを全部選ぶ（もう一度押すと1枚に戻す）
      const on = this.sol || !this.all;
      if (r.slots[this.slot]) this.slot = r.slots.findIndex(t => !t);
      this.showSolution(false);
      this.all = on;
    } else if (d.sow) {
      const slots = this.all ? r.slots.map((t, i) => (t ? -1 : i)).filter(i => i >= 0) : [this.slot];
      this.all = false;
      for (const i of slots) this.send({ type: 'sow', rack: r.id, slot: i, crop: d.sow });
    } else if (d.act === 'harvest' || d.act === 'clear') {
      const want: TrayKind = d.act === 'harvest' ? 'ripe' : 'dead';
      const slots = d.all ? r.slots.map((t, i) => (kindOf(t) === want ? i : -1)).filter(i => i >= 0) : [this.slot];
      for (const i of slots) this.send({ type: d.act, rack: r.id, slot: i });
    } else if (d.ws) this.send({ type: 'wholesale', crop: d.ws });
    else if (d.offer) this.send({ type: d.ans === 'accept' ? 'accept' : 'decline', offer: d.offer });
    else if (d.buy) {
      const e = B.equipment[d.buy as EquipmentId];
      if (confirm(`${e.name}を ${yen(e.price)} で買いますか？`) && this.send({ type: 'buy', item: d.buy as EquipmentId })) this.bought = d.buy as EquipmentId;
    }
    this.update();
  }

  /** 画面を今の状態に合わせる（毎フレームではなく、変わったときと 0.1 秒ごと） */
  update(): void {
    const f = this.f;
    if (this.rack >= f.racks.length) this.rack = 0;
    const d = farmDay(f), h = f.hour % 24;
    setClock($('fd'), `${d}日目（${WD[(d - 1) % 7]}）${h}時${icon(!powered(f.facility) ? 'bolt' : isLit(f.hour) ? 'sun' : 'moon', 20)}`);
    $('fmo').textContent = `${f.ledger.month}か月目`;
    $('fcash').textContent = yen(f.cash);
    this.racks();
    this.gauges();
    this.trays();
    this.detail();
    this.side();
    for (const t of BOOK) if (appOpen(t)) this.book(t);
    // 月の締め：時間を止めて損益を見せる
    for (const e of f.log.slice(this.seenLog)) if (e.kind === 'month') { this.onMonth(e.ledger); this.openBook('pl'); }
    this.seenLog = f.log.length;
    this.view = this.traySim();
  }

  /** 描画する栽培槽 */
  get sim(): SimState | null { return this.view; }
  /** 連続測定センサがなければ制御盤のランプとモニタを伏せる */
  get blind(): 'noProbe' | false { return this.f.equipment.probe ? false : 'noProbe'; }

  private racks() {
    const n = this.f.racks.length, empty = this.f.racks[this.rack].slots.filter(t => !t).length;
    const tab = (attr: string, label: string, on: boolean, cur = false) => `<button ${attr} class="${on ? 'on' : cur ? 'cur' : ''}" aria-pressed="${on}">${label}</button>`;
    // 養液を出している間も、どの棚の養液かが分かるように選んでいる棚の字に色を付ける
    setHtml($('frk'), this.f.racks.map((_, i) => tab(`data-rk="${i}"`, n < 2 ? 'トレイ' : `棚${i + 1}`, !this.sol && i === this.rack, n > 1 && i === this.rack)).join('') + tab('data-sol="1"', '養液', this.sol));
    const fem = $('fem') as HTMLButtonElement;
    setHtml(fem, `空き ${empty}枚`);
    fem.disabled = !empty;
    fem.title = '空きトレイを全部選ぶ（まとめて播く）';
    fem.classList.toggle('on', this.all && !this.sol);
    setHtml($('frn'), n < 2 ? '' : `棚${this.rack + 1}`);
  }

  private gauges() {
    const f = this.f, v = f.readings[this.rackId()];
    // 帯は棚に植わっている作物の適正帯の重なり（空の棚は帯なし）
    const bands = { ec: rackBand(f, this.rack, 'ec'), ph: rackBand(f, this.rack, 'ph'), water: rackBand(f, this.rack, 'water') };
    const ago = f.hour - f.readAt;
    // 買ったばかりの棚は、次に測るまで読みがない（sim は 0 のまま）
    const none = !v.ec && !v.ph && !v.water;
    meters().update({ values: v, bands, none, title: `棚${this.rack + 1}の計器の読み（${f.equipment.probe ? '連続測定センサ' : `${when(f.readAt)}に読んだ値`}）` });
    setHtml($('fat'), f.equipment.probe ? '連続測定センサ（毎時）' : none ? '計器：この棚はまだ測っていない' : `計器：${when(f.readAt)}${ago ? `（${ago}時間前）` : ''}`);
    setHtml($('fag'), none ? 'まだ' : ago ? `${ago}時間前` : '今の値');
    // 養液の道具の下：この棚の作物に合う範囲
    const r = (k: Factor, name: string, unit = '') => { const b = bands[k]!; return b[2] - b[1] > 0.005 ? `${name} ${b[1].toFixed(1)}〜${b[2].toFixed(1)}${unit}` : `${name} は重なる範囲なし`; };
    setHtml($('fsn'), `${f.racks.length > 1 ? `棚${this.rack + 1}の` : ''}養液はトレイ8枚で共通。` + (bands.ec ? `植えてある作物に合う範囲は ${r('ec', 'EC')}・${r('ph', 'pH')}・${r('water', '液量', 'L')}` : '植えてある作物はまだない。'));
    ($('fms') as HTMLButtonElement).style.display = f.equipment.probe ? 'none' : '';
  }

  /** トレイ8枚（3D の棚と同じ順：上の段から、左・右）。作物の名前と、育ち具合か状態を書く */
  private trays() {
    const f = this.f, r = f.racks[this.rack], box = $('ftr');
    if (this.trayBtns.length !== r.slots.length) {
      box.innerHTML = '';
      this.trayBtns = r.slots.map((_, i) => {
        const b = document.createElement('button');
        b.onclick = () => this.select(this.rack, i);
        box.appendChild(b);
        return b;
      });
    }
    r.slots.forEach((t, i) => {
      const k = kindOf(t), b = this.trayBtns[i], name = t ? cropName(t.crop.id) : '空き', pc = t ? Math.round(t.crop.growth * 100) : 0;
      const weak = !!t && k === 'grow' && t.crop.health < 50, over = !!t && k === 'ripe' && freshness(t, f.hour) < 1;
      const state = !t ? '播く' : k === 'dead' ? '枯れた' : k === 'ripe' ? (over ? '育ちすぎ' : '収穫どき') : `${pc}%${weak ? ' 弱い' : ''}`;
      setHtml(b, `<b>${name}</b><small>${state}</small>${t ? cropIcon(t.crop.id, 18) : ''}${k === 'grow' ? `<s><i style="width:${pc}%"></i></s>` : ''}`);
      b.title = b.ariaLabel = `トレイ${i + 1}：${name}${t ? `・${k === 'grow' ? '生育 ' : ''}${state}` : ''}`;
      const sel = this.all ? !t : i === this.slot;
      b.className = `ft ${k}${weak ? ' weak' : ''}${sel ? ' sel' : ''}`;
      b.ariaPressed = String(sel);
    });
  }

  /** 選んだトレイの1段：説明と操作（どの状態でも高さは同じ） */
  private detail() {
    const f = this.f, r = f.racks[this.rack], t = r.slots[this.slot], k = kindOf(t);
    const n = (w: TrayKind) => r.slots.filter(x => kindOf(x) === w).length;
    const info = (title: string, sub: string) => `<p><b>トレイ${this.slot + 1} ${title}</b><small>${sub}</small></p>`;
    /** 同じ状態のトレイ全部にする操作（2枚以上あるときだけ） */
    const every = (act: string, c: number) => (c > 1 ? `<button data-act="${act}" data-all="1">${c}枚${c === 2 ? 'とも' : '全部'}</button>` : '');
    let html: string;
    if (!t) {
      // 空き：作物を押すと播く。下の数字は1トレイの見込み利益の最大
      const contracts = contractsOf(f).filter(c => !f.contracts[c.id].lost);
      html = '<div class="fsw">' + Object.keys(B.crops).map(id => {
        const e = trayEstimate(id, B, f.equipment, contracts), best = signed(Math.max(...e.outlets.map(o => o.profit)));
        return `<button data-sow="${id}" title="${cropName(id)}を播く。${CROPS[id].note}。種と培地 ${yen(e.cost.seed + e.cost.medium)}・1トレイの見込み利益の最大 ${best}">${cropIcon(id, 24)}<b>${cropName(id)}</b><small>${best}</small></button>`;
      }).join('') + (n('empty') > 1 ? `<button data-em="1" class="fe2${this.all ? ' on' : ''}">空き ${n('empty')}枚を<wbr>全部</button>` : '') + '</div>';
    } else {
      const name = `${cropIcon(t.crop.id)}${cropName(t.crop.id)}`;
      if (k === 'grow') {
        const eta = farmDay({ ...f, hour: t.sownAt + CROPS[t.crop.id].days * 24 });
        html = info(name, `${vigor(t.crop.health)}・播いて ${((f.hour - t.sownAt) / 24).toFixed(1)}日・順調なら ${eta}日目に若い芽で収穫`);
      } else if (k === 'ripe') {
        const left = t.ripeAt! / 24 + B.crops[t.crop.id].windowDays - f.hour / 24, fr = freshness(t, f.hour);
        html = info(name, fr < 1 ? `価値 −${Math.round((1 - fr) * 100)}%・あと ${(left + B.overgrowDiscardDays).toFixed(1)}日で売れない` : `${vigor(t.crop.health)}・適期はあと ${left.toFixed(1)}日`)
          + `<button data-act="harvest" class="on">収穫</button>${every('harvest', n('ripe'))}`;
      } else html = info(name, '枯れた。片付けると播ける') + `<button data-act="clear" class="on">片付け</button>${every('clear', n('dead'))}`;
    }
    setHtml($('fda'), html);
  }

  private side() {
    const f = this.f, L = totals(f.ledger);
    setHtml($('fsum'), `<table><tr><td>売上</td><td>${yen(L.revenue)}</td></tr><tr><td>費用</td><td>${yen(L.cost)}</td></tr>`
      + `<tr><td><b>利益</b></td><td><b>${signed(L.profit)}</b></td></tr></table><small>減価償却は月末に計上</small>`);
    // 在庫：作物ごとの量・一番早い期限・取り置き
    const keep = reserved(f), by: Record<string, { g: number; exp: number }> = {};
    for (const l of f.stock) {
      const s = (by[l.crop] ??= { g: 0, exp: Infinity });
      s.g += l.grams;
      s.exp = Math.min(s.exp, l.expiresAt);
    }
    const stock = Object.entries(by).map(([id, s]) => {
      const kp = Math.min(s.g, keep[id] ?? 0), free = s.g - kp;
      return `<div class="fs"><b>${cropIcon(id)}${cropName(id)}</b> ${s.g.toFixed(0)}g<small>期限 ${when(s.exp)}${kp ? `・取り置き ${kp.toFixed(0)}g` : ''}</small>`
        + (free > 0.5 ? `<button data-ws="${id}">卸に出す ${free.toFixed(0)}g</button>` : '') + '</div>';
    }).join('');
    setHtml($('fst'), stock || '<div class="fs"><small>なし。収穫すると入る（直売は毎日 古い在庫から売れる）</small></div>');
    // 契約：評判、届いている申し出（受ける・断る）、結んでいる契約の次の納品日・欠品
    const today = farmDay(f), terms = (c: Contract) => `${cropIcon(c.crop, 18)}${cropName(c.crop)} ${c.grams}g・毎週${WD[c.weekday]}`;
    $('frp').textContent = `評判 ${f.reputation}`;
    const offers = B.offers.filter(o => f.offers[o.id] === 'pending').map(o =>
      `<div class="fs fo2"><b>${o.name}</b> ${terms(o)}<em class="zb">申し出</em><small>${o.pricePer100g ? `${yen(o.pricePer100g)}/100g・` : ''}${o.note ?? ''}。受けると ${today + B.offerLeadDays}日目から納品</small>`
      + `<div class="g"><button data-offer="${o.id}" data-ans="accept" class="on">受ける</button><button data-offer="${o.id}" data-ans="decline">断る</button></div></div>`).join('');
    setHtml($('fct'), offers + contractsOf(f).map(c => {
      const st = f.contracts[c.id];
      let next = Math.max(today + 1, c.startDay);
      while ((next - 1) % 7 !== c.weekday) next++;
      const status = st.lost ? '<em class="ng">契約切れ</em>' : `次は ${next}日目（あと${next - today}日）`;
      return `<div class="fs${st.lost ? ' lost' : ''}" title="${c.note ?? ''}"><b>${c.name}</b> ${terms(c)}`
        + `<small>${c.pricePer100g ? `${yen(c.pricePer100g)}/100g・` : ''}${status}・欠品 ${st.misses}/${c.maxMisses}</small></div>`;
    }).join('') + '<small>契約の単価・量は推定（国内の飲食店への聞き取りはまだ）</small>');
    setHtml($('flg'), logHtml(f));
  }

  // ---- 帳簿 ----

  openBook(tab: BookTab): void {
    this.bought = null;
    this.book(tab);
    showApp(tab);
  }

  closeBook(): void {
    if (BOOK.some(t => appOpen(t))) closePage();
  }

  private book(tab: BookTab) {
    const body = tab === 'pl' ? plHtml(this.f) : tab === 'est' ? estHtml(this.f) : equipHtml(this.f, this.bought);
    setHtml($('b' + tab), `<div class="zl">${body}</div><small class="zn">※簡略化したモデルです。販売の単価・需要・契約の量は推定かゲーム都合の値です（図鑑の「資材・費用」の札）。</small>`);
  }

  /** 選んだトレイ（空きなら棚の別のトレイ）を栽培モードの栽培槽の形にする。値は計器の読みではなく実際の値（見た目は本物） */
  private traySim(): SimState | null {
    const f = this.f, r = f.racks[this.rack];
    const t = r.slots[this.slot] ?? r.slots.find(x => x) ?? null;
    const s = createSim({ crop: t?.crop.id ?? 'radish' }), bed = s.compartments[0], v = rackValues(f, r.id);
    bed.water = v.water;
    bed.solutes.salts = v.ec * v.water;
    bed.ph = v.ph;
    if (t) {
      Object.assign(s.crop, { growth: t.crop.growth, health: t.crop.health });
      s.hour = f.hour - t.sownAt;
    } else s.crop.growth = 0;
    resampleSensors(s);
    return s;
  }
}

/** 月次損益（締めた月と今月の途中） */
function plHtml(f: FarmState): string {
  const cols: [string, Ledger][] = [...f.months.slice(-2).map(l => [`${l.month}か月目`, l] as [string, Ledger]), [`${f.ledger.month}か月目（途中）`, f.ledger]];
  const row = (label: string, fn: (l: Ledger) => string, cls = '') => `<tr class="${cls}"><td>${label}</td>${cols.map(([, l]) => `<td>${fn(l)}</td>`).join('')}</tr>`;
  const y = (fn: (l: Ledger) => number) => (l: Ledger) => yen(fn(l));
  const labor = (l: Ledger) => l.laborMin / 60;
  return `<div class="ze"><table class="pl"><tr><th></th>${cols.map(([h]) => `<th>${h}</th>`).join('')}</tr>`
    + row('卸', y(l => l.revenue.wholesale)) + row('飲食店（契約）', y(l => l.revenue.restaurant)) + row('直売', y(l => l.revenue.direct))
    + row('売上 計', y(l => totals(l).revenue), 'sum')
    + row('種', y(l => l.cost.seed)) + row('培地', y(l => l.cost.medium)) + row('養液・調整剤', y(l => l.cost.nutrient)) + row('包装', y(l => l.cost.pack))
    + row('電気代', y(l => l.cost.power)) + row('家賃', y(l => l.cost.rent)) + row('減価償却', y(l => l.cost.depreciation))
    + row('費用 計', y(l => totals(l).cost), 'sum')
    + row('利益', l => signed(totals(l).profit), 'sum big')
    + row('設備の購入（現金）', y(l => l.capex))
    + row('収穫', l => `${(l.harvestG / 1000).toFixed(2)}kg`) + row('販売', l => `${(l.soldG / 1000).toFixed(2)}kg`)
    + row('廃棄', l => `${(l.wasteG / 1000).toFixed(2)}kg`) + row('廃棄の損（卸値）', y(l => l.wasteYen))
    + row('作業時間', l => `${labor(l).toFixed(1)}h`) + row('時給の目安', l => (labor(l) > 0 ? signed(totals(l).profit / labor(l)) : '—'))
    + `</table></div><small>現金 ${yen(f.cash)}（元手 ${yen(B.startCash)}）。設備は買った月に現金が出て、費用は減価償却で月割り。作業時間は損益に入れず、時給の目安＝利益÷作業時間。</small>`;
}

/** 作物ごとの1トレイの損益見込み（1行に最大の利益、押すと販路ごとの内訳） */
function estHtml(f: FarmState): string {
  const contracts = contractsOf(f).filter(c => !f.contracts[c.id].lost);
  return listHtml('est', Object.keys(B.crops).map((id, i) => {
    const e = trayEstimate(id, B, f.equipment, contracts), c = e.cost, best = Math.max(...e.outlets.map(o => o.profit));
    const rows = e.outlets.map(o => {
      const ct = o.contract ? contractById(o.contract) : null;
      const rest = e.yieldG > o.grams ? '＋残りを卸' : '';
      const label = ct ? `${ct.name}（契約 ${o.grams}g${rest}）` : o.kind === 'wholesale' ? '卸（全量）' : `直売（${o.grams.toFixed(0)}g${rest}）`;
      return `<tr><td>${label}</td><td>${yen(o.net)}</td><td class="${o.profit < 0 ? 'ng' : 'ok'}">${signed(o.profit)}</td></tr>`;
    }).join('');
    return {
      lead: `<i class="ld">${cropIcon(id, 26)}</i>`, title: cropName(id), sub: `${e.days}日・${e.yieldG}g`, mark: `<span class="${best < 0 ? 'ng' : ''}">最大 ${signed(best)}</span>`, open: i === 0,
      body: `<small>費用 ${yen(c.total)}（種 ${yen(c.seed)}・培地 ${yen(c.medium)}・電気代 ${yen(c.power)}）</small>`
        + `<table class="es"><tr><th>販路</th><th>手取り</th><th>利益</th></tr>${rows}</table>`,
    };
  })) + `<small class="zn">どれもマイクログリーン（若い芽で収穫する野菜）。等級 A・健康に育った1トレイの見込み。手取り＝売上−包装費。直売は1日 ${B.directDemandGPerDay}g しか売れないので、日持ちの間に売れる分（ほかの在庫と取り合う）。家賃・養液・作業時間は含まない。電気代は棚1台の分をトレイ8枚で割った日割り。</small>`;
}

/** 設備（1行に値段か導入済み、押すと効果と「買う」）。open は開いておく設備 */
function equipHtml(f: FarmState, open: EquipmentId | null): string {
  return `<h3>現金 ${yen(f.cash)}</h3>` + listHtml('equip', EQUIP_ORDER.map(k => {
    const e = B.equipment[k], have = f.equipment[k], done = have >= (k === 'rack' ? B.maxRacks - 1 : 1);
    return {
      lead: lead(ZUKAN.equipmentBusiness[k].icon), title: e.name, sub: `${yen(e.price)}${k === 'rack' ? `・棚 ${f.racks.length}/${B.maxRacks}台` : ''}`,
      mark: done ? '導入済み' : '', open: k === open,
      body: `<p>${e.note}</p><small>減価償却 ${e.lifeMonths}か月（月 ${yen(e.price / e.lifeMonths)}）</small>`
        + (done ? '' : `<button data-buy="${k}" class="wd${canBuy(f, k) ? ' on' : ''}" ${canBuy(f, k) ? '' : 'disabled'}>${f.cash < e.price ? 'お金が足りない' : `買う ${yen(e.price)}`}</button>`),
    };
  }));
}
