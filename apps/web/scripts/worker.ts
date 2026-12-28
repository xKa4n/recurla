/**
 * Recurla billing worker: charges every due subscription on a fixed interval.
 *
 *   npm run worker                 (from the repo root, or apps/web)
 *
 * On a VPS run it under systemd/pm2; on Vercel you can instead hit
 * POST /api/charges/run from a cron every minute with CRON_SECRET.
 * Safe to run multiple workers: leases + on-chain period limits prevent double pulls.
 */
import "./_env";

const INTERVAL_MS = Number(process.env.WORKER_INTERVAL_MS ?? 30_000);
let stopping = false;

async function main() {
  const { runDueCharges, releaseExpiredLeases } = await import("../src/lib/charges");
  const { reconcilePendingPayments } = await import("../src/lib/indexer");
  const { dbKind } = await import("../src/lib/db");
  console.log(`[worker] started · interval=${INTERVAL_MS}ms · db=${await dbKind()} · rpc=${process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL}`);

  const tick = async () => {
    const started = Date.now();
    try {
      await releaseExpiredLeases();
      // Resolve pending charges (timeout / crash after broadcast) straight from the chain — no Helius needed.
      const rec = await reconcilePendingPayments({ limit: 10 });
      if (rec.checked > 0) console.log(`[worker] reconciled pending payments: checked=${rec.checked} applied=${rec.applied} dropped=${rec.dropped}`);
      const run = await runDueCharges({ limit: 25 });
      if (run.processed > 0) {
        const ok = run.results.filter((r) => r.status === "success").length;
        const failed = run.results.filter((r) => r.status === "failed").length;
        const skipped = run.results.filter((r) => r.status === "skipped").length;
        const errored = run.results.filter((r) => r.status === "error").length;
        console.log(`[worker] processed=${run.processed} ok=${ok} failed=${failed} skipped=${skipped} errored=${errored} (${Date.now() - started}ms)`);
        for (const r of run.results) {
          if (r.status === "error") console.error(`  ✗ ${r.subscriptionId}: ${r.reason}`);
        }
      }
    } catch (e) {
      console.error("[worker] tick failed:", e instanceof Error ? e.message : e);
    }
  };

  const loop = async () => {
    while (!stopping) {
      await tick();
      await new Promise((r) => setTimeout(r, INTERVAL_MS));
    }
    console.log("[worker] stopped");
    process.exit(0);
  };
  process.on("SIGINT", () => (stopping = true));
  process.on("SIGTERM", () => (stopping = true));
  await loop();
}

main().catch((e) => {
  console.error("[worker] fatal:", e);
  process.exit(1);
});
