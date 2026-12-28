#!/bin/bash
# Starts a local Solana validator with the REAL native Subscriptions program and
# SPL Token / Associated Token programs cloned from devnet. Free SOL via local faucet.
#
# Requires the Agave/Solana CLI binaries (solana-test-validator). If `solana-test-validator`
# is not on PATH, set SOLANA_BIN to the directory that contains it, e.g.:
#   SOLANA_BIN=/tmp/opencode/agave/solana-release/bin ./scripts/local-validator.sh
set -euo pipefail

BIN_DIR="${SOLANA_BIN:-}"
if [ -n "$BIN_DIR" ]; then BIN="$BIN_DIR/solana-test-validator"; else BIN="$(command -v solana-test-validator || true)"; fi
if [ -z "$BIN" ] || [ ! -x "$BIN" ]; then
  echo "solana-test-validator not found. Install the Solana CLI or set SOLANA_BIN." >&2
  exit 1
fi

LEDGER="${LEDGER:-/tmp/opencode/recurla-ledger}"
RPC_PORT="${RPC_PORT:-8899}"
rm -rf "$LEDGER"

echo "Starting local validator on :$RPC_PORT with the Subscriptions program cloned from devnet…"
exec "$BIN" --ledger "$LEDGER" --reset --quiet --rpc-port "$RPC_PORT" \
  --clone De1egAFMkMWZSN5rYXRj9CAdheBamobVNubTsi9avR44 \
  --clone HaYb5J9eXooZuNzN3z6TfuzVDcaTfiDdDPWCFtexFfMg \
  --clone TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA \
  --clone TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb \
  --clone ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL \
  --url https://api.devnet.solana.com
