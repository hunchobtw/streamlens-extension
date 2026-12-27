#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="$ROOT_DIR/dist"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

cd "$ROOT_DIR"

echo "1/4 Generating icons..."
python3 scripts/generate-icons.py

echo "2/4 Running unit tests..."
node --test test/*.test.mjs

mkdir -p "$DIST_DIR"
rm -f "$DIST_DIR/streamlens-chrome-edge.zip" "$DIST_DIR/streamlens-firefox.zip"

COMMON_FILES=(
  "background.js"
  "popup.html"
  "popup.css"
  "popup.js"
  "LICENSE"
  "icons"
  "src"
)

# --- Build Chrome / Edge MV3 bundle (service_worker, no Firefox gecko key warning) ---
echo "3/4 Packaging Chrome & Edge MV3 archive..."
CHROME_STAGE="$TMP_DIR/chrome-edge"
mkdir -p "$CHROME_STAGE"
for f in "${COMMON_FILES[@]}"; do
  cp -R "$ROOT_DIR/$f" "$CHROME_STAGE/"
done

node -e '
const fs = require("fs");
const m = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
delete m.browser_specific_settings;
fs.writeFileSync(process.argv[1], JSON.stringify(m, null, 2) + "\n");
' "$CHROME_STAGE/manifest.json"

(cd "$CHROME_STAGE" && zip -qr "$DIST_DIR/streamlens-chrome-edge.zip" . -x '*.DS_Store' '*__MACOSX*')

# --- Build Firefox AMO MV3 bundle (gecko ID + background.scripts + data_collection_permissions) ---
echo "4/4 Packaging Firefox AMO MV3 archive..."
FIREFOX_STAGE="$TMP_DIR/firefox"
mkdir -p "$FIREFOX_STAGE"
for f in "${COMMON_FILES[@]}"; do
  cp -R "$ROOT_DIR/$f" "$FIREFOX_STAGE/"
done

node -e '
const fs = require("fs");
const m = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
m.background = { scripts: ["background.js"], type: "module" };
m.browser_specific_settings = {
  gecko: {
    id: "streamlens@nativetv.app",
    strict_min_version: "121.0",
    data_collection_permissions: {
      required: ["none"]
    }
  }
};
fs.writeFileSync(process.argv[1], JSON.stringify(m, null, 2) + "\n");
' "$FIREFOX_STAGE/manifest.json"

(cd "$FIREFOX_STAGE" && zip -qr "$DIST_DIR/streamlens-firefox.zip" . -x '*.DS_Store' '*__MACOSX*')

echo "Verifying archive integrity..."
unzip -tq "$DIST_DIR/streamlens-chrome-edge.zip"
unzip -tq "$DIST_DIR/streamlens-firefox.zip"

ls -lh "$DIST_DIR/streamlens-chrome-edge.zip" "$DIST_DIR/streamlens-firefox.zip"
echo "Done! Both archives built and verified."
