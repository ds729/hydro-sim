// Vite のプラグイン（v1.3 PWA）：ビルドの最後に dist の全ファイルを数え、service worker（tools/pwa/sw.js のひな形）に
// 取っておくファイルの一覧と版（全ファイルの中身のハッシュ）を差し込んで dist/sw.js に書く。
// 依存を増やさないため手で書いた（vite-plugin-pwa は使わない。判断は docs/decisions.md の 2026-12-05）
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** dist の中のファイル（相対パス、/ 区切り、並べ替え済み） */
function walk(dir, root = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = join(dir, d.name);
    return d.isDirectory() ? walk(p, root) : [relative(root, p).split(sep).join('/')];
  }).sort();
}

/** 取っておく一覧と版を作る（index.html はページの URL「./」「guide/」で取っておく） */
export function precache(files, read) {
  const list = files
    .filter(f => f !== 'sw.js' && !f.endsWith('.DS_Store') && !f.endsWith('.map'))
    .map(f => f === 'index.html' ? './' : f.endsWith('/index.html') ? f.slice(0, -'index.html'.length) : f);
  const h = createHash('sha256');
  for (const f of files) if (f !== 'sw.js') h.update(f + '\0').update(read(f));
  return { list, version: h.digest('hex').slice(0, 12) };
}

export function pwa() {
  let outDir = 'dist';
  return {
    name: 'hydro-sim-pwa',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir.startsWith('/') ? c.build.outDir : join(c.root, c.build.outDir); },
    closeBundle() {
      const { list, version } = precache(walk(outDir), f => readFileSync(join(outDir, f)));
      const tpl = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
      writeFileSync(join(outDir, 'sw.js'), tpl.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(list)));
      this.info?.(`sw.js：${list.length} ファイル・版 ${version}`);
    },
  };
}
