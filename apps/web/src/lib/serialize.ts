import { tokenSymbolForMint } from "@recurla/shared";
import { num, nullableNum } from "@/lib/db";
import { appUrl, publicMints } from "@/lib/config";
import type { ApiKeyRow, MerchantRow, PaymentRow, PlanRow, SubscriptionRow, WebhookRow } from "@/lib/types";

export function tokenLabel(mint: string): string {
  return tokenSymbolForMint(mint, publicMints()) ?? "TOKEN";
}

export function serializeMerchant(m: MerchantRow) {
  return {
    id: m.id,
    name: m.name,
    email: m.email,
    wallet: m.wallet,
    payoutWallet: m.payout_wallet,
    feeBps: Number(m.fee_bps),
    notifyEmail: Boolean(m.notify_email),
    createdAt: num(m.created_at),
    onboarded: Boolean(m.name && (m.wallet || m.email)),
  };
}

export function serializePlan(p: PlanRow) {
  return {
    id: p.id,
    merchantId: p.merchant_id,
    name: p.name,
    description: p.description,
    mint: p.mint,
    token: tokenLabel(p.mint),
    amount: String(p.amount),
    intervalSecs: Number(p.interval_secs),
    periodHours: Number(p.period_hours),
    trialSecs: Number(p.trial_secs),
    active: Boolean(p.active),
    onchainPlanId: String(p.onchain_plan_id),
    onchainPubkey: p.onchain_pubkey,
    onchainCreatedAt: Number(p.onchain_created_at),
    ownerWallet: p.owner_wallet,
    payoutWallet: p.payout_wallet,
    feeWallet: p.fee_wallet,
    metadataUri: p.metadata_uri,
    createdAt: num(p.created_at),
    checkoutUrl: `${appUrl()}/pay/${p.id}`,
  };
}

export function serializeSubscription(s: SubscriptionRow & Record<string, unknown>) {
  return {
    id: s.id,
    planId: s.plan_id,
    merchantId: s.merchant_id,
    planName: (s.plan_name as string | undefined) ?? undefined,
    merchantName: (s.merchant_name as string | undefined) ?? undefined,
    token: s.mint ? tokenLabel(String(s.mint)) : undefined,
    amount: s.amount !== undefined ? String(s.amount) : undefined,
    intervalSecs: s.interval_secs !== undefined ? Number(s.interval_secs) : undefined,
    subscriberWallet: s.subscriber_wallet,
    onchainPubkey: s.onchain_pubkey,
    status: s.status,
    nextChargeTs: num(s.next_charge_ts),
    totalPaid: String(s.total_paid),
    dunningAttempts: Number(s.dunning_attempts),
    createdAt: num(s.created_at),
    activatedAt: nullableNum(s.activated_at),
    canceledAt: nullableNum(s.canceled_at),
    pastDueAt: nullableNum(s.past_due_at),
  };
}

export function serializePayment(p: PaymentRow & Record<string, unknown>) {
  return {
    id: p.id,
    subscriptionId: p.subscription_id,
    planId: p.plan_id,
    planName: (p.plan_name as string | undefined) ?? undefined,
    subscriberWallet: (p.subscriber_wallet as string | undefined) ?? undefined,
    token: p.mint ? tokenLabel(String(p.mint)) : undefined,
    amount: String(p.amount),
    fee: String(p.fee),
    merchantAmount: String(p.merchant_amount),
    status: p.status,
    txSig: p.tx_sig,
    failureReason: p.failure_reason,
    source: p.source,
    attempt: Number(p.attempt),
    periodStart: nullableNum(p.period_start),
    periodEnd: nullableNum(p.period_end),
    createdAt: num(p.created_at),
  };
}

export function serializeWebhook(w: WebhookRow) {
  return {
    id: w.id,
    url: w.url,
    secret: w.secret,
    active: Boolean(w.active),
    createdAt: num(w.created_at),
  };
}

export function serializeApiKey(k: ApiKeyRow) {
  return {
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    lastUsedAt: nullableNum(k.last_used_at),
    revokedAt: nullableNum(k.revoked_at),
    createdAt: num(k.created_at),
    active: k.revoked_at === null,
  };
}
