import { nowSecs } from "@recurla/shared";
import { big, db, num } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { newId } from "@/lib/ids";
import { getPlanById } from "@/lib/plans";
import { fetchSubscriptionState } from "@/lib/solana/charge";
import { subscriptionPdaOf } from "@/lib/solana/core";
import { chargeSubscriptionNow, type ChargeRunOptions, type ChargeOutcome } from "@/lib/charges";
import { dispatchEvent } from "@/lib/webhooks";
import { serializeMerchant, serializePayment, serializePlan, serializeSubscription } from "@/lib/serialize";
import type { MerchantRow, PaymentRow, PlanRow, SubscriptionRow } from "@/lib/types";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type SubscriptionView = SubscriptionRow & {
  plan_name?: string;
  merchant_name?: string;
  mint?: string;
  amount?: string;
  interval_secs?: number;
  token?: string;
};

export async function getSubscriptionRow(id: string): Promise<SubscriptionRow | null> {
  const r = await db<SubscriptionRow>(`SELECT * FROM subscriptions WHERE id = $1`, [id]);
  return r.rows[0] ?? null;
}

export async function getSubscriptionView(id: string): Promise<SubscriptionView | null> {
  const r = await db<SubscriptionView>(
    `SELECT s.*, p.name AS plan_name, p.mint, p.amount, p.interval_secs, m.name AS merchant_name
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id JOIN merchants m ON m.id = s.merchant_id
     WHERE s.id = $1`,
    [id],
  );
  return r.rows[0] ?? null;
}

export async function listSubscriptions(
  merchantId: string,
  filters: { status?: string; planId?: string; search?: string; limit?: number } = {},
): Promise<SubscriptionView[]> {
  const where: string[] = ["s.merchant_id = $1"];
  const params: unknown[] = [merchantId];
  if (filters.status) {
    params.push(filters.status);
    where.push(`s.status = $${params.length}`);
  }
  if (filters.planId) {
    params.push(filters.planId);
    where.push(`s.plan_id = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${filters.search.replace(/[%_]/g, "")}%`);
    where.push(`s.subscriber_wallet ILIKE $${params.length}`);
  }
  params.push(Math.min(filters.limit ?? 200, 500));
  const res = await db<SubscriptionView>(
    `SELECT s.*, p.name AS plan_name, p.mint, p.amount, p.interval_secs, m.name AS merchant_name
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id JOIN merchants m ON m.id = s.merchant_id
     WHERE ${where.join(" AND ")}
     ORDER BY s.created_at DESC LIMIT $${params.length}`,
    params,
  );
  return res.rows;
}

/** Portal: all subscriptions of a subscriber wallet, newest first. */
export async function listPortalSubscriptions(wallet: string): Promise<SubscriptionView[]> {
  const res = await db<SubscriptionView>(
    `SELECT s.*, p.name AS plan_name, p.mint, p.amount, p.interval_secs, p.description AS plan_description, p.period_hours, p.active AS plan_active,
            p.trial_secs, p.onchain_pubkey AS plan_pda, m.name AS merchant_name
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id JOIN merchants m ON m.id = s.merchant_id
     WHERE s.subscriber_wallet = $1 ORDER BY s.created_at DESC`,
    [wallet],
  );
  return res.rows;
}

export interface CheckoutConfirmResult {
  created: boolean;
  subscription: ReturnType<typeof serializeSubscription>;
  payment: ReturnType<typeof serializePayment> | null;
  charge: { status: ChargeOutcome["status"]; reason?: string } | null;
}

/**
 * Called by the checkout after the subscriber's `subscribe` transaction
 * confirmed. Verifies the on-chain subscription delegation (PDA, delegator,
 * plan, exact terms) before registering it, then triggers the first charge
 * immediately (unless the plan has a trial).
 */
