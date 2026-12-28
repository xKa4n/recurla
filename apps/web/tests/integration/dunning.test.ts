/**
 * Dunning / recurring billing engine tests. The on-chain boundary is mocked so
 * we can time-travel through the 24h / 72h retry schedule and past-due states;
 * real on-chain behaviour is covered by tests/chain/program.test.ts and
 * tests/integration/checkout.test.ts.
 */
import "../helpers/env";
import { beforeEach, describe, expect, it, vi } from "vitest";

const chainMock = vi.hoisted(() => ({
  fetchSubscriptionState: vi.fn(),
  sendSplitCharge: vi.fn(),
}));

vi.mock("@/lib/solana/charge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/solana/charge")>();
  return { ...actual, fetchSubscriptionState: chainMock.fetchSubscriptionState, sendSplitCharge: chainMock.sendSplitCharge };
});

import { db, ensureDb, truncateAll } from "@/lib/db";
import { runDueCharges, chargeSubscriptionNow, releaseExpiredLeases, type ChargeRunOptions } from "@/lib/charges";
import { verifyWebhookSignature } from "@/lib/webhooks";
import { serializeMerchant, serializePayment, serializeSubscription } from "@/lib/serialize";
import type { MerchantRow, PlanRow, SubscriptionRow } from "@/lib/types";

const T0 = 1_800_000_000;
const AMOUNT = 10_000_000n;
const FEE = 99_000n;
const MERCHANT = 9_901_000n;
const MONTH = 2_592_000;
const PERIOD_START = T0 - 3 * 86_400;
const DUNNING = { retry1: 86_400, retry2: 259_200, pastDueRetry: 259_200 };
const SECRET = "whsec_dunning_test";

let merchant: MerchantRow;
let plan: PlanRow;
let sub: SubscriptionRow;
let chainState: Record<string, unknown>;
let deliveries: { url: string; body: string; signature: string; event: string }[];
const fetchMock = (async (url: string | URL | Request, init?: RequestInit) => {
  const body = String(init?.body ?? "");
  const headers = (init?.headers ?? {}) as Record<string, string>;
  deliveries.push({ url: String(url), body, signature: headers["X-Recurla-Signature"] ?? "", event: headers["X-Recurla-Event"] ?? "" });
  return new Response('{"ok":true}', { status: 200, headers: { "content-type": "application/json" } });
}) as unknown as typeof fetch;

function opts(now: number, extra?: Partial<ChargeRunOptions>): ChargeRunOptions {
  return { now, dunning: DUNNING, fetchImpl: fetchMock, ...extra };
}

function mockOk(txSig: string, periodStart: number) {
  chainMock.sendSplitCharge.mockResolvedValue({
    ok: true,
    txSig,
    periodStart,
    periodEnd: periodStart + 720 * 3600,
    amountPulledInPeriod: AMOUNT,
  });
}

function mockFail(kind = "insufficient_funds") {
  chainMock.sendSplitCharge.mockResolvedValue({ ok: false, failureKind: kind, error: kind === "insufficient_funds" ? "Subscriber has insufficient token balance" : kind });
}

