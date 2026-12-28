import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { clientIp, fail, ok, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { getPlanById } from "@/lib/plans";
import { serializePlan } from "@/lib/serialize";
import { accountExists, fetchAuthorityState, fetchPlanState, fetchSubscriptionState } from "@/lib/solana/charge";
import { PROGRAM_ID, ataOf, subscriptionPdaOf } from "@/lib/solana/core";
import type { MerchantRow, SubscriptionRow } from "@/lib/types";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * POST /api/checkout/:planId/prepare { wallet }
 * Returns the on-chain snapshot the subscriber wallet needs to build its
 * `subscribe` transaction (optionally + init SubscriptionAuthority).
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ planId: string }> }) {
  const rl = rateLimit(`checkout-prepare:${clientIp(req)}`, 60, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "Too many requests", { retryAfter: rl.retryAfterSecs });
  const { planId } = await ctx.params;
  const body = await readJson<{ wallet?: string }>(req);
  const wallet = String(body?.wallet ?? "");
  if (!BASE58_RE.test(wallet)) return fail(400, "invalid_wallet", "Connect a valid Solana wallet first");

  const plan = await getPlanById(planId);
  if (!plan) return fail(404, "plan_not_found", "Plan not found");
  if (!plan.active) return fail(409, "plan_inactive", "This plan is not accepting new subscribers");

  const onchain = await fetchPlanState(plan.onchain_pubkey);
  if (!onchain.exists || onchain.status !== 1) return fail(409, "plan_inactive_onchain", "This plan is not active on-chain");

  const [subscriptionPda, userAta, authority] = await Promise.all([
    subscriptionPdaOf(plan.onchain_pubkey, wallet),
    ataOf(wallet, plan.mint),
    fetchAuthorityState(wallet, plan.mint),
  ]);
  const [subChain, ataExists, merchantRes, existingRes] = await Promise.all([
    fetchSubscriptionState(String(subscriptionPda)),
    accountExists(String(userAta)),
    db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [plan.merchant_id]),
    db<SubscriptionRow>(`SELECT * FROM subscriptions WHERE plan_id = $1 AND subscriber_wallet = $2`, [plan.id, wallet]),
  ]);

  return ok({
    plan: serializePlan(plan),
    merchantName: merchantRes.rows[0]?.name || "Recurla merchant",
    alreadySubscribed: Boolean(existingRes.rows[0] && existingRes.rows[0].status !== "canceled") || (subChain.exists && subChain.expiresAtTs === 0),
    // A canceled-but-not-yet-revoked on-chain subscription PDA still exists, so the program
    // would reject a new `subscribe`. The subscriber must close it in the portal first.
    previousCanceled: subChain.exists && subChain.expiresAtTs !== 0,
    previousCanceledExpiresAt: subChain.exists && subChain.expiresAtTs !== 0 ? subChain.expiresAtTs : null,
    chain: {
      planPda: plan.onchain_pubkey,
      planId: String(plan.onchain_plan_id),
      ownerWallet: plan.owner_wallet,
      mint: plan.mint,
      amount: String(plan.amount),
      periodHours: Number(plan.period_hours),
      createdAt: Number(plan.onchain_created_at),
      subscriptionPda: String(subscriptionPda),
      userAta: String(userAta),
      needsAta: !ataExists,
      authorityExists: authority.exists,
      authorityInitId: authority.initId,
      programId: String(PROGRAM_ID),
    },
  });
}

