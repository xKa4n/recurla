import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { getPlanById } from "@/lib/plans";
import { serializePlan, serializeSubscription } from "@/lib/serialize";
import { listPayments } from "@/lib/payments";
import { getSubscriptionView } from "@/lib/subscriptions";

/** GET /api/subscribers/:id — subscription detail + payment history. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const { id } = await ctx.params;
  const sub = await getSubscriptionView(id);
  if (!sub || sub.merchant_id !== auth.merchant.id) return fail(404, "subscription_not_found", "Subscription not found");
  const plan = await getPlanById(sub.plan_id);
  const payments = await listPayments(auth.merchant.id, { subscriptionId: id, limit: 100 });
  return ok({
    subscription: serializeSubscription(sub),
    plan: plan ? serializePlan(plan) : null,
    payments,
  });
}
