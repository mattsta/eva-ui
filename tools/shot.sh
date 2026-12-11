#!/bin/sh
# Render a page in headless Chrome: screenshot, final DOM and console output.
#   tools/shot.sh <url> <out-prefix> [width] [height] [virtual-time-ms]
# Writes <out-prefix>.png, <out-prefix>.html (DOM after scripts ran) and
# <out-prefix>.log (console messages and page errors). Safe to run in parallel.
# Notes: Chrome runs with the GPU disabled, so WebGPU is unavailable, and CSS
# animations barely advance under the virtual time budget; capture animated
# components in a frozen state.
set -eu
URL=$1; OUT=$2; W=${3:-1280}; H=${4:-900}; T=${5:-4000}
CHROME=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
PROFILE=$(mktemp -d)
trap 'rm -rf "$PROFILE"' EXIT
COMMON="--headless=new --disable-gpu --hide-scrollbars --no-first-run --user-data-dir=$PROFILE --window-size=$W,$H --virtual-time-budget=$T"
# a stalled render is killed after $LIMIT seconds rather than blocking the script
LIMIT=${SHOT_TIMEOUT:-60}
run() {
  "$CHROME" "$@" &
  pid=$!
  ( sleep "$LIMIT"; kill "$pid" 2>/dev/null ) >/dev/null 2>&1 &
  guard=$!
  wait "$pid" 2>/dev/null || true
  { kill "$guard" && wait "$guard"; } 2>/dev/null || true
}
run $COMMON --screenshot="$OUT.png" "$URL" >/dev/null 2>&1
run $COMMON --enable-logging=stderr --v=0 --dump-dom "$URL" >"$OUT.html" 2>"$OUT.raw.log"
grep -E 'CONSOLE|Uncaught|ERROR:.*(js|module)' "$OUT.raw.log" >"$OUT.log" || true
rm -f "$OUT.raw.log"
echo "png: $OUT.png  dom: $OUT.html  console lines: $(wc -l <"$OUT.log" | tr -d ' ')"
