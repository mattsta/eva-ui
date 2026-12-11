#!/bin/sh
# Render every demo page in one theme, six at a time.
#   tools/shot-all.sh <out-dir> [theme] [base-url]
# Prints the pages whose console log is not empty.
set -eu
OUT=$1; THEME=${2:-original}; BASE=${3:-http://127.0.0.1:4173}
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$OUT"
ls "$HERE/../demo" | grep '\.html$' | grep -v '^index' | sed 's/\.html$//' |
  xargs -P 6 -I{} sh -c '"$0/shot.sh" "$2/demo/{}.html?theme=$3" "$1/{}-$3" 1280 900 3000 >/dev/null' "$HERE" "$OUT" "$BASE" "$THEME"
for f in "$OUT"/*-"$THEME".log; do
  [ -s "$f" ] && { echo "== $(basename "$f")"; cat "$f"; }
done
echo "done: $(ls "$OUT"/*-"$THEME".png | wc -l | tr -d ' ') pages, theme $THEME"
