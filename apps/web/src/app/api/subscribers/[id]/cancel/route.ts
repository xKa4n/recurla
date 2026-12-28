import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { fail, ok } from "@/lib/http";
import { serializeSubscription } from "@/lib/serialize";
import { cancelSubscriptionByMerchant } from "@/lib/subscriptions";

/** POST /api/subscribers/:id/cancel — merchant-side cancel: stops all future charges on this subscription. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const { id } = await ctx.params;
  try {
    const sub = await cancelSubscriptionByMerchant(auth.merchant.id, id);
    return ok({ subscription: serializeSubscription(sub) });
  } catch (e) {
    if (e instanceof AppError) return fail(e.status, e.code, e.message);
    return fail(500, "cancel_failed", "Could not cancel the subscription");
  }
}
