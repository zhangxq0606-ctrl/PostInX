#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT_DIR="$ROOT_DIR/extension"
HOST_DIR="$ROOT_DIR/native-host"
OUT_ROOT="$ROOT_DIR/dist"

ARCH="$(uname -m)"
if [[ "$ARCH" == "arm64" || "$ARCH" == "aarch64" ]]; then
  TAG="macos-arm64"
else
  TAG="macos-$ARCH"
fi

BUNDLE_DIR="$OUT_ROOT/postinx-$TAG"
ZIP_PATH="$OUT_ROOT/postinx-$TAG.zip"

(cd "$EXT_DIR" && npm run typecheck && npm run test && npm run build)
(cd "$HOST_DIR" && cargo test && cargo build --release)

rm -rf "$BUNDLE_DIR" "$ZIP_PATH"
mkdir -p "$BUNDLE_DIR/extension" "$BUNDLE_DIR/native-host"

cp -R "$EXT_DIR/dist/"* "$BUNDLE_DIR/extension/"
cp "$HOST_DIR/target/release/postinx-host" "$BUNDLE_DIR/native-host/postinx-host"
chmod +x "$BUNDLE_DIR/native-host/postinx-host"
cp "$HOST_DIR/scripts/install-mac.sh" "$BUNDLE_DIR/native-host/install-mac.sh"
cp "$HOST_DIR/scripts/uninstall-mac.sh" "$BUNDLE_DIR/native-host/uninstall-mac.sh"
chmod +x "$BUNDLE_DIR/native-host/install-mac.sh" "$BUNDLE_DIR/native-host/uninstall-mac.sh"
cp "$ROOT_DIR/LICENSE" "$BUNDLE_DIR/LICENSE"

(cd "$BUNDLE_DIR" && zip -r -y "$ZIP_PATH" .)
echo "Release bundle ready: $ZIP_PATH"
