#!/bin/bash
# Downloads the Agave (Solana) CLI binaries into ~/.cache/recurla/agave — used by
# local-validator.sh for the local demo (solana-test-validator). No root needed.
set -e
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/recurla"
DEST="$CACHE_DIR/agave"
VERSION="${AGAVE_VERSION:-v4.5.2}"
if [ -x "$DEST/solana-release/bin/solana-test-validator" ]; then
  echo "solana-test-validator already present: $DEST/solana-release/bin"
  exit 0
fi
mkdir -p "$DEST" && cd "$DEST"
URL="https://github.com/anza-xyz/agave/releases/download/$VERSION/solana-release-x86_64-unknown-linux-gnu.tar.bz2"
echo "Downloading $URL"
curl -sL -o release.tar.bz2 "$URL"
tar xjf release.tar.bz2
rm -f release.tar.bz2
ls solana-release/bin | head -20
echo "Installed to $DEST/solana-release/bin (local-validator.sh finds it automatically)."
