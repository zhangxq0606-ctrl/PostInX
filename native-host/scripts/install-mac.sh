#!/usr/bin/env bash
set -euo pipefail

HOST_NAME="com.postinx.host"
EXTENSION_ORIGIN="chrome-extension://icphdjpgoejfabfckjnlcphgopogfpgo/"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_HOST_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

CANDIDATES=(
  "$SCRIPT_DIR/postinx-host"
  "$REPO_HOST_DIR/postinx-host"
  "$REPO_HOST_DIR/target/release/postinx-host"
  "$REPO_HOST_DIR/target/debug/postinx-host"
)

EXE_PATH=""
for c in "${CANDIDATES[@]}"; do
  if [[ -f "$c" ]]; then
    EXE_PATH="$(cd "$(dirname "$c")" && pwd)/$(basename "$c")"
    break
  fi
done

if [[ -z "$EXE_PATH" ]]; then
  echo "Error: postinx-host binary not found. Run 'cargo build --release' in native-host/ first." >&2
  exit 1
fi

chmod +x "$EXE_PATH"
xattr -dr com.apple.quarantine "$EXE_PATH" 2>/dev/null || true

MANIFEST_JSON=$(cat <<EOF
{
  "name": "$HOST_NAME",
  "description": "PostInX local CLI Native Messaging host",
  "path": "$EXE_PATH",
  "type": "stdio",
  "allowed_origins": [
    "$EXTENSION_ORIGIN"
  ]
}
EOF
)

TARGETS=(
  "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
  "$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts"
)

for dir in "${TARGETS[@]}"; do
  mkdir -p "$dir"
  printf '%s\n' "$MANIFEST_JSON" > "$dir/$HOST_NAME.json"
done

echo "PostInX Native Host registered successfully on macOS."
echo "  Exe     : $EXE_PATH"
echo "  Origin  : $EXTENSION_ORIGIN"
for dir in "${TARGETS[@]}"; do
  echo "  Manifest: $dir/$HOST_NAME.json"
done
