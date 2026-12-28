import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { getPlanById } from "@/lib/plans";
import { serializePayment, serializeSubscription } from "@/lib/serialize";
import type { PaymentRow, SubscriptionRow } from "@/lib/types";

/** GET /api/checkout/:planId/status?wallet=... — polling endpoint for the checkout success screen. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ planId: string }> }) {
  const { planId } = await ctx.params;
  const wallet = req.nextUrl.searchParams.get("wallet") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return fail(400, "invalid_wallet", "wallet query parameter is required");
  const plan = await getPlanById(planId);
  if (!plan) return fail(404, "plan_not_found", "Plan not found");
  const subRes = await db<SubscriptionRow & { plan_name: string; merchant_name: string; mint: string; amount: string; interval_secs: number }>(
    `SELECT s.*, p.name AS plan_name, p.mint, p.amount, p.interval_secs, m.name AS merchant_name
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id JOIN merchants m ON m.id = s.merchant_id
     WHERE s.plan_id = $1 AND s.subscriber_wallet = $2`,
    [plan.id, wallet],
  );
  const sub = subRes.rows[0];
  if (!sub) return ok({ subscription: null, payment: null });
  const payRes = await db<PaymentRow>(
    `SELECT * FROM payments WHERE subscription_id = $1 ORDER BY created_at DESC, attempt DESC LIMIT 1`,
    [sub.id],
  );
  const pay = payRes.rows[0];
  return ok({
    subscription: serializeSubscription(sub),
    payment: pay ? serializePayment({ ...pay, plan_name: plan.name, subscriber_wallet: wallet, mint: plan.mint }) : null,
  });
}
