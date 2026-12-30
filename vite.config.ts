import { defineConfig } from 'vitest/config';
import { pwa } from './tools/pwa/plugin.mjs';

export default defineConfig({
  // GitHub Pages（https://ds729.github.io/hydro-sim/）に合わせる。開発サーバーも同じパスで動かし、パスの問題を早く見つける
  base: '/hydro-sim/',
  server: { host: '127.0.0.1', port: 8123, strictPort: true },
  preview: { host: '127.0.0.1', port: 8123, strictPort: true },
  // three.js 本体だけで約 560KB あるため、警告の閾値を上げる（初回読み込みの目安は roadmap Phase 2 の 3MB）
  // ページ：ゲーム（index.html）、遊び方と概要（guide/index.html → /hydro-sim/guide/）、プライバシーポリシー、サポート
  build: { chunkSizeWarningLimit: 1000, rollupOptions: { input: { main: 'index.html', guide: 'guide/index.html', privacy: 'guide/privacy.html', support: 'guide/support.html' } } },
  // ホーム画面に追加して遊べるように（v1.3）：ビルドの最後に dist/sw.js（service worker）を書く
  plugins: [pwa()],
  test: { include: ['src/**/*.test.ts', 'tools/**/*.test.ts'], environment: 'node' },
});
