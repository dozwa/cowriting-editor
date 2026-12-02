#!/usr/bin/env bash
# Notarises the macOS disk image after the build and staples the ticket to it, on a GitHub runner.
# The bundler notarises the app inside it, not the image: without this Gatekeeper says the image
# is from a developer Apple has not checked ("Unnotarized Developer ID").
#
# Reads the secrets the release uses: APPLE_ID, APPLE_PASSWORD (an app-specific password) and
# APPLE_TEAM_ID. Without them it does nothing: the build is unsigned then anyway.
set -euo pipefail

if [ -z "${APPLE_ID:-}" ] || [ -z "${APPLE_PASSWORD:-}" ] || [ -z "${APPLE_TEAM_ID:-}" ]; then
  echo "No notarisation secrets: the disk image stays as it is."
  exit 0
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
shopt -s nullglob
images=("$ROOT"/target/release/bundle/dmg/*.dmg)
if [ ${#images[@]} -eq 0 ]; then
  echo "::error::no disk image in target/release/bundle/dmg"
  exit 1
fi
for image in "${images[@]}"; do
  xcrun notarytool submit "$image" --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID" --wait --timeout 30m
  xcrun stapler staple "$image"
  spctl -a -vv -t open --context context:primary-signature "$image"
done
