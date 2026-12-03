// 作業用タブレット（v1.2 区切り3）：☰ の右パネルと、図鑑・課題・ルール・帳簿の窓を1つの端末にまとめる。
// ホームにアプリのタイルが並び、押すとアプリの画面（#tba の中の .ap を1つだけ出す）。上の帯は ← ホーム・時刻・✕。
// アプリの中身は各画面のモジュールが今までどおり描き、出すときに showApp(id) を呼ぶ（このモジュールはほかの画面に依存しない）

export type AppId = 'tasks' | 'zukan' | 'journal' | 'trend' | 'rules' | 'farm' | 'book' | 'settings';

export interface App {
  id: AppId;
  icon: string;
  label: string;
  /** タイルの色（アイコンの地） */
  color: string;
  /** タイルを押したとき：中身を描いて showApp(id) を呼ぶ */
  open(): void;
  /** 今のモードで出すか */
  visible(): boolean;
}

const $ = (id: string) => document.getElementById(id)!;
const apps: App[] = [];
let current: AppId | null = null;
/** 開け閉め・アプリの切り替えを知らせる先（main.ts が時刻の表示・配置の直しに使う） */
let listener: () => void = () => {};

export function registerApps(list: App[], onChange: () => void): void {
  apps.push(...list);
  listener = onChange;
  $('tbb').onclick = () => (current ? home() : closeTablet());
  $('tbx').onclick = () => closeTablet();
  $('tb').addEventListener('click', e => { if (e.target === $('tb')) closeTablet(); });
  $('tbo').addEventListener('click', e => {
    const id = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-app]')?.dataset.app;
    apps.find(a => a.id === id)?.open();
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && tabletOpen()) closeTablet(); });
}

/** タブレットが開いているか */
export function tabletOpen(): boolean {
  return $('app').classList.contains('to');
}

/** 今出しているアプリ（ホームなら null）。app を渡すと、そのアプリを出しているか */
export function appOpen(app?: AppId): boolean {
  return tabletOpen() && (app ? current === app : current !== null);
}

/** ホーム（アプリのタイル）を出す。タイルは今のモードで出すものだけ */
export function home(): void {
  current = null;
  const o = $('tbo');
  o.innerHTML = apps.filter(a => a.visible()).map(a =>
    `<button data-app="${a.id}" class="tile"><i style="--ic:${a.color}">${a.icon}</i><span>${a.label}</span></button>`).join('');
  show();
}

/** アプリの画面を出す（中身は呼ぶ側が描いておく） */
export function showApp(id: AppId): void {
  current = id;
  show();
}

export function closeTablet(): void {
  if (!tabletOpen()) return;
  $('app').classList.remove('to');
  current = null;
  $('tbm').setAttribute('aria-expanded', 'false');
  listener();
}

/** タブレットの開閉（📱 のボタン）。閉じていたらホームで開く */
export function toggleTablet(): void {
  if (tabletOpen()) closeTablet(); else home();
}

/** 上の帯の時刻など（開いている間に呼ぶ） */
export function setStatus(text: string): void {
  const el = $('tbs');
  if (el.textContent !== text) el.textContent = text;
}

/** 新しいことがあったアプリ（タイルと 📱 に点を付ける。そのアプリを開いたら消える） */
const marked = new Set<AppId>();
export function markApp(id: AppId): void {
  if (appOpen(id)) return;
  marked.add(id);
  dots();
}

function dots() {
  $('tbm').classList.toggle('nw', marked.size > 0);
  for (const b of document.querySelectorAll<HTMLElement>('#tbo [data-app]')) b.classList.toggle('nw', marked.has(b.dataset.app as AppId));
}

function show() {
  $('app').classList.add('to');
  $('tbm').setAttribute('aria-expanded', 'true');
  if (current) marked.delete(current);
  for (const el of document.querySelectorAll<HTMLElement>('#tba>.ap')) el.classList.toggle('on', el.dataset.app === current);
  $('tbo').style.display = current ? 'none' : '';
  $('tbb').textContent = current ? '← ホーム' : '';
  $('tbb').style.visibility = current ? 'visible' : 'hidden';
  dots();
  // 開いたときと切り替えたときに上から読めるように
  ($('tba').querySelector('.ap.on .zl') as HTMLElement | null)?.scrollTo?.(0, 0);
  listener();
}
