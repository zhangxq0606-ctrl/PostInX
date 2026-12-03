#!/usr/bin/env bash
set -euo pipefail

VERSION="${SAYONX_VERSION:-v0.2.0}"
REPO="zhangxq0606-ctrl/SayOnX"
ASSET="sayonx-macos-arm64.zip"
INSTALL_DIR="${SAYONX_INSTALL_DIR:-$HOME/.sayonx}"

for cmd in curl unzip; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' is required to install SayOnX." >&2
    exit 1
  fi
done

if [[ "$(uname -s)" == "Darwin" && "$(uname -m)" != "arm64" ]]; then
  echo "Notice: native CLI binary is built for Apple Silicon (arm64); on $(uname -m) Mac you can still use extension API Key mode or build native-host locally." >&2
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

ZIP_PATH="$TMP_DIR/$ASSET"
if [[ -n "${SAYONX_INSTALL_ZIP:-}" && -f "$SAYONX_INSTALL_ZIP" ]]; then
  cp "$SAYONX_INSTALL_ZIP" "$ZIP_PATH"
else
  URLS=(
    "https://sayonx.captainxq.me/dl/${VERSION}/${ASSET}"
    "https://ghfast.top/https://github.com/${REPO}/releases/download/${VERSION}/${ASSET}"
    "https://github.com/${REPO}/releases/download/${VERSION}/${ASSET}"
  )
  DOWNLOADED=0
  for url in "${URLS[@]}"; do
    echo "Downloading SayOnX ${VERSION} from ${url} ..."
    if curl -fsSL --connect-timeout 15 --max-time 180 "$url" -o "$ZIP_PATH" && unzip -tqq "$ZIP_PATH" >/dev/null 2>&1; then
      DOWNLOADED=1
      break
    fi
    rm -f "$ZIP_PATH"
  done
  if [[ "$DOWNLOADED" -ne 1 ]]; then
    echo "Error: failed to download ${ASSET} (${VERSION}) from all mirrors." >&2
    exit 1
  fi
fi

STAGE_DIR="$TMP_DIR/stage"
mkdir -p "$STAGE_DIR"
unzip -oq "$ZIP_PATH" -d "$STAGE_DIR"

if [[ ! -f "$STAGE_DIR/extension/manifest.json" || ! -f "$STAGE_DIR/native-host/install-mac.sh" ]]; then
  echo "Error: downloaded archive layout is incomplete." >&2
  exit 1
fi

IS_UPGRADE=0
if [[ -d "$INSTALL_DIR/extension" ]]; then
  IS_UPGRADE=1
fi

mkdir -p "$INSTALL_DIR"
rm -rf "$INSTALL_DIR/extension" "$INSTALL_DIR/native-host"
cp -R "$STAGE_DIR/extension" "$INSTALL_DIR/extension"
cp -R "$STAGE_DIR/native-host" "$INSTALL_DIR/native-host"
if [[ -f "$STAGE_DIR/LICENSE" ]]; then
  cp "$STAGE_DIR/LICENSE" "$INSTALL_DIR/LICENSE"
fi

xattr -cr "$INSTALL_DIR" 2>/dev/null || true
bash "$INSTALL_DIR/native-host/install-mac.sh"

echo ""
echo "SayOnX ${VERSION} ready at: $INSTALL_DIR"

if [[ "${SAYONX_SKIP_GUI:-0}" != "1" ]]; then
  if command -v pbcopy >/dev/null 2>&1; then
    printf '%s' 'chrome://extensions' | pbcopy || true
  fi
  if [[ "$IS_UPGRADE" -eq 0 ]] && command -v open >/dev/null 2>&1; then
    open -R "$INSTALL_DIR/extension" >/dev/null 2>&1 || true
  fi
fi

if [[ "$IS_UPGRADE" -eq 1 ]]; then
  echo "Updated in place. Open chrome://extensions (already copied) and click reload (↻) on SayOnX."
else
  echo "Next (first time only):"
  echo "  1. Paste chrome://extensions in Chrome/Edge (already copied to clipboard) and enable Developer mode."
  echo "  2. Drag the highlighted 'extension' folder from Finder into the extensions page."
fi
