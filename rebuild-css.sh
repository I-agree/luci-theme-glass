#!/bin/sh
# Rebuild cascade.css / dark.css from the LESS sources.
#
# cascade.css in this repo is NOT purely compiled output: it is
#   [ official LuCI bootstrap segment ] + [ theme styles ]
# Running `lessc less/cascade.less` alone therefore produces only the second
# half and would break LuCI's layout if copied over the shipped file.
# This script keeps the bootstrap head and splices the freshly compiled theme.
set -e
cd "$(dirname "$0")"

LESSC="${LESSC:-lessc}"
[ -x "$LESSC" ] || LESSC="$(command -v lessc || true)"
[ -n "$LESSC" ] || { echo "lessc not found (npm i -g less)"; exit 1; }

CSS="htdocs/luci-static/glass/css/cascade.css"
TMP=$(mktemp); TMP2=$(mktemp)
trap 'rm -f "$TMP" "$TMP2"' EXIT

echo "==> less/cascade.less"
"$LESSC" less/cascade.less "$TMP"

MARK='luci-theme-glass — Master Stylesheet'
grep -q "$MARK" "$CSS" || { echo "marker not found in $CSS"; exit 1; }
awk -v m="$MARK" 'index($0, m) { exit } { print }' "$CSS" > "$TMP2"

cat "$TMP2" "$TMP" > "$CSS.new"
mv "$CSS.new" "$CSS"

echo "==> less/dark.less"
"$LESSC" less/dark.less "htdocs/luci-static/glass/css/dark.css"

echo "done: $CSS ($(wc -c < "$CSS") bytes)"
