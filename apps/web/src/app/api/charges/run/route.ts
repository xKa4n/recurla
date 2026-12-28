import { NextRequest } from "next/server";
import { cronSecret } from "@/lib/config";
import { fail, ok } from "@/lib/http";
import { runDueCharges } from "@/lib/charges";
import { reconcilePendingPayments } from "@/lib/indexer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/charges/run — cron entry point: resolves pending charges from the
 * chain, then charges every due subscription. This is all a scheduler needs:
 * no Helius webhook is required (it stays available as a real-time reconciler).
 * Auth: `Authorization: Bearer <CRON_SECRET>` (or `x-cron-secret`, or ?secret=).
 * Safe to call concurrently; leases + on-chain period limits prevent double pulls.
 */
export async function POST(req: NextRequest) {
  const secret = cronSecret();
  const given =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    req.headers.get("x-cron-secret") ||
    req.nextUrl.searchParams.get("secret") ||
    "";
  if (secret) {
    if (given !== secret) return fail(401, "unauthorized", "Invalid cron secret");
  } else if (process.env.NODE_ENV === "production") {
    return fail(503, "cron_not_configured", "CRON_SECRET is not configured");
  }
  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "25");
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, Math.floor(limitParam)), 100) : 25;
  try {
    const rec = await reconcilePendingPayments({ limit: 10 });
    const run = await runDueCharges({ limit });
    return ok({
      reconciled: rec,
      processed: run.processed,
      results: run.results.map((r) => ({ status: r.status, subscriptionId: r.subscriptionId, reason: r.reason, txSig: r.txSig, nextChargeTs: r.nextChargeTs })),
    });
  } catch (e) {
    console.error("[charges/run]", e);
    return fail(500, "charge_run_failed", "Charge run failed");
  }
}
