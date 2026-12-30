#!/bin/sh
# ホーム画面のアイコン（v1.4 で差し替え）を public/icons/icon.svg から PNG に書き出す。
# 512 を headless Chrome で描き、小さいサイズは ImageMagick で縮める（Homebrew の imagemagick）
# 使い方：sh tools/icon/build.sh
set -e
cd "$(dirname "$0")/../.."
DIR=public/icons
TMP=$(mktemp -d)
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
  --default-background-color=00000000 --user-data-dir="$TMP/u" \
  --screenshot="$TMP/512.png" --window-size=512,512 "file://$PWD/$DIR/icon.svg" 2>/dev/null
cp "$TMP/512.png" "$DIR/icon-512.png"
magick "$TMP/512.png" -filter Lanczos -resize 192x192 "$DIR/icon-192.png"
# iOS の「ホーム画面に追加」用（角は OS が丸める）
magick "$TMP/512.png" -filter Lanczos -resize 180x180 "$DIR/apple-touch-icon.png"
rm -rf "$TMP"
ls -l "$DIR"
