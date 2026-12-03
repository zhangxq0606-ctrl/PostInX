#!/usr/bin/env bash
set -euo pipefail

HOST_NAME="com.postinx.host"
TARGETS=(
  "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts/$HOST_NAME.json"
  "$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts/$HOST_NAME.json"
)

for path in "${TARGETS[@]}"; do
  if [[ -f "$path" ]]; then
    rm -f "$path"
    echo "Removed: $path"
  fi
done

echo "PostInX Native Host unregistered on macOS."
