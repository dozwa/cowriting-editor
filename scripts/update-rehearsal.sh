#!/usr/bin/env bash
# A dress rehearsal of an update from inside the app, on this Mac, before a real release.
#
#   scripts/update-rehearsal.sh build     builds two release versions with a throwaway key
#   scripts/update-rehearsal.sh run       serves the newer one and starts the older one
#
# `build` makes a throwaway key pair, builds 0.2.2-rc.1 and 0.2.2-rc.2 as release apps signed with
# it, keeps rc.1 as the installed app and puts rc.2's update archive with its signature and a
# latest.json beside them, as a release would have them. `run` serves that folder on this
# computer and starts rc.1 with QUESKAT_UPDATE_SERVER pointing there and its own settings folder.
# In the app: the notice for rc.2 → "Install and restart" → the progress → the editor starts again
# as rc.2 (Settings → About).
#
# Everything lies in target/rehearsal. The key is thrown away with it; it is never the key of
# real releases. Only these two builds accept an update over http, and only from 127.0.0.1
# (`files_are_ours` with the trial address); the signature is checked as in any release.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
WORK="$ROOT/target/rehearsal"
PORT="${PORT:-8765}"
OLD=0.2.2-rc.1
NEW=0.2.2-rc.2
TAURI="$ROOT/ui/node_modules/.bin/tauri"

build() {
  rm -rf "$WORK"
  mkdir -p "$WORK/server" "$WORK/Applications" "$WORK/settings"
  "$TAURI" signer generate --ci -p rehearsal -w "$WORK/key" >/dev/null
  local pubkey
  pubkey=$(cat "$WORK/key.pub")
  for version in "$OLD" "$NEW"; do
    cat >"$WORK/conf-$version.json" <<EOF
{
  "version": "$version",
  "bundle": { "createUpdaterArtifacts": true },
  "plugins": { "updater": { "pubkey": "$pubkey", "requireSignedVersion": true, "dangerousInsecureTransportProtocol": true } }
}
EOF
    echo "== building $version"
    (cd "$ROOT" && TAURI_SIGNING_PRIVATE_KEY="$(cat "$WORK/key")" TAURI_SIGNING_PRIVATE_KEY_PASSWORD=rehearsal \
      "$TAURI" build --config src-tauri/tauri.release.conf.json --config "$WORK/conf-$version.json" --bundles app)
    local bundle="$ROOT/target/release/bundle/macos"
    if [ "$version" = "$OLD" ]; then
      ditto "$bundle/QuesKat.app" "$WORK/Applications/QuesKat.app"
    else
      cp "$bundle/QuesKat.app.tar.gz" "$bundle/QuesKat.app.tar.gz.sig" "$WORK/server/"
    fi
  done
  printf '### Added\n\n- **The dress rehearsal** of an update from inside the app.\n' >"$WORK/notes.md"
  mkdir -p "$WORK/signatures"
  cp "$WORK/server/QuesKat.app.tar.gz.sig" "$WORK/signatures/"
  python3 "$ROOT/scripts/latest-json.py" write --tag "v$NEW" --signatures "$WORK/signatures" --notes "$WORK/notes.md" --out "$WORK/server/latest.json"
  # the file lies on this computer, not in a release on GitHub
  sed -i '' "s#https://github.com/dozwa/queskat/releases/download/v$NEW/#http://127.0.0.1:$PORT/#" "$WORK/server/latest.json"
  echo "== ready: scripts/update-rehearsal.sh run"
}

run() {
  [ -d "$WORK/Applications/QuesKat.app" ] || { echo "first: scripts/update-rehearsal.sh build" >&2; exit 1; }
  (cd "$WORK/server" && exec python3 -m http.server "$PORT" --bind 127.0.0.1) &
  local server=$!
  trap 'kill $server 2>/dev/null' EXIT
  echo "== serving $WORK/server on port $PORT; starting $OLD"
  QUESKAT_UPDATE_SERVER="http://127.0.0.1:$PORT/latest.json" QUESKAT_SETTINGS="$WORK/settings" \
    "$WORK/Applications/QuesKat.app/Contents/MacOS/QuesKat"
  echo "== the app closed. Installed now: $(defaults read "$WORK/Applications/QuesKat.app/Contents/Info" CFBundleShortVersionString)"
  # the editor started again after the update runs on by itself; stop it in the app, then press Enter
  read -r -p "Press Enter when the restarted editor is closed. " || true
}

case "${1:-}" in
  build) build ;;
  run) run ;;
  *) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
