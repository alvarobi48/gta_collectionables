#!/bin/bash
# Downloads the map tiles, data, icons and location screenshots of Open GTA 6 Map (CC BY 4.0)
# into public/upstream/.
# Usage: tools/fetch_upstream.sh [git-ref]      (default: main)
# The downloaded files are third-party data: nothing in public/upstream/ is ever executed.
set -euo pipefail

REPO_URL="https://github.com/fbritoferreira/gta6"
REF="${1:-main}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/public/upstream"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

git clone --quiet --depth 1 --filter=blob:none --sparse --branch "$REF" "$REPO_URL" "$TMP/repo"
git -C "$TMP/repo" sparse-checkout set --no-cone \
  /LICENSE /public/data/ /public/tiles/ /public/tiles-low/ /public/icons/ /public/screenshots/
SHA="$(git -C "$TMP/repo" rev-parse HEAD)"
DATE="$(git -C "$TMP/repo" log -1 --format=%cI)"

rm -rf "$DEST"
mkdir -p "$DEST"
for d in data tiles tiles-low icons screenshots; do
  cp -R "$TMP/repo/public/$d" "$DEST/$d"
done
cp "$TMP/repo/LICENSE" "$DEST/LICENSE"
cat > "$DEST/SOURCE.json" <<EOF
{
  "name": "Open GTA 6 Map",
  "repository": "$REPO_URL",
  "license": "CC BY 4.0",
  "commit": "$SHA",
  "commit_date": "$DATE"
}
EOF
echo "Open GTA 6 Map @ $SHA ($DATE) -> $DEST"
du -sh "$DEST"
