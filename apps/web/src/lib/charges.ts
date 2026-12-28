import { DUNNING_MAX_ATTEMPTS, computeSplitForPull, formatTokenAmount, nowSecs } from "@recurla/shared";
import { big, db, num, tx } from "@/lib/db";
import { dunningConfig } from "@/lib/config";
import { fetchSubscriptionState, sendSplitCharge } from "@/lib/solana/charge";
import { dispatchEvent } from "@/lib/webhooks";
import { sendEmail } from "@/lib/emails";
import { newId } from "@/lib/ids";
import { serializeMerchant, serializePayment, serializePlan, serializeSubscription } from "@/lib/serialize";
import type { MerchantRow, PaymentRow, PlanRow, SubscriptionRow } from "@/lib/types";

const LEASE_SECS = 300;
const TIMEOUT_RETRY_SECS = 60;

export type ChargeSource = "initial" | "recurring" | "dunning";

export interface ChargeOutcome {
  status: "success" | "failed" | "skipped" | "busy" | "error";
  subscriptionId: string;
  paymentId?: string;
  txSig?: string;
  reason?: string;
  nextChargeTs?: number;
  amount?: string;
}

export interface ChargeRunOptions {
  now?: number;
  /** Overrides the automatically derived payment source (initial | recurring | dunning). */
  source?: ChargeSource;
  /** Test hooks */
  dunning?: { retry1: number; retry2: number; pastDueRetry: number };
  fetchImpl?: typeof fetch;
  /** Disable external webhook/email delivery (used by unit tests that only check DB). */
  silent?: boolean;
}

function subView(sub: SubscriptionRow, plan: PlanRow, merchant: MerchantRow) {
  return serializeSubscription({
    ...sub,
    plan_name: plan.name,
    merchant_name: merchant.name,
    mint: plan.mint,
    amount: plan.amount,
    interval_secs: plan.interval_secs,
  });
}

function eventContext(sub: SubscriptionRow, plan: PlanRow, merchant: MerchantRow) {
  return {
    subscription: subView(sub, plan, merchant),
    plan: serializePlan(plan),
    merchant: serializeMerchant(merchant),
  };
}

async function loadSub(id: string): Promise<SubscriptionRow | null> {
  const r = await db<SubscriptionRow>(`SELECT * FROM subscriptions WHERE id = $1`, [id]);
  return r.rows[0] ?? null;
}

async function markCanceled(sub: SubscriptionRow, plan: PlanRow, merchant: MerchantRow, now: number, opts: ChargeRunOptions, nextChargeTs?: number): Promise<ChargeOutcome> {
  const updated = await db<SubscriptionRow>(
    `UPDATE subscriptions SET status = 'canceled', canceled_at = COALESCE(canceled_at, $2), lease_until = NULL,
            next_charge_ts = COALESCE($3, next_charge_ts), updated_at = $2
     WHERE id = $1 AND status <> 'canceled' RETURNING *`,
    [sub.id, now, nextChargeTs ?? null],
  );
  const row = updated.rows[0];
  if (row && !opts.silent) {
    await dispatchEvent(merchant.id, "subscription.canceled", eventContext(row, plan, merchant), { fetchImpl: opts.fetchImpl, now }).catch(() => {});
  }
  return { status: "skipped", subscriptionId: sub.id, reason: "canceled" };
}

/**
 * Processes a subscription that the caller has already claimed via
 * `lease_until`. Handles: on-chain state checks, the atomic split charge,
 * payment bookkeeping, dunning schedule, webhooks and the past-due e-mail.
 */
