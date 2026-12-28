import { INTERVALS, isIntervalKey, type IntervalKey } from "@recurla/shared";
import { big, db } from "@/lib/db";
import { appUrl, feeWallet, mintForToken } from "@/lib/config";
import { newId } from "@/lib/ids";
import { fetchPlanState } from "@/lib/solana/charge";
import { planPdaOf } from "@/lib/solana/core";
import { getRelayerSigner } from "@/lib/solana/relayer";
import type { MerchantRow, PlanRow } from "@/lib/types";

export interface PlanInput {
  name: string;
  description?: string;
  amount: string; // base units as decimal string
  interval: IntervalKey;
  token: "USDC" | "USDT";
  trialDays?: number;
}

export function validatePlanInput(input: Partial<PlanInput>): { ok: true; value: Required<PlanInput> } | { ok: false; message: string } {
  const name = String(input.name ?? "").trim();
  if (name.length < 1 || name.length > 80) return { ok: false, message: "Plan name must be 1-80 characters" };
  const description = String(input.description ?? "").trim().slice(0, 500);
  let amount: bigint;
  try {
    amount = BigInt(String(input.amount ?? ""));
  } catch {
    return { ok: false, message: "Amount must be an integer in base units" };
  }
  if (amount < 1_000n) return { ok: false, message: "Minimum plan amount is 0.001 (1000 base units)" };
  if (amount > 10n ** 15n) return { ok: false, message: "Amount too large" };
  if (!isIntervalKey(input.interval)) return { ok: false, message: "interval must be daily|weekly|monthly|yearly" };
  const token = input.token === "USDT" ? "USDT" : input.token === "USDC" ? "USDC" : null;
  if (!token) return { ok: false, message: "token must be USDC or USDT" };
  const trialDays = Number(input.trialDays ?? 0);
  if (!Number.isFinite(trialDays) || trialDays < 0 || trialDays > 365) return { ok: false, message: "trialDays must be 0-365" };
  return { ok: true, value: { name, description, amount: amount.toString(), interval: input.interval as IntervalKey, token, trialDays: Math.floor(trialDays) } };
}

export function planMetadataUri(): string {
  return `${appUrl()}/docs#plans`.slice(0, 128);
}

/**
 * Step 1 of plan creation: allocates the next on-chain plan id for the merchant
 * and returns everything the merchant wallet needs to sign `create_plan`.
 */
export async function preparePlanCreation(merchant: MerchantRow, input: PlanInput) {
  const wallet = merchant.wallet;
  if (!wallet) throw new Error("Link a wallet to your account before creating on-chain plans");
  const payoutWallet = merchant.payout_wallet || wallet;
  if (payoutWallet === "11111111111111111111111111111111") throw new Error("Invalid payout wallet");
  const fee = feeWallet();
  if (payoutWallet === fee) throw new Error("Payout wallet must be different from the platform fee wallet");
  const relayer = await getRelayerSigner();
  const def = INTERVALS[input.interval];
  const mint = mintForToken(input.token);

  // Allocate the next plan id that is free both in the DB and on-chain.
  const maxRes = await db<{ max: unknown }>(`SELECT COALESCE(MAX(onchain_plan_id), 0) AS max FROM plans WHERE merchant_id = $1`, [merchant.id]);
  let candidate = big(maxRes.rows[0]?.max ?? 0) + 1n;
  let pda = "";
  for (let i = 0; i < 20; i++) {
    const derived = await planPdaOf(wallet, candidate);
    const onchain = await fetchPlanState(derived).catch(() => ({ exists: false }));
    if (!onchain.exists) {
      pda = derived;
      break;
    }
    candidate += 1n;
  }
  if (!pda) throw new Error("Could not allocate an on-chain plan id");

  return {
    onchainPlanId: candidate.toString(),
    planPda: pda,
    merchantWallet: wallet,
    payoutWallet,
    feeWallet: fee,
    mint,
    token: input.token,
    amount: input.amount,
    periodHours: def.periodHours,
    intervalSecs: def.seconds,
    destinations: [payoutWallet, fee],
    pullers: [relayer.address],
    metadataUri: planMetadataUri(),
  };
}

/**
 * Step 2: verifies the merchant's signed `create_plan` transaction landed with
 * exactly the terms Recurla expects, then stores the plan.
 */
