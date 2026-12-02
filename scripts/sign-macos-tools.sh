#!/usr/bin/env bash
# Signs pandoc and Typst (src-tauri/tools) with the Developer ID before the app is built, on a
# GitHub runner: Apple notarises the app only if every program inside it is signed, with the
# hardened runtime and a timestamp, and the bundler signs only the app's own program.
#
# Reads the secrets the release uses: APPLE_CERTIFICATE (the .p12, base64), its password and
# APPLE_SIGNING_IDENTITY. Without them it does nothing: the build is then unsigned anyway. The
# certificate goes into a keychain of its own, which is deleted again before the bundler makes
# its own, so that the identity is never found twice.
set -euo pipefail

if [ -z "${APPLE_CERTIFICATE:-}" ] || [ -z "${APPLE_SIGNING_IDENTITY:-}" ]; then
  echo "No Developer ID: pandoc and Typst stay as they are."
  exit 0
fi

TOOLS="$(cd "$(dirname "$0")/.." && pwd)/src-tauri/tools"
TEMP="${RUNNER_TEMP:-$(mktemp -d)}"
KEYCHAIN="$TEMP/tools.keychain-db"
PASSWORD="$(openssl rand -hex 16)"
LISTED=$(security list-keychains -d user | tr -d '"')

cleanup() {
  # shellcheck disable=SC2086
  security list-keychains -d user -s $LISTED
  security delete-keychain "$KEYCHAIN" 2>/dev/null || true
  rm -f "$TEMP/developer-id.p12"
}
trap cleanup EXIT

echo "$APPLE_CERTIFICATE" | base64 --decode >"$TEMP/developer-id.p12"
security create-keychain -p "$PASSWORD" "$KEYCHAIN"
security set-keychain-settings -lut 3600 "$KEYCHAIN"
security unlock-keychain -p "$PASSWORD" "$KEYCHAIN"
security import "$TEMP/developer-id.p12" -k "$KEYCHAIN" -P "${APPLE_CERTIFICATE_PASSWORD:-}" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$PASSWORD" "$KEYCHAIN" >/dev/null
# shellcheck disable=SC2086
security list-keychains -d user -s "$KEYCHAIN" $LISTED

for tool in pandoc typst; do
  codesign --force --options runtime --timestamp --keychain "$KEYCHAIN" --sign "$APPLE_SIGNING_IDENTITY" "$TOOLS/$tool"
  codesign --verify --strict "$TOOLS/$tool"
  echo "signed: $tool"
done
