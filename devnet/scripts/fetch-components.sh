# Download the devnet components (cardano-node, Yaci Store, Ogmios, Yano) ahead of
# `just test`, outside the devnet's readiness window.
#
# On a fresh machine `yaci-devkit up` downloads them on the first start, and
# the release hosts can serve them far slower than the 150 seconds the test
# allows. `yaci-devkit download` fetches them into DevKit's own layout, but the
# CLI keeps running after the download finishes, so this script waits for
# every component to be in place and then stops it.
#
# Usage: sh scripts/fetch-components.sh [timeout-seconds]   (default 3600)
set -eu

TIMEOUT="${1:-3600}"
case "$TIMEOUT" in '' | *[!0-9]*) echo "The timeout must be a whole number of seconds."; exit 1 ;; esac
YACI="$HOME/.yaci-cli"
LOG="$(mktemp)"

ready() {
  [ -x "$YACI/cardano-node/bin/cardano-node" ] &&
    [ -x "$YACI/components/store/yaci-store-n2c" ] &&
    [ -x "$YACI/components/store/yaci-store-all" ] &&
    [ -x "$YACI/components/ogmios/bin/ogmios" ] &&
    [ -x "$YACI/components/yano/yano" ] &&
    [ -z "$(find "$YACI/components" -name '*.zip' 2>/dev/null)" ]
}

if ready; then
  echo "Devnet components already in place."
  exit 0
fi

echo "Downloading the devnet components (up to ${TIMEOUT}s) ..."
# The CLI writes logs/ and a history file into its working directory.
WORK="$(mktemp -d)"
(cd "$WORK" && exec yaci-devkit download -c node yaci-store ogmios yano) >"$LOG" 2>&1 &
pid=$!
# Stop the wrapper and the CLI it left running, and wait until the CLI has
# released its admin port, so the devnet test can start right after.
stop() {
  kill "$pid" 2>/dev/null || true
  pkill -u "$(id -u)" -x yaci-cli 2>/dev/null || true
  n=0
  while pgrep -u "$(id -u)" -x yaci-cli >/dev/null 2>&1 && [ "$n" -lt 30 ]; do
    sleep 1
    n=$((n + 1))
  done
  pkill -KILL -u "$(id -u)" -x yaci-cli 2>/dev/null || true
  rm -f "$YACI/yaci-cli.pid"
  rm -rf "$WORK"
}
trap stop EXIT

waited=0
while ! ready; do
  if [ "$waited" -ge "$TIMEOUT" ]; then
    echo "✗ The devnet components did not finish downloading in ${TIMEOUT}s."
    grep -E 'Download|already exists|rror' "$LOG" | tail -n 20 || true
    exit 1
  fi
  if [ $((waited % 60)) -eq 0 ]; then
    grep -oE 'Downloading [a-z-]+: [0-9]+%[^)]*\)' "$LOG" | tail -n 1 || true
  fi
  sleep 5
  waited=$((waited + 5))
done
# Let the last extraction settle before the CLI is stopped.
sleep 5
echo "✓ Devnet components downloaded in ${waited}s."
