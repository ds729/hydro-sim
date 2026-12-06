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
});
