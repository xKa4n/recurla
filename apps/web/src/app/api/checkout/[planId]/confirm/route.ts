import { NextRequest } from "next/server";
import { fail, ok, readJson, clientIp } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { AppError } from "@/lib/errors";
import { confirmCheckoutSubscription } from "@/lib/subscriptions";

/**
 * POST /api/checkout/:planId/confirm { wallet, txSig? }
 * Verifies the subscription PDA on-chain and triggers the first charge
 * immediately (unless the plan has a trial). Idempotent.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ planId: string }> }) {
  const rl = rateLimit(`checkout-confirm:${clientIp(req)}`, 60, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "Too many requests", { retryAfter: rl.retryAfterSecs });
  const { planId } = await ctx.params;
  const body = await readJson<{ wallet?: string; txSig?: string }>(req);
  const wallet = String(body?.wallet ?? "");
  if (!wallet) return fail(400, "invalid_request", "wallet is required");
  try {
    const result = await confirmCheckoutSubscription(planId, wallet);
    return ok(result);
  } catch (e) {
    if (e instanceof AppError) return fail(e.status, e.code, e.message);
    console.error("[checkout/confirm]", e);
    return fail(500, "confirm_failed", "Could not confirm the subscription. Please try again.");
  }
}