export async function confirmCheckoutSubscription(
  planId: string,
  wallet: string,
  opts: ChargeRunOptions = {},
): Promise<CheckoutConfirmResult> {
  const now = opts.now ?? nowSecs();
  if (!BASE58_RE.test(wallet)) throw new AppError(400, "invalid_wallet", "Invalid wallet address");
  const plan = await getPlanById(planId);
  if (!plan) throw new AppError(404, "plan_not_found", "Plan not found");
  if (!plan.active) throw new AppError(409, "plan_inactive", "This plan is not accepting new subscribers");
  const merchantRes = await db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [plan.merchant_id]);
  const merchant = merchantRes.rows[0];
  if (!merchant) throw new AppError(404, "merchant_not_found", "Merchant not found");

  const planPda = plan.onchain_pubkey;
  const subscriptionPda = String(await subscriptionPdaOf(planPda, wallet));
  const chain = await fetchSubscriptionState(subscriptionPda);
  if (!chain.exists) {
    throw new AppError(409, "not_subscribed_onchain", "Subscription was not found on-chain yet. Please wait a moment and try again.");
  }
  if (chain.delegator !== wallet || chain.delegatee !== planPda) {
    throw new AppError(409, "subscription_mismatch", "On-chain subscription does not match this wallet/plan");
  }
  if (
    chain.amount !== big(plan.amount) ||
    chain.periodHours !== BigInt(plan.period_hours) ||
    chain.createdAt !== big(plan.onchain_created_at)
  ) {
    throw new AppError(409, "terms_mismatch", "On-chain subscription terms do not match the current plan");
  }
  if (chain.expiresAtTs !== 0) throw new AppError(409, "subscription_canceled", "This subscription is canceled on-chain");

  const existingRes = await db<SubscriptionRow>(`SELECT * FROM subscriptions WHERE plan_id = $1 AND subscriber_wallet = $2`, [plan.id, wallet]);
  let sub = existingRes.rows[0];
  if (sub && sub.onchain_pubkey !== subscriptionPda) {
    throw new AppError(409, "subscription_mismatch", "Stored subscription does not match on-chain PDA");
  }
  let created = false;
  const trialSecs = Number(plan.trial_secs);
  if (!sub) {
    const id = newId("sub");
    const status = trialSecs > 0 ? "trialing" : "active";
    const nextCharge = now + trialSecs;
    const inserted = await db<SubscriptionRow>(
      `INSERT INTO subscriptions (id, plan_id, merchant_id, subscriber_wallet, onchain_pubkey, status, next_charge_ts, total_paid, dunning_attempts, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,0,0,$8,$8)
       ON CONFLICT (plan_id, subscriber_wallet) DO NOTHING RETURNING *`,
      [id, plan.id, merchant.id, wallet, subscriptionPda, status, nextCharge, now],
    );
    if (inserted.rows[0]) {
      sub = inserted.rows[0];
      created = true;
    } else {
      sub = (await db<SubscriptionRow>(`SELECT * FROM subscriptions WHERE plan_id = $1 AND subscriber_wallet = $2`, [plan.id, wallet])).rows[0];
      if (!sub) throw new AppError(500, "subscription_create_failed", "Could not register subscription");
    }
  }

  if (created && !opts.silent) {
    await dispatchEvent(
      merchant.id,
      "subscription.created",
      {
        subscription: serializeSubscription({ ...sub, plan_name: plan.name, merchant_name: merchant.name, mint: plan.mint, amount: plan.amount, interval_secs: plan.interval_secs }),
        plan: serializePlan(plan),
        merchant: serializeMerchant(merchant),
      },
      { fetchImpl: opts.fetchImpl, now },
    ).catch(() => {});
  }

  let charge: CheckoutConfirmResult["charge"] = null;
  // Already collected for this on-chain period? Then just return the receipt.
  const paid = await db<PaymentRow>(
    `SELECT * FROM payments WHERE subscription_id = $1 AND status = 'success' AND period_start = $2 LIMIT 1`,
    [sub.id, chain.currentPeriodStartTs],
  );
  if (paid.rows.length === 0 && sub.status !== "canceled") {
    const outcome = await chargeSubscriptionNow(sub.id, { ...opts, now, source: "initial" });
    charge = { status: outcome.status, reason: outcome.reason };
  }

  const fresh = (await getSubscriptionView(sub.id))!;
  const payRes = await db<PaymentRow>(`SELECT * FROM payments WHERE subscription_id = $1 ORDER BY created_at DESC, attempt DESC LIMIT 1`, [sub.id]);
  const payment = payRes.rows[0] ? serializePayment({ ...payRes.rows[0], plan_name: plan.name, subscriber_wallet: wallet, mint: plan.mint }) : null;
  void num;
  return { created, subscription: serializeSubscription(fresh), payment, charge };
}

