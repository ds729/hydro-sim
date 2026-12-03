#!/bin/sh
# 丸ゴシック（Zen Maru Gothic、SIL OFL 1.1）を使う文字だけの woff2 に切り出し、public/fonts/ に置く
# 使い方：sh tools/font/subset.sh <元の ttf のあるフォルダ> [pyftsubset のパス]
#   元の ttf は https://github.com/google/fonts/tree/main/ofl/zenmarugothic の ZenMaruGothic-Medium.ttf・-Bold.ttf
#   pyftsubset は pip の fonttools と brotli（python3 -m venv で作った環境に入れる）。手順は docs/knowhow.md
set -e
SRC=${1:?元の ttf のあるフォルダ}
PYFT=${2:-pyftsubset}
cd "$(dirname "$0")/../.."
node tools/font/chars.mjs > tools/font/chars.txt
for pair in Medium:500 Bold:700; do
  name=${pair%%:*}; w=${pair##*:}
  "$PYFT" "$SRC/ZenMaruGothic-$name.ttf" --text-file=tools/font/chars.txt --flavor=woff2 \
    --layout-features='kern,palt,vert,vrt2' --no-hinting --desubroutinize \
    --output-file="public/fonts/zen-maru-gothic-$w.woff2"
done
ls -l public/fonts/*.woff2
