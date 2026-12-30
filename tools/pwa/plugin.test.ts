// service worker の取っておく一覧と版（v1.3）
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { precache } from './plugin.mjs';

const files = ['assets/main-abc.js', 'guide/index.html', 'index.html', 'models/room_props.glb', 'sw.js'];

describe('precache', () => {
  it('ページは URL で取り、sw.js 自身は入れない', () => {
    const { list } = precache(files, f => f);
    expect(list).toEqual(['assets/main-abc.js', 'guide/', './', 'models/room_props.glb']);
  });
  it('中身が変われば版が変わり、同じなら同じ', () => {
    const a = precache(files, f => f).version;
    expect(precache(files, f => f).version).toBe(a);
    expect(precache(files, f => (f === 'models/room_props.glb' ? 'new' : f)).version).not.toBe(a);
    // sw.js の中身は版に入れない（版を差し込むと中身が変わるため）
    expect(precache(files, f => (f === 'sw.js' ? 'x' : f)).version).toBe(a);
  });
  it('ひな形に差し込むと JS として読める', () => {
    const tpl = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
    expect(tpl).toContain('__VERSION__');
    expect(tpl).toContain('__FILES__');
    const src = tpl.replace('__VERSION__', 'v').replace('__FILES__', JSON.stringify(['./']));
    expect(() => new Function(src)).not.toThrow();
  });
  it('オフラインで、Vary: Origin が付いた取り置きも使う（crossorigin 付きの JS・書体）', async () => {
    const tpl = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
    const on: Record<string, (e: unknown) => void> = {};
    const scope = 'https://example.test/hydro-sim/';
    const self = { addEventListener: (k: string, f: (e: unknown) => void) => { on[k] = f; }, registration: { scope } };
    // 取り置きは Origin なしで入れた物。ignoreVary がなければ、Origin 付きの要求とは一致しない
    const caches = { match: async (_: unknown, o?: { ignoreVary?: boolean }) => (o?.ignoreVary ? 'hit' : undefined) };
    const fetch = async () => { throw new Error('offline'); };
    new Function('self', 'caches', 'fetch', 'location', tpl.replace('__FILES__', '[]'))(self, caches, fetch, { origin: 'https://example.test' });
    for (const [url, mode] of [['assets/main.js', 'cors'], ['', 'navigate'], ['guide/', 'navigate']]) {
      let res: Promise<unknown> | undefined;
      on.fetch({ request: { method: 'GET', url: scope + url, mode }, respondWith: (p: Promise<unknown>) => { res = p; } });
      expect(await res).toBe('hit');
    }
  });
  it('ページごとに取り置く（ポリシーを開いても、遊び方とゲームの取り置きが置き換わらない）', async () => {
    const tpl = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
    const on: Record<string, (e: unknown) => void> = {};
    const scope = 'https://example.test/hydro-sim/';
    const self = { addEventListener: (k: string, f: (e: unknown) => void) => { on[k] = f; }, registration: { scope } };
    const kept = new Map(['', 'guide/', 'guide/privacy.html'].map(p => [scope + p, 'old ' + p]));
    const caches = { match: async (k: string) => kept.get(k), open: async () => ({ put: (k: string, r: { body: string }) => { kept.set(k, r.body); } }) };
    let online = true;
    const fetch = async (r: { url: string }) => { if (!online) throw new Error('offline'); const body = 'new ' + r.url.slice(scope.length); return { ok: true, body, clone: () => ({ body }) }; };
    new Function('self', 'caches', 'fetch', 'location', tpl.replace('__FILES__', '[]'))(self, caches, fetch, { origin: 'https://example.test' });
    const open = async (p: string) => {
      let res: Promise<unknown> | undefined;
      on.fetch({ request: { method: 'GET', url: scope + p, mode: 'navigate' }, respondWith: (r: Promise<unknown>) => { res = r; } });
      return res;
    };
    await open('guide/privacy.html');
    await open('guide/index.html');
    online = false;
    expect(await open('guide/privacy.html')).toBe('new guide/privacy.html');
    expect(await open('guide/')).toBe('new guide/index.html');
    expect(await open('')).toBe('old ');
    // 一覧にない URL は、遊び方かゲーム
    expect(await open('guide')).toBe('new guide/index.html');
    expect(await open('nai')).toBe('old ');
  });
});