beforeEach(async () => {
  await ensureDb();
  await truncateAll();
  process.env.NEXT_PUBLIC_USDC_MINT = "MINT";
  process.env.NEXT_PUBLIC_USDT_MINT = "MINT_USDT";
  deliveries = [];
  chainMock.fetchSubscriptionState.mockReset();
  chainMock.sendSplitCharge.mockReset();

  const now = T0;
  merchant = (
    await db<MerchantRow>(
      `INSERT INTO merchants (id, name, email, wallet, payout_wallet, fee_bps, notify_email, created_at)
       VALUES ('mch_1', 'Acme Studio', 'billing@acme.test', 'MERCHANT_WALLET', 'MERCHANT_WALLET', 99, true, $1) RETURNING *`,
      [now - 40 * 86_400],
    )
  ).rows[0];
  plan = (
    await db<PlanRow>(
      `INSERT INTO plans (id, merchant_id, name, description, mint, amount, interval_secs, period_hours, trial_secs, active, onchain_plan_id, onchain_pubkey, onchain_created_at, owner_wallet, payout_wallet, fee_wallet, metadata_uri, created_at, updated_at)
       VALUES ('pl_1', 'mch_1', 'Pro', '', 'MINT', $1, $2, 720, $3, true, 1, 'PLAN_PDA', $4, 'MERCHANT_WALLET', 'MERCHANT_WALLET', 'FEE_WALLET', '', $4, $4) RETURNING *`,
      [AMOUNT.toString(), MONTH, 0, now - 30 * 86_400],
    )
  ).rows[0];
  sub = (
    await db<SubscriptionRow>(
      `INSERT INTO subscriptions (id, plan_id, merchant_id, subscriber_wallet, onchain_pubkey, status, next_charge_ts, total_paid, dunning_attempts, created_at, updated_at, activated_at)
       VALUES ('sub_1', 'pl_1', 'mch_1', 'SUBSCRIBER_WALLET', 'SUBSCRIPTION_PDA', 'active', $1, $2, 0, $3, $3, $3) RETURNING *`,
      [T0, "0", T0 - 3 * 86_400],
    )
  ).rows[0];
  await db(`INSERT INTO webhooks (id, merchant_id, url, secret, active, created_at, updated_at) VALUES ('whk_1', 'mch_1', 'https://hooks.test/cb', $1, true, 1, 1)`, [SECRET]);

  chainState = {
    exists: true,
    delegator: "SUBSCRIBER_WALLET",
    delegatee: "PLAN_PDA",
    amount: AMOUNT,
    periodHours: 720n,
    createdAt: 1n,
    amountPulledInPeriod: 0n,
    currentPeriodStartTs: PERIOD_START,
    expiresAtTs: 0,
  };
  chainMock.fetchSubscriptionState.mockImplementation(async () => ({ ...chainState }));
});

async function readSub() {
  return (await db<SubscriptionRow>(`SELECT * FROM subscriptions WHERE id = 'sub_1'`)).rows[0];
}
async function readPayments() {
  return (await db<Record<string, unknown>>(`SELECT * FROM payments WHERE subscription_id = 'sub_1' ORDER BY created_at ASC, attempt ASC`)).rows;
}

