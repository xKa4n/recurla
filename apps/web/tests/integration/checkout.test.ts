/**
 * End-to-end flow through the backend libraries against the REAL Solana
 * Subscriptions program and a real (embedded) Postgres:
 *   plan creation → subscriber signs on-chain → checkout confirm → first charge
 *   → 99.01% / 0.99% split → webhooks (HMAC) → idempotent confirm → insufficient
 *   funds + dunning schedule → portal cancel → merchant cancel.
 *
 * Default: local validator with the program cloned from devnet (free SOL).
 * Devnet: provide E2E_RELAYER_SECRET, E2E_MERCHANT_SECRET, E2E_FEE_SECRET,
 * E2E_SUBSCRIBER_SECRET, E2E_SUBSCRIBER2_SECRET, E2E_MINT (funded wallets) and
 * SOLANA_RPC_URL=https://api.devnet.solana.com.
 */
import "../helpers/env";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import { generateKeyPairSigner } from "@solana/kit";
import { base58Secret, cancelOnChain, createPlanOnChain, getOrCreateAta, keyFromSecret, mintTestTokens, newKey, RPC_URL, subscribeOnChain, tokenBalance, type TestKey } from "../helpers/chain";
import { airdrop } from "../helpers/chain";
import { IS_LOCAL } from "../helpers/env";
import { db, ensureDb } from "@/lib/db";
import { resetRelayer } from "@/lib/solana/relayer";
import { createWalletMerchant, updateMerchant } from "@/lib/merchants";
import { confirmPlanCreation, getPlanById, preparePlanCreation, validatePlanInput } from "@/lib/plans";
import { confirmCheckoutSubscription, confirmPortalCancel, getSubscriptionView, listSubscriptions, cancelSubscriptionByMerchant } from "@/lib/subscriptions";
import { chargeSubscriptionNow } from "@/lib/charges";
import { listPayments, merchantDashboard } from "@/lib/payments";
import { verifyWebhookSignature } from "@/lib/webhooks";
import { walletOnchainInitIds, type InitIds } from "./_init";
import { DUNNING_RETRY_1_SECS } from "@recurla/shared";
import { INTERVALS } from "@recurla/shared";

interface Captured {
  event: string;
  body: string;
  signature: string;
  parsed: { id: string; event: string; data: Record<string, unknown> };
}

let server: http.Server;
let hookUrl = "";
const captured: Captured[] = [];
let hookSecret = "";