export async function confirmPlanCreation(merchant: MerchantRow, input: PlanInput & { onchainPlanId: string; txSig?: string }) {
  if (!merchant.wallet) throw new Error("No wallet linked");
  const payoutWallet = merchant.payout_wallet || merchant.wallet;
  const relayer = await getRelayerSigner();
  const fee = feeWallet();
  const def = INTERVALS[input.interval];
  const mint = mintForToken(input.token);
  const planId = BigInt(input.onchainPlanId);
  const planPda = await planPdaOf(merchant.wallet, planId);
  const onchain = await fetchPlanState(planPda);
  if (!onchain.exists) throw new Error("On-chain plan not found — the transaction may still be confirming");
  const expectedAmount = BigInt(input.amount);
  if (onchain.owner !== merchant.wallet) throw new Error("On-chain plan owner does not match your wallet");
  if (onchain.status !== 1) throw new Error("On-chain plan is not active");
  if (onchain.mint !== mint) throw new Error("On-chain plan mint mismatch");
  if (onchain.amount !== expectedAmount) throw new Error("On-chain plan amount mismatch");
  if (onchain.periodHours !== BigInt(def.periodHours)) throw new Error("On-chain plan period mismatch");
  if (!onchain.destinations?.includes(payoutWallet) || !onchain.destinations?.includes(fee)) {
    throw new Error("On-chain plan destinations mismatch (expected payout wallet + platform fee wallet)");
  }
  if (!onchain.pullers?.includes(relayer.address)) throw new Error("On-chain plan pullers mismatch (Recurla relayer missing)");

  // Idempotent: a retried confirm returns the existing plan.
  const existing = await getPlanByOnchainId(merchant.id, planId);
  if (existing) return existing;

  const now = Math.floor(Date.now() / 1000);
  const id = newId("pl");
  const trialSecs = Math.round((input.trialDays ?? 0) * 86_400);
  try {
    await db(
      `INSERT INTO plans (id, merchant_id, name, description, mint, amount, interval_secs, period_hours, trial_secs, active,
                          onchain_plan_id, onchain_pubkey, onchain_created_at, owner_wallet, payout_wallet, fee_wallet, metadata_uri, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,$11,$12,$13,$14,$15,$16,$17,$17)`,
      [
        id,
        merchant.id,
        input.name,
        input.description,
        mint,
        expectedAmount.toString(),
        def.seconds,
        def.periodHours,
        trialSecs,
        planId.toString(),
        String(planPda),
        (onchain.createdAt ?? 0n).toString(),
        merchant.wallet,
        payoutWallet,
        fee,
        planMetadataUri(),
        now,
      ],
    );
  } catch (e) {
    const again = await getPlanByOnchainId(merchant.id, planId);
    if (again) return again;
    throw e;
  }
  return (await getPlanById(id))!;
}

export async function getPlanById(id: string): Promise<PlanRow | null> {
  const res = await db<PlanRow>(`SELECT * FROM plans WHERE id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function getPlanByOnchainId(merchantId: string, onchainPlanId: bigint): Promise<PlanRow | null> {
  const res = await db<PlanRow>(`SELECT * FROM plans WHERE merchant_id = $1 AND onchain_plan_id = $2`, [merchantId, onchainPlanId.toString()]);
  return res.rows[0] ?? null;
}

export type PlanWithStats = PlanRow & { active_subscribers: unknown; mrr: unknown; total_collected: unknown };

export async function listPlans(merchantId: string): Promise<PlanWithStats[]> {
  const res = await db<PlanWithStats>(
    `SELECT p.*,
            (SELECT COUNT(*) FROM subscriptions s WHERE s.plan_id = p.id AND s.status IN ('active','trialing','past_due')) AS active_subscribers,
            (SELECT COALESCE(SUM(s.total_paid),0) FROM subscriptions s WHERE s.plan_id = p.id) AS total_collected,
            (SELECT COUNT(*) * p.amount FROM subscriptions s WHERE s.plan_id = p.id AND s.status IN ('active','past_due')) AS mrr
     FROM plans p WHERE p.merchant_id = $1 ORDER BY p.created_at DESC`,
    [merchantId],
  );
  return res.rows;
}

export async function updatePlan(merchantId: string, planId: string, patch: { name?: string; description?: string; active?: boolean }): Promise<PlanRow | null> {
  const plan = await getPlanById(planId);
  if (!plan || plan.merchant_id !== merchantId) return null;
  const name = patch.name !== undefined ? patch.name.trim() : plan.name;
  if (name.length < 1 || name.length > 80) throw new Error("Plan name must be 1-80 characters");
  const description = patch.description !== undefined ? patch.description.trim().slice(0, 500) : plan.description;
  const active = patch.active !== undefined ? Boolean(patch.active) : plan.active;
  const now = Math.floor(Date.now() / 1000);
  await db(`UPDATE plans SET name = $2, description = $3, active = $4, updated_at = $5 WHERE id = $1 AND merchant_id = $6`, [
    planId,
    name,
    description,
    active,
    now,
    merchantId,
  ]);
  return getPlanById(planId);
}

