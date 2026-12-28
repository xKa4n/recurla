import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { serializePayment, serializeSubscription } from "@/lib/serialize";
import { chargeSubscriptionNow } from "@/lib/charges";
import { db } from "@/lib/db";
import { getSubscriptionView } from "@/lib/subscriptions";
import type { PaymentRow } from "@/lib/types";

/**
 * POST /api/subscribers/:id/charge — "remind / retry now": immediately attempts
 * the due charge (e.g. a past-due subscriber topped up their wallet). Also
 * re-sends the failure notification through the merchant's webhook.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const { id } = await ctx.params;
  const sub = await getSubscriptionView(id);
  if (!sub || sub.merchant_id !== auth.merchant.id) return fail(404, "subscription_not_found", "Subscription not found");
  if (sub.status === "canceled") return fail(409, "canceled", "Canceled subscriptions cannot be charged");
  const rl = rateLimit(`sub-charge:${id}`, 5, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "Too many charge attempts, wait a minute", { retryAfter: rl.retryAfterSecs });
  const outcome = await chargeSubscriptionNow(id, { source: "dunning" });
  const fresh = (await getSubscriptionView(id))!;
  const payRes = outcome.paymentId
    ? await db<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [outcome.paymentId])
    : await db<PaymentRow>(`SELECT * FROM payments WHERE subscription_id = $1 ORDER BY created_at DESC, attempt DESC LIMIT 1`, [id]);
  const pay = payRes.rows[0];
  return ok({
    outcome,
    subscription: serializeSubscription(fresh),
    payment: pay ? serializePayment({ ...pay, plan_name: fresh.plan_name, subscriber_wallet: fresh.subscriber_wallet, mint: fresh.mint }) : null,
  });
}
