// service worker（v1.3：ホーム画面に追加したあと、2回目からはオフラインでも遊べるように）
// これはひな形。ビルドのときに tools/pwa/plugin.mjs が版（全ファイルの中身のハッシュ）と取っておくファイルの一覧を差し込み、dist/sw.js に書き出す
// - 入れたとき：ビルドした全ファイル（ゲーム・遊び方のページ・.glb・アイコン、約 1.8MB）を取っておく
// - ページ（index.html）：つながれば新しい版を取りに行き（4 秒で諦める）、つながらなければ取っておいた版
// - そのほか（ハッシュ付きの JS・CSS、.glb など）：取っておいた物を先に使う。ないときだけ取りに行って足す
// - 新しい版が来たら、古い版の取り置きを消す（次に開いたときから新しい版）
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = 'hydro-sim-' + VERSION;
const PAGE_TIMEOUT = 4000;
// 取り置きの照合で Vary を見ない：サーバーが Vary: Origin を返すと、取り置いたとき（Origin なし）と crossorigin 付きの JS・CSS・書体の要求（Origin あり）が
// 別物とされ、オフラインで本体が読めない。中身は要求のヘッダで変わらない静的なファイルだけなので、URL が同じなら同じ物
const MATCH = { ignoreVary: true };

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // HTTP のキャッシュ（Pages は 10 分）を通さずに取る（古い版が混ざらないように）
    await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('hydro-sim-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  e.respondWith(req.mode === 'navigate' ? page(req, url) : asset(req));
});

/** ページ：新しい版を先に。つながらない・遅いときは、同じページの取っておいた版（guide/privacy.html などはその名前、index.html は「./」「guide/」で取ってある） */
async function page(req, url) {
  const key = url.origin + url.pathname.replace(/index\.html$/, '');
  try {
    const res = await Promise.race([fetch(req), new Promise((_, ng) => setTimeout(() => ng(new Error('timeout')), PAGE_TIMEOUT))]);
    if (res.ok && url.search === '') (await caches.open(CACHE)).put(key, res.clone());
    return res;
  } catch {
    // 一覧にない URL（末尾の / がないなど）は、遊び方のページかゲームを出す
    const near = new URL(url.pathname.includes('/guide') ? 'guide/' : './', self.registration.scope).href;
    return (await caches.match(key, MATCH)) ?? (await caches.match(near, MATCH)) ?? Response.error();
  }
}

/** そのほか：取っておいた物を先に */
async function asset(req) {
  const hit = await caches.match(req, MATCH);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') (await caches.open(CACHE)).put(req, res.clone());
  return res;
}