describe("recurring billing + dunning", () => {
  it("failure #1: payment.failed, retry scheduled in 24h, signed webhook delivered", async () => {
    mockFail();
    const run = await runDueCharges(opts(T0));
    expect(run.processed).toBe(1);
    expect(run.results[0]).toMatchObject({ status: "failed", reason: "insufficient_funds", nextChargeTs: T0 + DUNNING.retry1 });

    const s = await readSub();
    expect(s.status).toBe("active");
    expect(Number(s.dunning_attempts)).toBe(1);
    expect(Number(s.next_charge_ts)).toBe(T0 + 86_400);
    expect(s.lease_until).toBeNull();

    const pays = await readPayments();
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ status: "failed", source: "recurring", amount: AMOUNT.toString(), fee: FEE.toString(), merchant_amount: MERCHANT.toString() });
    expect(String(pays[0].failure_reason)).toMatch(/insufficient_funds/);
    expect(pays[0].attempt).toBe(1);

    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].event).toBe("payment.failed");
    expect(verifyWebhookSignature(SECRET, deliveries[0].body, deliveries[0].signature, 300, T0)).toBe(true);
    const payload = JSON.parse(deliveries[0].body);
    expect(payload.event).toBe("payment.failed");
    expect(payload.data.payment).toMatchObject({ amount: AMOUNT.toString(), fee: FEE.toString(), merchantAmount: MERCHANT.toString(), status: "failed" });
    expect(payload.data.subscription).toMatchObject({ id: "sub_1", status: "active", dunningAttempts: 1 });
    expect(payload.data.merchant).toMatchObject({ id: "mch_1", name: "Acme Studio" });
    expect(payload.data.plan).toMatchObject({ id: "pl_1", amount: AMOUNT.toString(), token: "USDC" });
    expect((await db(`SELECT * FROM email_logs`)).rows).toHaveLength(0);
  });

  it("nothing is charged before the retry time", async () => {
    mockFail();
    await runDueCharges(opts(T0));
    mockFail();
    const early = await runDueCharges(opts(T0 + 86_399));
    expect(early.processed).toBe(0);
    expect(await readPayments()).toHaveLength(1);
  });

  it("failure #2: next retry in 72h, still not past due", async () => {
    mockFail();
    await runDueCharges(opts(T0));
    mockFail();
    deliveries = [];
    const t1 = T0 + 86_400;
    const run = await runDueCharges(opts(t1));
    expect(run.processed).toBe(1);
    expect(run.results[0].status).toBe("failed");
    expect(run.results[0].nextChargeTs).toBe(t1 + 259_200);
    const s = await readSub();
    expect(s.status).toBe("active");
    expect(Number(s.dunning_attempts)).toBe(2);
    expect(Number(s.next_charge_ts)).toBe(t1 + 259_200);
    expect(deliveries.map((d) => d.event)).toEqual(["payment.failed"]);
    expect((await db(`SELECT * FROM email_logs`)).rows).toHaveLength(0);
  });

  it("failure #3: subscription becomes past_due, past_due webhook + e-mail sent", async () => {
    mockFail();
    await runDueCharges(opts(T0));
    mockFail();
    await runDueCharges(opts(T0 + 86_400));
    deliveries = [];
    mockFail();
    const t2 = T0 + 86_400 + 259_200;
    const run = await runDueCharges(opts(t2));
    expect(run.results[0].status).toBe("failed");
    expect(run.results[0].nextChargeTs).toBe(t2 + 259_200);
    const s = await readSub();
    expect(s.status).toBe("past_due");
    expect(Number(s.dunning_attempts)).toBe(3);
    expect(Number(s.past_due_at)).toBe(t2);
    expect(Number(s.next_charge_ts)).toBe(t2 + 259_200);
    expect(deliveries.map((d) => d.event)).toEqual(["payment.failed", "subscription.past_due"]);
    for (const d of deliveries) expect(verifyWebhookSignature(SECRET, d.body, d.signature, 300, t2)).toBe(true);
    const pd = JSON.parse(deliveries[1].body);
    expect(pd.data.subscription).toMatchObject({ status: "past_due", dunningAttempts: 3 });

    const emails = (await db<{ to_email: string; subject: string; provider: string }>(`SELECT * FROM email_logs`)).rows;
    expect(emails).toHaveLength(1);
    expect(emails[0].to_email).toBe("billing@acme.test");
    expect(emails[0].subject).toMatch(/past due/i);
    expect(emails[0].provider).toBe("log"); // no RESEND_API_KEY in tests
    const pays = await readPayments();
    expect(pays).toHaveLength(3);
    expect(pays.map((p) => p.attempt)).toEqual([1, 2, 3]);
    expect(pays.every((p) => p.status === "failed")).toBe(true);
  });

  it("failure while already past_due keeps retrying every 72h without duplicate past_due events", async () => {
    mockFail();
    await runDueCharges(opts(T0));
    mockFail();
    await runDueCharges(opts(T0 + 86_400));
    mockFail();
    const t2 = T0 + 86_400 + 259_200;
    await runDueCharges(opts(t2));
    deliveries = [];
    mockFail();
    const t3 = t2 + 259_200;
    const run = await runDueCharges(opts(t3));
    expect(run.results[0].status).toBe("failed");
    const s = await readSub();
    expect(s.status).toBe("past_due");
    expect(Number(s.dunning_attempts)).toBe(4);
    expect(Number(s.past_due_at)).toBe(t2); // unchanged
    expect(Number(s.next_charge_ts)).toBe(t3 + 259_200);
    expect(deliveries.map((d) => d.event)).toEqual(["payment.failed"]);
    expect((await db(`SELECT * FROM email_logs`)).rows).toHaveLength(1);
  });

  it("a successful charge after past_due restores active, resets counters and anchors the next charge on-chain", async () => {
    mockFail();
    await runDueCharges(opts(T0));
    mockFail();
    await runDueCharges(opts(T0 + 86_400));
    mockFail();
    const t2 = T0 + 86_400 + 259_200;
    await runDueCharges(opts(t2));
    deliveries = [];
    const t3 = t2 + 259_200;
    const periodStart = t3 - 12;
    chainState.amountPulledInPeriod = 0n;
    mockOk("SIG_SUCCESS", periodStart);
    const run = await runDueCharges(opts(t3));
    expect(run.results[0]).toMatchObject({ status: "success", txSig: "SIG_SUCCESS", nextChargeTs: periodStart + MONTH });

    expect(chainMock.sendSplitCharge).toHaveBeenLastCalledWith({
      planPda: "PLAN_PDA",
      subscriptionPda: "SUBSCRIPTION_PDA",
      subscriberWallet: "SUBSCRIBER_WALLET",
      merchantWallet: "MERCHANT_WALLET",
      feeWallet: "FEE_WALLET",
      mint: "MINT",
      periodAmount: AMOUNT,
      alreadyPulled: 0n,
    });
    const s = await readSub();
    expect(s.status).toBe("active");
    expect(Number(s.dunning_attempts)).toBe(0);
    expect(String(s.total_paid)).toBe(AMOUNT.toString());
    expect(Number(s.next_charge_ts)).toBe(periodStart + MONTH);
    expect(Number(s.activated_at)).toBe(T0 - 3 * 86_400); // kept from the first activation
    const pays = await readPayments();
    const last = pays.at(-1)!;
    expect(last).toMatchObject({ status: "success", tx_sig: "SIG_SUCCESS", source: "dunning", attempt: 4 });
    expect(Number(last.period_start)).toBe(periodStart);
    expect(Number(last.period_end)).toBe(periodStart + 720 * 3600);
    expect(last.failure_reason).toBeNull();

    expect(deliveries.map((d) => d.event)).toEqual(["payment.succeeded"]);
    expect(verifyWebhookSignature(SECRET, deliveries[0].body, deliveries[0].signature, 300, t3)).toBe(true);
    const payload = JSON.parse(deliveries[0].body);
    expect(payload.data.subscription).toMatchObject({ status: "active", dunningAttempts: 0, totalPaid: AMOUNT.toString() });
    expect(payload.data.payment).toMatchObject({ txSig: "SIG_SUCCESS", status: "success" });
  });

  it("already collected on-chain → skips without charging and advances to the next period", async () => {
    const periodStart = T0 + 5;
    chainState.amountPulledInPeriod = AMOUNT;
    chainState.currentPeriodStartTs = periodStart;
    const run = await runDueCharges(opts(T0 + 10));
    expect(run.processed).toBe(1);
    expect(run.results[0]).toMatchObject({ status: "skipped", reason: "already_collected", nextChargeTs: periodStart + MONTH });
    expect(chainMock.sendSplitCharge).not.toHaveBeenCalled();
    expect(await readPayments()).toHaveLength(0);
    const s = await readSub();
    expect(Number(s.next_charge_ts)).toBe(periodStart + MONTH);
    expect(Number(s.dunning_attempts)).toBe(0);
    expect(s.lease_until).toBeNull();
  });

  it("partially collected period → pulls only the remainder with the correct split", async () => {
    chainState.amountPulledInPeriod = 3_000_000n;
    mockOk("SIG_PARTIAL", PERIOD_START);
    const run = await runDueCharges(opts(T0));
    expect(run.results[0].status).toBe("success");
    expect(chainMock.sendSplitCharge).toHaveBeenLastCalledWith(expect.objectContaining({ periodAmount: AMOUNT, alreadyPulled: 3_000_000n }));
    const pays = await readPayments();
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ status: "success", amount: "7000000", fee: "99000", merchant_amount: "6901000" });
    const s = await readSub();
    expect(String(s.total_paid)).toBe("7000000");
  });

  it("leases prevent concurrent workers from double charging", async () => {
    await db(`UPDATE subscriptions SET lease_until = $1 WHERE id = 'sub_1'`, [T0 + 300]);
    mockOk("SIG_NEVER", PERIOD_START);
    const run = await runDueCharges(opts(T0 + 10));
    expect(run.processed).toBe(0);
    const busy = await chargeSubscriptionNow("sub_1", opts(T0 + 10));
    expect(busy.status).toBe("busy");
    expect(chainMock.sendSplitCharge).not.toHaveBeenCalled();
    expect(await releaseExpiredLeases(T0 + 299)).toBe(0);
    expect(await releaseExpiredLeases(T0 + 301)).toBe(1);
    const ok = await chargeSubscriptionNow("sub_1", opts(T0 + 302));
    expect(ok.status).toBe("success");
    expect(chainMock.sendSplitCharge).toHaveBeenCalledTimes(1);
  });

  it("a subscription paused with its plan is not charged", async () => {
    await db(`UPDATE plans SET active = false WHERE id = 'pl_1'`);
    mockOk("SIG_NEVER", PERIOD_START);
    const run = await runDueCharges(opts(T0));
    expect(run.processed).toBe(0);
    const direct = await chargeSubscriptionNow("sub_1", opts(T0));
    expect(direct).toMatchObject({ status: "skipped", reason: "plan_paused" });
    expect(chainMock.sendSplitCharge).not.toHaveBeenCalled();
    expect(await readPayments()).toHaveLength(0);
  });

  it("a subscription cancelled on-chain is mirrored as canceled and never charged", async () => {
    chainState.expiresAtTs = T0 + 500;
    const run = await runDueCharges(opts(T0));
    expect(run.results[0]).toMatchObject({ status: "skipped", reason: "canceled" });
    const s = await readSub();
    expect(s.status).toBe("canceled");
    expect(Number(s.canceled_at)).toBe(T0);
    expect(Number(s.next_charge_ts)).toBe(T0 + 500);
    expect(chainMock.sendSplitCharge).not.toHaveBeenCalled();
    expect(deliveries.map((d) => d.event)).toEqual(["subscription.canceled"]);
  });

  it("a missing on-chain subscription (closed account) is marked canceled", async () => {
    chainState.exists = false;
    const run = await runDueCharges(opts(T0));
    expect(run.results[0]).toMatchObject({ status: "skipped", reason: "canceled" });
    expect((await readSub()).status).toBe("canceled");
    expect(chainMock.sendSplitCharge).not.toHaveBeenCalled();
  });

  it("confirmation timeout keeps the payment pending and retries in 60s without counting a failure", async () => {
    chainMock.sendSplitCharge.mockResolvedValue({ ok: false, failureKind: "timeout", txSig: "SIG_PENDING", error: "Transaction confirmation timed out" });
    const run = await runDueCharges(opts(T0));
    expect(run.results[0]).toMatchObject({ status: "failed", reason: "timeout", nextChargeTs: T0 + 60 });
    const pays = await readPayments();
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ status: "pending", tx_sig: "SIG_PENDING", failure_reason: "confirmation_timeout" });
    const s = await readSub();
    expect(s.status).toBe("active");
    expect(Number(s.dunning_attempts)).toBe(0);
    expect(Number(s.next_charge_ts)).toBe(T0 + 60);
    expect(deliveries).toHaveLength(0);
    // 60 seconds later the on-chain state shows the tx actually landed → no double charge.
    chainState.amountPulledInPeriod = AMOUNT;
    chainState.currentPeriodStartTs = T0 - 5;
    const later = await runDueCharges(opts(T0 + 60));
    expect(later.results[0]).toMatchObject({ status: "skipped", reason: "already_collected" });
    expect(chainMock.sendSplitCharge).toHaveBeenCalledTimes(1);
  });

  it("processes multiple due subscriptions and leaves future ones untouched", async () => {
    await db(
      `INSERT INTO subscriptions (id, plan_id, merchant_id, subscriber_wallet, onchain_pubkey, status, next_charge_ts, total_paid, dunning_attempts, created_at, updated_at)
       VALUES ('sub_2', 'pl_1', 'mch_1', 'WALLET_2', 'PDA_2', 'active', $1, 0, 0, $1, $1), ('sub_3', 'pl_1', 'mch_1', 'WALLET_3', 'PDA_3', 'active', $2, 0, 0, $2, $2)`,
      [T0 - 10, T0 + 10_000],
    );
    chainMock.fetchSubscriptionState.mockImplementation(async (pda: string) => ({
      ...chainState,
      delegator: pda === "PDA_2" ? "WALLET_2" : pda === "PDA_3" ? "WALLET_3" : "SUBSCRIBER_WALLET",
    }));
    mockOk("SIG_MULTI", T0);
    const run = await runDueCharges(opts(T0));
    expect(run.processed).toBe(2);
    expect(run.results.map((r) => r.subscriptionId).sort()).toEqual(["sub_1", "sub_2"]);
    const s3 = (await db<SubscriptionRow>(`SELECT * FROM subscriptions WHERE id = 'sub_3'`)).rows[0];
    expect(Number(s3.next_charge_ts)).toBe(T0 + 10_000);
    expect(s3.lease_until).toBeNull();
  });
});

