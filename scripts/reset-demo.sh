#!/bin/bash
# Resets the local demo: stops the dev server, wipes the embedded DB, re-seeds
# the demo merchant + plans (on-chain plans are reused/created via the program)
# and restarts the dev server. Requires the local validator to be running.
set -e
cd "$(dirname "$0")/../apps/web"
PORT="${PORT:-3005}"
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/recurla"
mkdir -p "$CACHE_DIR/logs"
PID=$(ss -ltnp 2>/dev/null | grep ":$PORT " | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2 || true)
if [ -n "$PID" ]; then kill "$PID" 2>/dev/null || true; sleep 2; fi
rm -rf .pglite
npx tsx scripts/seed.ts | tail -8
(setsid nohup npx next dev -p "$PORT" > "$CACHE_DIR/logs/next-dev.log" 2>&1 < /dev/null &)
for i in $(seq 1 30); do
  if curl -s -m 2 -o /dev/null "http://localhost:$PORT/"; then echo "dev server ready on :$PORT"; exit 0; fi
  sleep 2
done
echo "dev server did not start"; tail -20 "$CACHE_DIR/logs/next-dev.log"; exit 1