async function processClaimed(sub: SubscriptionRow, opts: ChargeRunOptions): Promise<ChargeOutcome> {
  const now = opts.now ?? nowSecs();
  const dunning = opts.dunning ?? dunningConfig();
  try {
    const planRes = await db<PlanRow>(`SELECT * FROM plans WHERE id = $1`, [sub.plan_id]);
    const plan = planRes.rows[0];
    const merchantRes = await db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [sub.merchant_id]);
    const merchant = merchantRes.rows[0];
    const release = () => db(`UPDATE subscriptions SET lease_until = NULL WHERE id = $1`, [sub.id]);
    if (!plan || !merchant) {
      await release();
      return { status: "skipped", subscriptionId: sub.id, reason: "missing_plan" };
    }
    if (!plan.active) {
      await release();
      return { status: "skipped", subscriptionId: sub.id, reason: "plan_paused" };
    }
    if (sub.status === "canceled" || sub.canceled_at !== null) {
      await release();
      return { status: "skipped", subscriptionId: sub.id, reason: "canceled" };
    }

    const chain = await fetchSubscriptionState(sub.onchain_pubkey);
    if (!chain.exists || chain.delegator !== sub.subscriber_wallet || chain.delegatee !== plan.onchain_pubkey) {
      return markCanceled(sub, plan, merchant, now, opts);
    }
    // Chain is the source of truth for cancellation.
    if (chain.expiresAtTs !== 0) {
      return markCanceled(sub, plan, merchant, now, opts, chain.expiresAtTs);
    }

    const periodAmount = big(plan.amount);
    const intervalSecs = Number(plan.interval_secs);
    const onChainPeriodStart = chain.currentPeriodStartTs ?? now;
    const pulled = chain.amountPulledInPeriod ?? 0n;

    // Idempotency: this on-chain period was already collected (retry, crash
    // recovery or the merchant pulled directly). Just move to the next period.
    if (pulled >= periodAmount) {
      const next = onChainPeriodStart + intervalSecs;
      await db(
        `UPDATE subscriptions SET status = CASE WHEN status = 'trialing' THEN 'active' ELSE status END,
                next_charge_ts = $2, dunning_attempts = 0, lease_until = NULL, updated_at = $3
         WHERE id = $1`,
        [sub.id, next, now],
      );
      return { status: "skipped", subscriptionId: sub.id, reason: "already_collected", nextChargeTs: next };
    }

    const split = computeSplitForPull(periodAmount, pulled);
    const pullAmount = split.pullAmount;
    const failuresBefore = Number(sub.dunning_attempts);
    const attempt = failuresBefore + 1;
    const source: ChargeSource = opts.source ?? (failuresBefore > 0 ? "dunning" : sub.activated_at ? "recurring" : "initial");
    const paymentId = newId("pay");
    await db(
      `INSERT INTO payments (id, subscription_id, merchant_id, plan_id, amount, fee, merchant_amount, status, source, attempt, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$10,$10)`,
      [paymentId, sub.id, sub.merchant_id, plan.id, pullAmount.toString(), split.fee.toString(), split.merchantAmount.toString(), source, attempt, now],
    );

    const result = await sendSplitCharge({
      planPda: plan.onchain_pubkey,
      subscriptionPda: sub.onchain_pubkey,
      subscriberWallet: sub.subscriber_wallet,
      merchantWallet: plan.payout_wallet,
      feeWallet: plan.fee_wallet,
      mint: plan.mint,
      periodAmount,
      alreadyPulled: pulled,
    });

    if (result.ok) {
      const periodStart = result.periodStart ?? onChainPeriodStart;
      const periodEnd = result.periodEnd ?? periodStart + Number(plan.period_hours) * 3600;
      const next = periodStart + intervalSecs;
      await tx(async (q) => {
        await q(
          `UPDATE payments SET status = 'success', tx_sig = $2, period_start = $3, period_end = $4, failure_reason = NULL, updated_at = $5 WHERE id = $1`,
          [paymentId, result.txSig ?? null, periodStart, periodEnd, now],
        );
        await q(
          `UPDATE subscriptions SET status = 'active', total_paid = total_paid + $2, dunning_attempts = 0,
                  next_charge_ts = $3, lease_until = NULL, activated_at = COALESCE(activated_at, $4), updated_at = $4
           WHERE id = $1 AND status <> 'canceled'`,
          [sub.id, pullAmount.toString(), next, now],
        );
      });
      const updatedSub = (await loadSub(sub.id)) ?? sub;
      const updatedPay = (await db<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [paymentId])).rows[0];
      if (!opts.silent) {
        await dispatchEvent(
          merchant.id,
          "payment.succeeded",
          {
            ...eventContext(updatedSub, plan, merchant),
            payment: serializePayment({ ...updatedPay, plan_name: plan.name, subscriber_wallet: sub.subscriber_wallet, mint: plan.mint }),
          },
          { fetchImpl: opts.fetchImpl, now },
        ).catch(() => {});
      }
      return { status: "success", subscriptionId: sub.id, paymentId, txSig: result.txSig, nextChargeTs: next, amount: pullAmount.toString() };
    }

    // Confirmation timeout: the tx may still land. Keep the payment pending and
    // re-check soon; the on-chain "already_collected" branch prevents double pulls.
    if (result.failureKind === "timeout") {
      await db(`UPDATE payments SET tx_sig = $2, failure_reason = $3, updated_at = $4 WHERE id = $1`, [
        paymentId,
        result.txSig ?? null,
        "confirmation_timeout",
        now,
      ]);
      await db(`UPDATE subscriptions SET next_charge_ts = $2, lease_until = NULL, updated_at = $3 WHERE id = $1`, [
        sub.id,
        now + TIMEOUT_RETRY_SECS,
        now,
      ]);
      return { status: "failed", subscriptionId: sub.id, paymentId, txSig: result.txSig, reason: "timeout", nextChargeTs: now + TIMEOUT_RETRY_SECS };
    }

    // Definite failure → dunning.
    const failures = failuresBefore + 1;
    const prevStatus = sub.status;
    let newStatus: SubscriptionRow["status"] = prevStatus === "trialing" ? "active" : prevStatus;
    let nextCharge: number;
    let becamePastDue = false;
    if (failures >= DUNNING_MAX_ATTEMPTS) {
      newStatus = "past_due";
      becamePastDue = prevStatus !== "past_due";
      nextCharge = now + dunning.pastDueRetry;
    } else {
      nextCharge = now + (failures === 1 ? dunning.retry1 : dunning.retry2);
    }
    const failureReason = `${result.failureKind ?? "failed"}: ${result.error ?? "charge failed"}`.slice(0, 300);
    await tx(async (q) => {
      await q(`UPDATE payments SET status = 'failed', tx_sig = $2, failure_reason = $3, updated_at = $4 WHERE id = $1`, [
        paymentId,
        result.txSig ?? null,
        failureReason,
        now,
      ]);
      await q(
        `UPDATE subscriptions SET status = $2, dunning_attempts = $3, next_charge_ts = $4, lease_until = NULL,
                past_due_at = CASE WHEN $2 = 'past_due' THEN COALESCE(past_due_at, $5) ELSE past_due_at END, updated_at = $5
         WHERE id = $1`,
        [sub.id, newStatus, failures, nextCharge, now],
      );
    });

    const updatedSub = (await loadSub(sub.id)) ?? sub;
    const updatedPay = (await db<PaymentRow>(`SELECT * FROM payments WHERE id = $1`, [paymentId])).rows[0];
    if (!opts.silent) {
      const paymentView = serializePayment({ ...updatedPay, plan_name: plan.name, subscriber_wallet: sub.subscriber_wallet, mint: plan.mint });
      await dispatchEvent(
        merchant.id,
        "payment.failed",
        { ...eventContext(updatedSub, plan, merchant), payment: paymentView },
        { fetchImpl: opts.fetchImpl, now },
      ).catch(() => {});
      if (becamePastDue) {
        await dispatchEvent(merchant.id, "subscription.past_due", eventContext(updatedSub, plan, merchant), {
          fetchImpl: opts.fetchImpl,
          now,
        }).catch(() => {});
        if (merchant.notify_email && merchant.email) {
          const amountDisp = `${formatTokenAmount(plan.amount, 6, { trim: true })} ${(plan as PlanRow & { token?: string }).token ?? "tokens"}`;
          await sendEmail({
            merchantId: merchant.id,
            to: merchant.email,
            subject: `Subscription past due — ${plan.name}`,
            text: [
              `A subscriber of "${plan.name}" (${amountDisp}) could not be charged after ${DUNNING_MAX_ATTEMPTS} attempts and is now past due.`,
              ``,
              `Subscriber wallet: ${sub.subscriber_wallet}`,
              `Reason: ${result.error ?? result.failureKind}`,
              ``,
              `Recurla will keep retrying every ${Math.round(dunning.pastDueRetry / 3600)} hours. No action is required unless you want to contact the subscriber.`,
            ].join("\n"),
          }).catch(() => {});
        }
      }
    }
    return { status: "failed", subscriptionId: sub.id, paymentId, txSig: result.txSig, reason: result.failureKind, nextChargeTs: nextCharge };
  } catch (e) {
    await db(`UPDATE subscriptions SET lease_until = NULL WHERE id = $1`, [sub.id]).catch(() => {});
    return { status: "error", subscriptionId: sub.id, reason: e instanceof Error ? e.message.slice(0, 300) : String(e) };
  }
}

