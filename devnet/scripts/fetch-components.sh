# Download the devnet components (cardano-node, Yaci Store, Ogmios, Yano) ahead of
# `just test`, outside the devnet's readiness window.
#
# On a fresh machine `yaci-devkit up` downloads them on the first start, and
# its downloader can take far longer than the test allows. This script fetches
# the same release archives with curl (parallel, resumable, retried) and
# unpacks them into DevKit's own layout under ~/.yaci-cli. The versions are
# read from the installed DevKit's download.properties, so they always match
# what `yaci-devkit up` would fetch itself.
#
# Usage: sh scripts/fetch-components.sh [timeout-seconds]   (default 3600)
set -eu

TIMEOUT="${1:-3600}"
case "$TIMEOUT" in '' | *[!0-9]*) echo "The timeout must be a whole number of seconds."; exit 1 ;; esac
YACI="$HOME/.yaci-cli"
ARCHIVES="$YACI/archives"

ready() {
  [ -x "$YACI/cardano-node/bin/cardano-node" ] &&
    [ -x "$YACI/components/store/yaci-store-n2c" ] &&
    [ -x "$YACI/components/store/yaci-store-all" ] &&
    [ -x "$YACI/components/ogmios/bin/ogmios" ] &&
    [ -x "$YACI/components/yano/yano" ]
}

if ready; then
  echo "Devnet components already in place."
  exit 0
fi

for tool in curl unzip tar; do
  command -v "$tool" >/dev/null 2>&1 || { echo "✗ $tool is required."; exit 1; }
done

# The versions the installed DevKit would download.
CLI="$(readlink -f "$(command -v yaci-devkit)")"
PROPS="$(find "$(dirname "$CLI")" -path '*linux-x64/config/download.properties' 2>/dev/null | head -n 1)"
[ -n "$PROPS" ] || { echo "✗ The installed Yaci DevKit has no download.properties."; exit 1; }
prop() { sed -n "s/^$1=//p" "$PROPS" | tr -d '\r' | head -n 1; }
NODE="$(prop node.version)"
OGMIOS="$(prop ogmios.version)"
STORE_TAG="$(prop yaci.store.tag)"
STORE="$(prop yaci.store.version)"
YANO_TAG="$(prop yano.tag)"
YANO="$(prop yano.version)"
for v in NODE OGMIOS STORE_TAG STORE YANO_TAG YANO; do
  eval "[ -n \"\$$v\" ]" || { echo "✗ download.properties has no $v."; exit 1; }
done

GH=https://github.com
NODE_URL="$GH/IntersectMBO/cardano-node/releases/download/$NODE/cardano-node-$NODE-linux-amd64.tar.gz"
OGMIOS_URL="$GH/CardanoSolutions/ogmios/releases/download/v$OGMIOS/ogmios-v$OGMIOS-x86_64-linux.zip"
ALL_URL="$GH/bloxbean/yaci-store/releases/download/$STORE_TAG/yaci-store-$STORE-linux-x64-all.zip"
N2C_URL="$GH/bloxbean/yaci-store/releases/download/$STORE_TAG/yaci-store-$STORE-linux-x64-n2c.zip"
YANO_URL="$GH/bloxbean/yano/releases/download/$YANO_TAG/yano-native-$YANO-linux-x64.zip"

mkdir -p "$ARCHIVES"
echo "Downloading cardano-node $NODE, Ogmios $OGMIOS, Yaci Store $STORE and Yano $YANO (up to ${TIMEOUT}s) ..."
started=$(date +%s)
pids=""
for url in "$NODE_URL" "$OGMIOS_URL" "$ALL_URL" "$N2C_URL" "$YANO_URL"; do
  out="$ARCHIVES/$(basename "$url")"
  if [ -s "$out.done" ]; then continue; fi
  (
    curl -fsSL --retry 8 --retry-all-errors --retry-delay 5 --connect-timeout 30 \
      --max-time "$TIMEOUT" -C - -o "$out" "$url" && echo ok >"$out.done"
  ) &
  pids="$pids $!"
done
failed=0
for p in $pids; do wait "$p" || failed=1; done
if [ "$failed" -ne 0 ]; then
  echo "✗ A devnet component did not download:"
  for url in "$NODE_URL" "$OGMIOS_URL" "$ALL_URL" "$N2C_URL" "$YANO_URL"; do
    [ -s "$ARCHIVES/$(basename "$url").done" ] || echo "  $url"
  done
  exit 1
fi
echo "Downloaded in $(($(date +%s) - started))s; unpacking ..."

# Unpack one archive into a fresh directory, then move it into place.
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
unpack() { # archive dest
  rm -rf "$TMP/x" && mkdir -p "$TMP/x"
  case "$1" in
    *.tar.gz) tar -xzf "$1" -C "$TMP/x" ;;
    *.zip) unzip -q "$1" -d "$TMP/x" ;;
  esac
  src="$TMP/x"
  # Use the single top-level folder of an archive that has one.
  if [ "$(find "$src" -mindepth 1 -maxdepth 1 | wc -l)" -eq 1 ] &&
    [ -d "$(find "$src" -mindepth 1 -maxdepth 1)" ]; then
    src="$(find "$src" -mindepth 1 -maxdepth 1)"
  fi
  mkdir -p "$2"
  cp -a "$src/." "$2/"
}

unpack "$ARCHIVES/$(basename "$NODE_URL")" "$YACI/cardano-node"
cp "$ARCHIVES/$(basename "$NODE_URL")" "$YACI/cardano-node/cardano-node.tar.gz"
unpack "$ARCHIVES/$(basename "$OGMIOS_URL")" "$YACI/components/ogmios"
unpack "$ARCHIVES/$(basename "$YANO_URL")" "$YACI/components/yano"
# Yaci Store ships one binary per flavour; DevKit keeps both side by side.
mkdir -p "$YACI/components/store/config" "$YACI/components/store/plugins/files"
for flavour in all n2c; do
  url="$ALL_URL"
  [ "$flavour" = n2c ] && url="$N2C_URL"
  unpack "$ARCHIVES/$(basename "$url")" "$TMP/store-$flavour"
  install -m 744 "$TMP/store-$flavour/yaci-store" "$YACI/components/store/yaci-store-$flavour"
done
chmod +x "$YACI/cardano-node/bin/"* "$YACI/components/ogmios/bin/ogmios" "$YACI/components/yano/yano"

# The archives are not needed once unpacked.
rm -rf "$ARCHIVES"
ready || { echo "✗ The devnet components are incomplete after unpacking."; exit 1; }
echo "✓ Devnet components in place in $(($(date +%s) - started))s."
