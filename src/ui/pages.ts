// 下のタブとページ：タブで 栽培（3D と操作盤）／記録／課題／図鑑／その他 を直に移る。
// ページは画面いっぱいに出し（#pg。タブの上まで）、中身（#pgb の中の .ap を1つだけ）は各画面のモジュールが今までどおり描いて
// showApp(id) を呼ぶ（このモジュールはほかの画面に依存しない）。1つのタブに画面が2つあるときは、上の切り替え（記録）か戻るボタン（その他）で移る

import { icon, type IconName } from './icons';

export type AppId = 'tasks' | 'zukan' | 'journal' | 'trend' | 'rules' | 'farm' | 'pl' | 'est' | 'equip' | 'settings';
export type TabId = 'play' | 'log' | 'tasks' | 'zukan' | 'more';

export interface TabDef { id: TabId; label(): string; icon(): IconName; visible?(): boolean }

export interface App {
  id: AppId;
  tab: TabId;
  /** ページの見出し（切り替えの名前にも使う） */
  label: string;
  /** タブ・切り替えで選んだとき：中身を描いて showApp(id) を呼ぶ */
  open(): void;
  /** 今のモードで出すか */
  visible(): boolean;
  /** タブの中の下の画面（切り替えに並べず、戻るボタンで親に戻る） */
  parent?: AppId;
}

const $ = (id: string) => document.getElementById(id)!;
let tabs: TabDef[] = [];
const apps: App[] = [];
let current: AppId | null = null;
/** 開け閉め・ページの切り替えを知らせる先 */
let listener: () => void = () => {};

export function registerApps(tabList: TabDef[], list: App[], onChange: () => void): void {
  tabs = tabList;
  apps.push(...list);
  listener = onChange;
  $('tabs').addEventListener('click', e => {
    const id = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tab]')?.dataset.tab as TabId | undefined;
    if (id) openTab(id);
  });
  $('pgh').addEventListener('click', e => {
    const id = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-app]')?.dataset.app;
    apps.find(a => a.id === id)?.open();
  });
  addEventListener('keydown', e => { if (e.key === 'Escape') closePage(); });
  drawTabs();
}

const appOf = (id: AppId) => apps.find(a => a.id === id)!;
/** タブの中で切り替えられる画面（今のモードで出すもの） */
const siblings = (tab: TabId) => apps.filter(a => a.tab === tab && !a.parent && a.visible());

/** タブを押した：栽培なら 3D に戻る。ほかはそのタブの最初の画面（前に見ていた画面があればそれ） */
const lastIn = new Map<TabId, AppId>();
export function openTab(id: TabId): void {
  if (id === 'play') { closePage(); return; }
  const list = siblings(id);
  (list.find(a => a.id === lastIn.get(id)) ?? list[0])?.open();
}

/** ページが開いているか */
export function pageOpen(): boolean { return current !== null; }

/** 今出している画面か */
export function appOpen(app: AppId): boolean { return current === app; }

/** ページを出す（中身は呼ぶ側が描いておく）。title は見出し（省くと登録した名前） */
export function showApp(id: AppId, title?: string): void {
  const a = appOf(id), sib = siblings(a.tab), fresh = current !== id;
  current = id;
  if (!a.parent) lastIn.set(a.tab, id);
  marked.delete(id);
  $('app').classList.add('po');
  const many = !a.parent && sib.length > 1;
  $('pgh').innerHTML = (a.parent ? `<button class="bk" data-app="${a.parent}">${icon('back', 22)}${appOf(a.parent).label}</button>` : '')
    + `<h1>${many ? tabs.find(t => t.id === a.tab)!.label() : title ?? a.label}</h1>`
    + (many ? `<div class="seg">${sib.map(x => `<button data-app="${x.id}" class="${x.id === id ? 'on' : ''}">${x.label}</button>`).join('')}</div>` : '');
  for (const el of document.querySelectorAll<HTMLElement>('#pgb>.ap')) el.classList.toggle('on', el.dataset.app === id);
  drawTabs();
  // 開いたときと切り替えたときに上から読めるように（同じ画面を描き直したときは今の位置のまま）
  if (fresh) $('pgb').scrollTo?.(0, 0);
  listener();
}

export function closePage(): void {
  if (current === null) return;
  current = null;
  $('app').classList.remove('po');
  drawTabs();
  listener();
}

/** 新しいことがあった画面（タブに点を付ける。その画面を開いたら消える） */
const marked = new Set<AppId>();
export function markApp(id: AppId): void {
  if (appOpen(id) || marked.has(id)) return;
  marked.add(id);
  drawTabs();
}

/** タブを描く（モードで名前と数が変わる。変わったときだけ書き換える） */
export function drawTabs(): void {
  const on: TabId = current ? appOf(current).tab : 'play', el = $('tabs');
  const html = tabs.filter(t => t.visible?.() !== false).map(t => {
    const nw = apps.some(a => a.tab === t.id && a.visible() && marked.has(a.id));
    return `<button data-tab="${t.id}" class="${t.id === on ? 'on' : ''}${nw ? ' nw' : ''}"${t.id === on ? ' aria-current="page"' : ''}>${icon(t.icon(), 25)}<span>${t.label()}</span></button>`;
  }).join('');
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
}