/**
 * Claims and charges one subscription immediately (checkout first payment).
 * Returns "busy" if another worker holds the lease or the subscription is canceled.
 */
export async function chargeSubscriptionNow(subscriptionId: string, opts: ChargeRunOptions = {}): Promise<ChargeOutcome> {
  const now = opts.now ?? nowSecs();
  const claimed = await db<SubscriptionRow>(
    `UPDATE subscriptions SET lease_until = $3
     WHERE id = $1 AND status <> 'canceled' AND (lease_until IS NULL OR lease_until < $2)
     RETURNING *`,
    [subscriptionId, now, now + LEASE_SECS],
  );
  const sub = claimed.rows[0];
  if (!sub) {
    const existing = await loadSub(subscriptionId);
    if (!existing) return { status: "skipped", subscriptionId, reason: "not_found" };
    if (existing.status === "canceled") return { status: "skipped", subscriptionId, reason: "canceled" };
    return { status: "busy", subscriptionId };
  }
  return processClaimed(sub, opts);
}

/**
 * Worker entry point: claims every due subscription (active / trialing /
 * past_due on an active plan) and processes it. Safe to run concurrently —
 * `FOR UPDATE SKIP LOCKED` + `lease_until` prevent double charging, and the
 * on-chain period limit is the final guard.
 */
