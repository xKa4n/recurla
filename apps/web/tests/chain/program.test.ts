/**
 * Real-program integration test: Solana Subscriptions Delegation Program.
 * Runs against SOLANA_RPC_URL (default local validator with the program cloned
 * from devnet; set it to devnet + funded keys for the live devnet run).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  airdrop,
  base58Secret,
  keyFromSecret,
  cancelOnChain,
  createPlanOnChain,
  createTestMint,
  getOrCreateAta,
  mintTestTokens,
  newKey,
  readSubscription,
  RPC_URL,
  subscribeOnChain,
  tokenBalance,
  type TestKey,
} from "../helpers/chain";
import { sendSplitCharge } from "@/lib/solana/charge";
import { resetRelayer } from "@/lib/solana/relayer";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { address } from "@solana/kit";

const LOCAL = !/devnet|mainnet/.test(RPC_URL);

async function pickKey(secretEnv: string, sol: number): Promise<TestKey> {
  if (process.env[secretEnv]) return keyFromSecret(process.env[secretEnv]!);
  const k = await newKey();
  if (LOCAL) await airdrop(k.address, sol);
  return k;
}

let relayer: TestKey;
let merchant: TestKey;
let feeWallet: TestKey;
let subscriber: TestKey;
let poorSubscriber: TestKey;
let mint: string;
let planPda: string;
let subscriptionPda: string;
let merchantAta: string;
let feeAta: string;
let subscriberAta: string;

const AMOUNT = 10_000_000n; // 10 USDC
// Unique per run so the test can be repeated against the same devnet wallets.
const PLAN_ID = BigInt(Date.now());
const MERCHANT_SHARE = 9_901_000n; // 99.01%
const FEE = 99_000n; // 0.99%

beforeAll(async () => {
  relayer = await pickKey("E2E_RELAYER_SECRET", 20);
  merchant = await pickKey("E2E_MERCHANT_SECRET", 5);
  feeWallet = await pickKey("E2E_FEE_SECRET", 1);
  subscriber = await pickKey("E2E_SUBSCRIBER_SECRET", 5);
  poorSubscriber = await pickKey("E2E_SUBSCRIBER2_SECRET", 5);

  process.env.SOLANA_RPC_URL = RPC_URL;
  process.env.RELAYER_SECRET_KEY = base58Secret(relayer);
  resetRelayer();

  mint = await createTestMint(relayer);
  merchantAta = await getOrCreateAta(relayer, merchant.address, mint);
  feeAta = await getOrCreateAta(relayer, feeWallet.address, mint);

  const created = await createPlanOnChain({
    merchant,
    relayer: relayer.signer,
    feeWallet: feeWallet.address,
    mint,
    planId: PLAN_ID,
    amount: AMOUNT,
    periodHours: 720n,
  });
  planPda = created.planPda;

  const sub = await subscribeOnChain({
    subscriber,
    payer: relayer.signer,
    planPda,
    merchantWallet: merchant.address,
    mint,
    planId: PLAN_ID,
    amount: AMOUNT,
    periodHours: 720n,
    initAuthorityInSameTx: true, // fresh wallet: ATA + SubscriptionAuthority + Subscribe in one tx
  });
  subscriptionPda = sub.subscriptionPda;
  subscriberAta = sub.userAta;
  await mintTestTokens(relayer, mint, subscriber.address, 100_000_000n); // 100 USDC
});

describe("Solana Subscriptions program — Recurla split charge", () => {
  it("charges the first period: 99.01% merchant, 0.99% platform, atomically", async () => {
    expect(await tokenBalance(subscriberAta)).toBe(100_000_000n);
    expect(await tokenBalance(merchantAta)).toBe(0n);
    expect(await tokenBalance(feeAta)).toBe(0n);

    const res = await sendSplitCharge({
      planPda,
      subscriptionPda,
      subscriberWallet: subscriber.address,
      merchantWallet: merchant.address,
      feeWallet: feeWallet.address,
      mint,
      periodAmount: AMOUNT,
      alreadyPulled: 0n,
    });

    expect(res.ok).toBe(true);
    expect(res.txSig).toBeTruthy();
    expect(await tokenBalance(subscriberAta)).toBe(90_000_000n);
    expect(await tokenBalance(merchantAta)).toBe(MERCHANT_SHARE);
    expect(await tokenBalance(feeAta)).toBe(FEE);

    // The two legs add up to exactly the plan amount.
    expect(MERCHANT_SHARE + FEE).toBe(AMOUNT);

    const chainSub = await readSubscription(subscriptionPda);
    expect(chainSub.exists).toBe(true);
    if (chainSub.exists) {
      expect(chainSub.data.amountPulledInPeriod).toBe(AMOUNT);
      expect(Number(chainSub.data.currentPeriodStartTs)).toBe(res.periodStart);
      expect(Number(chainSub.data.expiresAtTs)).toBe(0);
    }
    expect(res.periodEnd! - res.periodStart!).toBe(720 * 3600);
  });

  it("refuses a second charge in the same period (on-chain period limit) and moves no funds", async () => {
    const res = await sendSplitCharge({
      planPda,
      subscriptionPda,
      subscriberWallet: subscriber.address,
      merchantWallet: merchant.address,
      feeWallet: feeWallet.address,
      mint,
      periodAmount: AMOUNT,
      alreadyPulled: 0n,
    });
    expect(res.ok).toBe(false);
    expect(await tokenBalance(subscriberAta)).toBe(90_000_000n);
    expect(await tokenBalance(merchantAta)).toBe(MERCHANT_SHARE);
    expect(await tokenBalance(feeAta)).toBe(FEE);
  });

  it("fails cleanly with insufficient_funds when the subscriber has no tokens", async () => {
    const poorSub = await subscribeOnChain({
      subscriber: poorSubscriber,
      payer: relayer.signer,
      planPda,
      merchantWallet: merchant.address,
      mint,
      planId: PLAN_ID,
      amount: AMOUNT,
      periodHours: 720n,
      initAuthorityInSameTx: true,
    });

    const res = await sendSplitCharge({
      planPda,
      subscriptionPda: poorSub.subscriptionPda,
      subscriberWallet: poorSubscriber.address,
      merchantWallet: merchant.address,
      feeWallet: feeWallet.address,
      mint,
      periodAmount: AMOUNT,
      alreadyPulled: 0n,
    });
    expect(res.ok).toBe(false);
    expect(res.failureKind).toBe("insufficient_funds");
    // No funds moved anywhere.
    expect(await tokenBalance(merchantAta)).toBe(MERCHANT_SHARE);
    expect(await tokenBalance(feeAta)).toBe(FEE);
  });

  it("lets the subscriber cancel on-chain (sets expiry to end of the paid period)", async () => {
    const sig = await cancelOnChain(subscriber.signer, planPda);
    expect(sig).toBeTruthy();
    const chainSub = await readSubscription(subscriptionPda);
    expect(chainSub.exists).toBe(true);
    if (chainSub.exists) {
      const expires = Number(chainSub.data.expiresAtTs);
      expect(expires).toBe(Number(chainSub.data.currentPeriodStartTs) + 720 * 3600);
    }
  });
});

// helper used to silence unused import warnings in environments without the derived ATA
void findAssociatedTokenPda;
void TOKEN_PROGRAM_ADDRESS;
void address;