/** Merchant "İptal et" from the subscriber drawer: stops all future charges (DB-level). */
export async function cancelSubscriptionByMerchant(merchantId: string, subscriptionId: string, now = nowSecs()): Promise<SubscriptionView> {
  const sub = await getSubscriptionView(subscriptionId);
  if (!sub || sub.merchant_id !== merchantId) throw new AppError(404, "subscription_not_found", "Subscription not found");
  if (sub.status === "canceled") return sub;
  const upd = await db<SubscriptionRow>(
    `UPDATE subscriptions SET status = 'canceled', canceled_at = $2, lease_until = NULL, updated_at = $2 WHERE id = $1 RETURNING *`,
    [subscriptionId, now],
  );
  const plan = (await getPlanById(sub.plan_id))!;
  const merchant = (await db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [merchantId])).rows[0];
  await dispatchEvent(
    merchantId,
    "subscription.canceled",
    {
      subscription: serializeSubscription({ ...upd.rows[0], plan_name: plan.name, merchant_name: merchant?.name, mint: plan.mint, amount: plan.amount, interval_secs: plan.interval_secs }),
      plan: serializePlan(plan),
      merchant: serializeMerchant(merchant),
    },
    { now },
  ).catch(() => {});
  return (await getSubscriptionView(subscriptionId))!;
}

/**
 * Portal cancel: called after the subscriber's on-chain `cancel` transaction
 * confirmed. Trusts the chain: only marks canceled if the subscription account
 * is actually canceled on-chain (expires_at_ts != 0).
 */
export async function confirmPortalCancel(wallet: string, subscriptionId: string, now = nowSecs()): Promise<SubscriptionView> {
  const sub = await getSubscriptionView(subscriptionId);
  if (!sub) throw new AppError(404, "subscription_not_found", "Subscription not found");
  if (sub.subscriber_wallet !== wallet) throw new AppError(403, "forbidden", "This subscription belongs to another wallet");
  const chain = await fetchSubscriptionState(sub.onchain_pubkey);
  if (!chain.exists || chain.expiresAtTs === 0) {
    throw new AppError(409, "not_canceled_onchain", "Cancellation transaction has not landed on-chain yet");
  }
  if (sub.status !== "canceled") {
    const upd = await db<SubscriptionRow>(
      `UPDATE subscriptions SET status = 'canceled', canceled_at = COALESCE(canceled_at, $2), lease_until = NULL, next_charge_ts = $3, updated_at = $2 WHERE id = $1 RETURNING *`,
      [subscriptionId, now, chain.expiresAtTs],
    );
    const plan = (await getPlanById(sub.plan_id))!;
    const merchant = (await db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [sub.merchant_id])).rows[0];
    await dispatchEvent(
      sub.merchant_id,
      "subscription.canceled",
      {
        subscription: serializeSubscription({ ...upd.rows[0], plan_name: plan.name, merchant_name: merchant?.name, mint: plan.mint, amount: plan.amount, interval_secs: plan.interval_secs }),
        plan: serializePlan(plan),
        merchant: serializeMerchant(merchant),
      },
      { now },
    ).catch(() => {});
  }
  return (await getSubscriptionView(subscriptionId))!;
}

/** Read-only helper for the checkout "prepare" step. */
export async function checkoutChainTerms(plan: PlanRow): Promise<{ planPda: string; createdAt: number }> {
  return { planPda: plan.onchain_pubkey, createdAt: Number(plan.onchain_created_at) };
}