export async function runDueCharges(opts: ChargeRunOptions & { limit?: number } = {}): Promise<{ processed: number; results: ChargeOutcome[] }> {
  const now = opts.now ?? nowSecs();
  const limit = opts.limit ?? 25;
  const claimed = await db<SubscriptionRow>(
    `UPDATE subscriptions s SET lease_until = $3
     WHERE s.id IN (
       SELECT s2.id FROM subscriptions s2
       JOIN plans p ON p.id = s2.plan_id
       WHERE s2.next_charge_ts <= $1
         AND s2.status IN ('active','trialing','past_due')
         AND s2.canceled_at IS NULL
         AND p.active = true
         AND (s2.lease_until IS NULL OR s2.lease_until < $1)
       ORDER BY s2.next_charge_ts ASC
       LIMIT $2
       FOR UPDATE OF s2 SKIP LOCKED
     )
     RETURNING s.*`,
    [now, limit, now + LEASE_SECS],
  );
  const results: ChargeOutcome[] = [];
  for (const sub of claimed.rows) {
    results.push(await processClaimed(sub, opts));
  }
  return { processed: results.length, results };
}

/** Releases leases held longer than allowed (safety net for crashed workers). */
export async function releaseExpiredLeases(now = nowSecs()): Promise<number> {
  const res = await db(`UPDATE subscriptions SET lease_until = NULL WHERE lease_until IS NOT NULL AND lease_until < $1`, [now]);
  return res.rowCount;
}

export { num };
