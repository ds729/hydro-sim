# 水耕栽培シミュレータ

ブラウザで動く学習用の水耕栽培シミュレーションゲームです。養液の EC・pH・液量の管理と、症状と原因の関係を遊びながら学びます（簡略化したモデルです。数値の確かさはゲーム内の図鑑の札で示しています）。

- 遊ぶ：https://ds729.github.io/hydro-sim/
- 遊び方と概要：https://ds729.github.io/hydro-sim/guide/
- スマホでは「ホーム画面に追加」すると、オフラインでも遊べます

main への push で GitHub Actions が自動で公開します。

## 動かし方

```
npm install
npm run dev
```

http://127.0.0.1:8123/hydro-sim/ を開きます。

- `npm test`：テスト（Vitest）
- `npm run build`：型検査とビルド（`dist/`）