async function startHookServer() {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      try {
        captured.push({
          event: String(req.headers["x-recurla-event"] ?? ""),
          body,
          signature: String(req.headers["x-recurla-signature"] ?? ""),
          parsed: JSON.parse(body),
        });
      } catch {
        /* ignore */
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("hook server failed");
  hookUrl = `http://127.0.0.1:${addr.port}/hook`;
}

async function pickKey(secretEnv: string, sol: number): Promise<TestKey> {
  if (process.env[secretEnv]) return keyFromSecret(process.env[secretEnv]!);
  const k = await newKey();
  if (IS_LOCAL) await airdrop(k.address, sol);
  return k;
}

let relayer: TestKey;
let merchant: TestKey;
let feeWallet: TestKey;
let subscriber: TestKey;
let poorSubscriber: TestKey;
let mint: string;
let merchantAta: string;
let feeAta: string;
let subscriberAta: string;

const AMOUNT = 10_000_000n; // 10 USDC / month
const FEE = 99_000n;
const MERCHANT_SHARE = 9_901_000n;

describe("checkout → first charge → webhooks → cancel (real program)", () => {
  beforeAll(async () => {
    await ensureDb();
    await startHookServer();
    relayer = await pickKey("E2E_RELAYER_SECRET", 20);
    merchant = await pickKey("E2E_MERCHANT_SECRET", 5);
    feeWallet = await pickKey("E2E_FEE_SECRET", 1);
    subscriber = await pickKey("E2E_SUBSCRIBER_SECRET", 5);
    poorSubscriber = await pickKey("E2E_SUBSCRIBER2_SECRET", 5);

    process.env.SOLANA_RPC_URL = RPC_URL;
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL = RPC_URL;
    process.env.RELAYER_SECRET_KEY = base58Secret(relayer);
    process.env.NEXT_PUBLIC_FEE_WALLET = feeWallet.address;
    resetRelayer();

    if (process.env.E2E_MINT) {
      mint = process.env.E2E_MINT;
    } else {
      const { createTestMint } = await import("../helpers/chain");
      mint = await createTestMint(relayer);
    }
    process.env.NEXT_PUBLIC_USDC_MINT = mint;
    process.env.NEXT_PUBLIC_USDT_MINT = mint;

    merchantAta = await getOrCreateAta(relayer, merchant.address, mint);
    feeAta = await getOrCreateAta(relayer, feeWallet.address, mint);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("registers the merchant, publishes a plan on-chain and verifies its terms", async () => {
    let m = await createWalletMerchant(merchant.address);
    m = (await updateMerchant(m.id, { name: "Test Game Studio", email: "billing@test.studio", payoutWallet: merchant.address }))!;
    expect(m.wallet).toBe(merchant.address);

    // Register a webhook endpoint (local HTTP server) — signed deliveries are asserted below.
    hookSecret = "whsec_integration_test";
    await db(
      `INSERT INTO webhooks (id, merchant_id, url, secret, active, created_at, updated_at) VALUES ('whk_test', $1, $2, $3, true, 1, 1)`,
      [m.id, hookUrl, hookSecret],
    );

    const validated = validatePlanInput({ name: "Pro Membership", description: "VIP pass", amount: AMOUNT.toString(), interval: "monthly", token: "USDC", trialDays: 0 });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    const prep = await preparePlanCreation(m, validated.value);
    expect(prep.destinations).toEqual([merchant.address, feeWallet.address]);
    expect(prep.pullers).toEqual([relayer.address]);
    expect(prep.periodHours).toBe(INTERVALS.monthly.periodHours);
    expect(prep.mint).toBe(mint);

    const onchain = await createPlanOnChain({
      merchant,
      relayer: relayer.signer,
      feeWallet: feeWallet.address,
      mint,
      planId: BigInt(prep.onchainPlanId),
      amount: AMOUNT,
      periodHours: BigInt(prep.periodHours),
    });
    expect(onchain.planPda).toBe(prep.planPda);

    const plan = await confirmPlanCreation(m, { ...validated.value, onchainPlanId: prep.onchainPlanId, txSig: onchain.sig });
    expect(plan.id).toMatch(/^pl_/);
    expect(plan.onchain_pubkey).toBe(prep.planPda);
    expect(plan.owner_wallet).toBe(merchant.address);
    expect(plan.payout_wallet).toBe(merchant.address);
    expect(plan.fee_wallet).toBe(feeWallet.address);
    expect(BigInt(plan.onchain_created_at)).toBeGreaterThan(0);

    // Idempotent confirm returns the same plan.
    const again = await confirmPlanCreation(m, { ...validated.value, onchainPlanId: prep.onchainPlanId });
    expect(again.id).toBe(plan.id);
  });

  it("subscriber signs one transaction on-chain (ATA + SubscriptionAuthority + subscribe)", async () => {
    const plan = (await db<{ id: string; onchain_pubkey: string; onchain_plan_id: string }>(`SELECT id, onchain_pubkey, onchain_plan_id FROM plans LIMIT 1`)).rows[0];
    const sub = await subscribeOnChain({
      subscriber,
      payer: relayer.signer,
      planPda: plan.onchain_pubkey,
      merchantWallet: merchant.address,
      mint,
      planId: BigInt(plan.onchain_plan_id),
      amount: AMOUNT,
      periodHours: BigInt(INTERVALS.monthly.periodHours),
      initAuthorityInSameTx: true,
    });
    subscriberAta = sub.userAta;
    await mintTestTokens(relayer, mint, subscriber.address, 100_000_000n); // 100 USDC
    const ids: InitIds = await walletOnchainInitIds(subscriber.address, mint);
    expect(ids.authorityExists).toBe(true);
    expect(typeof ids.initId).toBe("number");
    expect(sub.subscriptionPda).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  });

  let firstTxSig = "";
  // Balances are compared as deltas so the suite can be re-run against the same devnet wallets.
  let subBefore = 0n;
  let subAfterCharge = 0n;
  let merchantBefore = 0n;
  let merchantAfterCharge = 0n;
  let feeBefore = 0n;
  let feeAfterCharge = 0n;
  it("confirming checkout registers the subscriber and collects the first payment: 99.01% / 0.99%", async () => {
    const plan = (await db<{ id: string }>(`SELECT id FROM plans LIMIT 1`)).rows[0];
    const now = Math.floor(Date.now() / 1000);
    subBefore = await tokenBalance(subscriberAta);
    merchantBefore = await tokenBalance(merchantAta);
    feeBefore = await tokenBalance(feeAta);
    const res = await confirmCheckoutSubscription(plan.id, subscriber.address, { now });
    expect(res.created).toBe(true);
    expect(res.subscription.status).toBe("active");
    expect(res.charge?.status).toBe("success");
    expect(res.payment?.status).toBe("success");
    expect(res.payment?.amount).toBe(AMOUNT.toString());
    expect(res.payment?.fee).toBe(FEE.toString());
    expect(res.payment?.merchantAmount).toBe(MERCHANT_SHARE.toString());
    expect(res.payment?.txSig).toBeTruthy();
    firstTxSig = res.payment!.txSig!;

    // On-chain balances moved exactly as the brief requires (deltas of this charge).
    expect(await tokenBalance(subscriberAta)).toBe(subBefore - AMOUNT);
    expect(await tokenBalance(merchantAta)).toBe(merchantBefore + MERCHANT_SHARE);
    expect(await tokenBalance(feeAta)).toBe(feeBefore + FEE);
    subAfterCharge = subBefore - AMOUNT;
    merchantAfterCharge = merchantBefore + MERCHANT_SHARE;
    feeAfterCharge = feeBefore + FEE;

    // Subscription bookkeeping.
    const sub = await getSubscriptionView(res.subscription.id);
    expect(sub?.status).toBe("active");
    expect(sub?.total_paid).toBe(AMOUNT.toString());
    expect(Number(sub?.next_charge_ts)).toBeGreaterThan(now + 2_500_000); // ~30 days ahead
    expect(sub?.activated_at).not.toBeNull();
    expect(sub?.dunning_attempts).toBe(0);

    // subscription.created + payment.succeeded webhooks were delivered and correctly signed.
    const events = captured.map((c) => c.event);
    expect(events).toContain("subscription.created");
    expect(events).toContain("payment.succeeded");
    for (const c of captured) {
      expect(c.signature).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
      expect(verifyWebhookSignature(hookSecret, c.body, c.signature)).toBe(true);
    }
    const paid = captured.find((c) => c.event === "payment.succeeded")!;
    const paidData = paid.parsed.data as { payment: { amount: string; fee: string; merchantAmount: string; txSig: string }; subscription: { status: string }; plan: { id: string } };
    expect(paidData.payment.txSig).toBe(firstTxSig);
    expect(paidData.payment.fee).toBe(FEE.toString());
    expect(paidData.subscription.status).toBe("active");
  });

  it("is idempotent: confirming again does not charge twice", async () => {
    const plan = (await db<{ id: string }>(`SELECT id FROM plans LIMIT 1`)).rows[0];
    const before = captured.length;
    const res = await confirmCheckoutSubscription(plan.id, subscriber.address);
    expect(res.created).toBe(false);
    expect(res.subscription.status).toBe("active");
    expect(await tokenBalance(subscriberAta)).toBe(subAfterCharge);
    expect(await tokenBalance(merchantAta)).toBe(merchantAfterCharge);
    expect(await tokenBalance(feeAta)).toBe(feeAfterCharge);
    const payments = await listPayments((await db<{ merchant_id: string }>(`SELECT merchant_id FROM plans LIMIT 1`)).rows[0].merchant_id);
    expect(payments.filter((p) => p.status === "success")).toHaveLength(1);
    // No new webhooks (nothing changed).
    expect(captured.length).toBe(before);
  });

  it("insufficient balance → payment.failed, no funds move, first dunning retry scheduled in 24h", async () => {
    const plan = (await db<{ id: string; onchain_pubkey: string; onchain_plan_id: string }>(`SELECT id, onchain_pubkey, onchain_plan_id FROM plans LIMIT 1`)).rows[0];
    await subscribeOnChain({
      subscriber: poorSubscriber,
      payer: relayer.signer,
      planPda: plan.onchain_pubkey,
      merchantWallet: merchant.address,
      mint,
      planId: BigInt(plan.onchain_plan_id),
      amount: AMOUNT,
      periodHours: BigInt(INTERVALS.monthly.periodHours),
      initAuthorityInSameTx: true,
    });
    const now = Math.floor(Date.now() / 1000) + 1000;
    const merchantBeforeFail = await tokenBalance(merchantAta);
    const feeBeforeFail = await tokenBalance(feeAta);
    const res = await confirmCheckoutSubscription(plan.id, poorSubscriber.address, { now });
    expect(res.created).toBe(true);
    expect(res.charge?.status).toBe("failed");
    expect(res.payment?.status).toBe("failed");
    expect(res.payment?.failureReason).toMatch(/insufficient/i);
    expect(res.payment?.txSig ?? null).toBeNull();
    const sub = await getSubscriptionView(res.subscription.id);
    expect(sub?.status).toBe("active"); // not past_due after the first failure
    expect(sub?.dunning_attempts).toBe(1);
    expect(Number(sub?.next_charge_ts)).toBe(now + DUNNING_RETRY_1_SECS);
    expect(sub?.total_paid).toBe("0");
    // Nobody received anything from the failed attempt.
    expect(await tokenBalance(merchantAta)).toBe(merchantBeforeFail);
    expect(await tokenBalance(feeAta)).toBe(feeBeforeFail);
    // payment.failed webhook delivered.
    const failed = captured.find((c) => c.event === "payment.failed");
    expect(failed).toBeTruthy();
    expect((failed!.parsed.data as { payment: { failureReason: string } }).payment.failureReason).toMatch(/insufficient/i);
  });

  it("portal: subscriber cancels on-chain; backend mirrors it and refuses further charges", async () => {
    const plan = (await db<{ id: string; onchain_pubkey: string }>(`SELECT id, onchain_pubkey FROM plans LIMIT 1`)).rows[0];
    const subRow = (await db<{ id: string }>(`SELECT id FROM subscriptions WHERE subscriber_wallet = $1`, [subscriber.address])).rows[0];
    await cancelOnChain(subscriber.signer, plan.onchain_pubkey);
    const view = await confirmPortalCancel(subscriber.address, subRow.id);
    expect(view.status).toBe("canceled");
    expect(view.canceled_at).not.toBeNull();
    expect(Number(view.next_charge_ts)).toBeGreaterThan(Math.floor(Date.now() / 1000)); // access until end of paid period
    const trail = captured.filter((c) => c.event === "subscription.canceled" && (c.parsed.data as { subscription: { id: string } }).subscription.id === subRow.id);
    expect(trail.length).toBe(1);

    const outcome = await chargeSubscriptionNow(subRow.id);
    expect(outcome.status).toBe("skipped");
    expect(outcome.reason).toBe("canceled");
    // Another wallet cannot cancel someone else's subscription.
    await expect(confirmPortalCancel(poorSubscriber.address, subRow.id)).rejects.toThrow(/belongs to another wallet/);
  });

  it("merchant can cancel from the dashboard; no further charge attempts are made", async () => {
    const plan = (await db<{ merchant_id: string }>(`SELECT merchant_id FROM plans LIMIT 1`)).rows[0];
    const subRow = (await db<{ id: string }>(`SELECT id FROM subscriptions WHERE subscriber_wallet = $1`, [poorSubscriber.address])).rows[0];
    const view = await cancelSubscriptionByMerchant(plan.merchant_id, subRow.id);
    expect(view.status).toBe("canceled");
    const outcome = await chargeSubscriptionNow(subRow.id);
    expect(outcome.status).toBe("skipped");
    expect(outcome.reason).toBe("canceled");
  });

  it("dashboard data reflects the real payments and subscriptions", async () => {
    const plan = (await db<{ merchant_id: string; id: string }>(`SELECT merchant_id, id FROM plans LIMIT 1`)).rows[0];
    const stats = await merchantDashboard(plan.merchant_id);
    expect(stats.currency).toBe("USDC");
    expect(stats.totalSubscribers).toBe(2);
    expect(stats.activeSubscribers).toBe(0); // both subscriptions were canceled above
    expect(stats.mrr).toBe("0");
    expect(stats.totalVolume).toBe(AMOUNT.toString());
    expect(stats.totalFees).toBe(FEE.toString());
    expect(stats.series).toHaveLength(30);
    expect(stats.series.at(-1)?.date).toBe(new Date().toISOString().slice(0, 10));
    expect(stats.recentPayments.length).toBeGreaterThanOrEqual(2);

    const subs = await listSubscriptions(plan.merchant_id, { status: "canceled" });
    expect(subs).toHaveLength(2);
    const plans = await getPlanById(plan.id);
    expect(plans?.active).toBe(true);
    void generateKeyPairSigner;
  });
});