describe("pending charge reconciliation (worker-side, no Helius)", () => {
  it("drops a pending payment whose transaction never landed and queues the retry", async () => {
    const { reconcilePendingPayments } = await import("@/lib/indexer");
    await db(`UPDATE subscriptions SET next_charge_ts = $1 WHERE id = 'sub_1'`, [T0 - 100]);
    await db(
      `INSERT INTO payments (id, subscription_id, merchant_id, plan_id, amount, fee, merchant_amount, status, tx_sig, source, attempt, created_at, updated_at)
       VALUES ('pay_ghost', 'sub_1', 'mch_1', 'pl_1', $1, $2, $3, 'pending', $4, 'recurring', 1, $5, $5)`,
      [AMOUNT.toString(), FEE.toString(), MERCHANT.toString(), "5".repeat(88), T0 - 1200],
    );
    // Younger than dropAfterSecs → left pending (it may still confirm).
    const early = await reconcilePendingPayments({ now: T0 - 700, minAgeSecs: 15, dropAfterSecs: 600 });
    expect(early.checked).toBe(1);
    expect(early.dropped).toBe(0);
    expect((await db<{ status: string }>(`SELECT status FROM payments WHERE id = 'pay_ghost'`)).rows[0].status).toBe("pending");

    // Older than dropAfterSecs and not found on-chain → failed with tx_not_found, retry queued.
    const late = await reconcilePendingPayments({ now: T0, minAgeSecs: 15, dropAfterSecs: 600 });
    expect(late.checked).toBe(1);
    expect(late.dropped).toBe(1);
    const pay = (await db<{ status: string; failure_reason: string }>(`SELECT status, failure_reason FROM payments WHERE id = 'pay_ghost'`)).rows[0];
    expect(pay.status).toBe("failed");
    expect(pay.failure_reason).toBe("tx_not_found");
    const s = await readSub();
    expect(Number(s.next_charge_ts)).toBeLessThanOrEqual(T0 - 100);
    expect(s.lease_until).toBeNull();
  });
});

// keep tree-shaken exports referenced (documents payload builders used above)
void serializeMerchant;
void serializePayment;
void serializeSubscription;
