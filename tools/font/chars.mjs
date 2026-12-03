// 丸ゴシック（Zen Maru Gothic）を切り出す文字の一覧を作る：node tools/font/chars.mjs > tools/font/chars.txt
// 画面に出る文字は src（テストを除く）と index.html にすべてある。ひらがな・カタカナ・全角の記号・ASCII は全部入れる
// 文字が足りないと src/ui/font.test.ts が落ちる。そのときは tools/font/subset.sh で作り直す
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = ['index.html'];
const walk = d => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|json)$/.test(f) && !f.endsWith('.test.ts')) files.push(p); } };
walk('src');
const set = new Set();
const range = (a, b) => { for (let c = a; c <= b; c++) set.add(c); };
range(0x20, 0x7e);            // ASCII
range(0x3000, 0x303f);        // 全角の句読点・括弧
range(0x3041, 0x309f);        // ひらがな
range(0x30a0, 0x30ff);        // カタカナ
range(0xff01, 0xff5e);        // 全角英数・記号
for (const f of files) for (const ch of readFileSync(f, 'utf8')) {
  const c = ch.codePointAt(0);
  if (c >= 0x20 && c !== 0x7f) set.add(c);
}
process.stdout.write(String.fromCodePoint(...[...set].sort((a, b) => a - b)) + '\n');
