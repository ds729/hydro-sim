import { describe, expect, it } from 'vitest';

// 丸ゴシックは使う文字だけに切り出している（public/fonts/、一覧は tools/font/chars.txt）。
// 画面に出る文字を足したのに切り出し直していないと、その文字だけ別の書体になる
const chars = Object.values(import.meta.glob('/tools/font/chars.txt', { query: '?raw', import: 'default', eager: true }))[0] as string;
const sources = {
  ...import.meta.glob(['/src/**/*.ts', '!/src/**/*.test.ts', '/src/**/*.json'], { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob('/index.html', { query: '?raw', import: 'default', eager: true }),
} as Record<string, string>;

describe('書体の切り出し', () => {
  it('画面に出る文字がすべて切り出しに入っている（足りなければ sh tools/font/subset.sh）', () => {
    const have = new Set(chars);
    const missing = new Map<string, string>();
    for (const [file, text] of Object.entries(sources)) {
      for (const ch of text) {
        const c = ch.codePointAt(0)!;
        if (c < 0x20 || c === 0x7f || have.has(ch)) continue;
        if (!missing.has(ch)) missing.set(ch, file);
      }
    }
    expect([...missing].map(([ch, f]) => `${ch}（${f}）`)).toEqual([]);
    expect(Object.keys(sources).length).toBeGreaterThan(20);
  });
});
