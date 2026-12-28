import {
  address,
  appendTransactionMessageInstructions,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
} from "@solana/kit";
import {
  fetchMaybePlan,
  fetchMaybeSubscriptionAuthority,
  fetchMaybeSubscriptionDelegation,
  getTransferSubscriptionOverlayInstructionAsync,
} from "@solana/subscriptions";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstructionAsync,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { computeSplitForPull, sleep } from "@recurla/shared";
import { getRelayerSigner, getRpc } from "./relayer";
import { withRpcRetry } from "./retry";

export interface PlanState {
  exists: boolean;
  owner?: string;
  status?: number;
  mint?: string;
  amount?: bigint;
  periodHours?: bigint;
  createdAt?: bigint;
  endTs?: bigint;
  destinations?: string[];
  pullers?: string[];
  metadataUri?: string;
}

export interface SubscriptionState {
  exists: boolean;
  delegator?: string;
  delegatee?: string;
  amount?: bigint;
  periodHours?: bigint;
  createdAt?: bigint;
  amountPulledInPeriod?: bigint;
  currentPeriodStartTs?: number;
  expiresAtTs?: number;
}

export async function fetchPlanState(planPda: string): Promise<PlanState> {
  const rpc = getRpc();
  const acc = await withRpcRetry(() => fetchMaybePlan(rpc, address(planPda)));
  if (!acc.exists) return { exists: false };
  const plan = acc.data;
  const d = plan.data;
  return {
    exists: true,
    owner: String(plan.owner),
    status: Number(plan.status),
    mint: String(d.mint),
    amount: BigInt(d.terms.amount),
    periodHours: BigInt(d.terms.periodHours),
    createdAt: BigInt(d.terms.createdAt),
    endTs: BigInt(d.endTs),
    destinations: d.destinations.map((x) => String(x)).filter((x) => x !== "11111111111111111111111111111111"),
    pullers: d.pullers.map((x) => String(x)).filter((x) => x !== "11111111111111111111111111111111"),
    metadataUri: String(d.metadataUri).replace(/\0+$/, ""),
  };
}

export async function fetchSubscriptionState(subscriptionPda: string): Promise<SubscriptionState> {
  const rpc = getRpc();
  const acc = await withRpcRetry(() => fetchMaybeSubscriptionDelegation(rpc, address(subscriptionPda)));
  if (!acc.exists) return { exists: false };
  const d = acc.data;
  return {
    exists: true,
    delegator: String(d.header.delegator),
    delegatee: String(d.header.delegatee),
    amount: BigInt(d.terms.amount),
    periodHours: BigInt(d.terms.periodHours),
    createdAt: BigInt(d.terms.createdAt),
    amountPulledInPeriod: BigInt(d.amountPulledInPeriod),
    currentPeriodStartTs: Number(d.currentPeriodStartTs),
    expiresAtTs: Number(d.expiresAtTs),
  };
}

export async function accountExists(addr: string): Promise<boolean> {
  const rpc = getRpc();
  const res = await withRpcRetry(() => rpc.getAccountInfo(address(addr), { encoding: "base64" }).send());
  return res.value !== null;
}

export async function fetchAuthorityState(wallet: string, mint: string): Promise<{ exists: boolean; initId: number | null }> {
  const rpc = getRpc();
  const { subscriptionAuthorityPdaOf } = await import("./core");
  const pda = await subscriptionAuthorityPdaOf(wallet, mint);
  const acc = await withRpcRetry(() => fetchMaybeSubscriptionAuthority(rpc, pda));
  if (!acc.exists) return { exists: false, initId: null };
  return { exists: true, initId: Number(acc.data.initId) };
}

export type FailureKind = "insufficient_funds" | "no_token_account" | "onchain_rejected" | "send_failed" | "timeout" | "unknown";

export interface ChargeResult {
  ok: boolean;
  txSig?: string;
  failureKind?: FailureKind;
  error?: string;
  /** On-chain period covered by this charge (read back from the subscription account). */
  periodStart?: number;
  periodEnd?: number;
  amountPulledInPeriod?: bigint;
}

export interface SplitChargeInput {
  planPda: string;
  subscriptionPda: string;
  subscriberWallet: string;
  merchantWallet: string;
  feeWallet: string;
  mint: string;
  /** Total plan amount for the billing period. */
  periodAmount: bigint;
  /** Amount already pulled in this on-chain period (0 for a normal charge). */
  alreadyPulled: bigint;
}

export function classifyChargeError(err: unknown): { kind: FailureKind; message: string } {
  const e = err as { message?: string; cause?: unknown; context?: { logs?: string[] } } | undefined;
  let text = "";
  try {
    text = [e?.message, JSON.stringify(err, (_k, v) => (typeof v === "bigint" ? v.toString() : v))].filter(Boolean).join(" ");
  } catch {
    text = String(err);
  }
  const logs = (e?.context?.logs ?? []).join("\n");
  const all = `${text}\n${logs}`;
  if (/insufficient funds/i.test(all)) return { kind: "insufficient_funds", message: "Subscriber has insufficient token balance" };
  if (/AccountNotInitialized|account not initialized|InvalidAccountData.*token/i.test(all)) {
    return { kind: "no_token_account", message: "Subscriber token account does not exist" };
  }
  if (/SubscriptionCancelled|0x1[0-9a-f]{3}\b/i.test(all) && /SubscriptionCancelled/.test(all)) {
    return { kind: "onchain_rejected", message: "Subscription is cancelled on-chain" };
  }
  return { kind: "send_failed", message: text.slice(0, 400) || "Transaction failed" };
}

async function waitForSignature(sig: string, timeoutMs = 60_000): Promise<"confirmed" | "failed" | "timeout"> {
  const rpc = getRpc();
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await rpc.getSignatureStatuses([sig as never], { searchTransactionHistory: true }).send();
      const st = res.value[0];
      if (st) {
        if (st.err) return "failed";
        if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") return "confirmed";
      }
    } catch {
      // transient RPC error — keep polling
    }
    await sleep(800);
  }
  return "timeout";
}

/**
 * Pulls one billing period from the subscriber in a single atomic transaction:
 *
 *   subscriber ATA --(transferSubscription)--> merchant ATA      merchant share (99.01%)
 *   subscriber ATA --(transferSubscription)--> platform fee ATA  platform fee    (0.99%)
 *
 * Both transfers are signed by the platform relayer (a whitelisted `puller` on
 * the plan) and can only credit the plan's whitelisted `destinations`. If the
 * subscriber cannot pay, the whole transaction fails and nothing moves.
 * Destination ATAs are created idempotently (rent paid by the relayer).
 */
export async function sendSplitCharge(input: SplitChargeInput): Promise<ChargeResult> {
  const { planPda, subscriptionPda, subscriberWallet, merchantWallet, feeWallet, mint, periodAmount, alreadyPulled } = input;

  const relayer = await getRelayerSigner();
  const rpc = getRpc();

  // What is still owed this period. For a fresh period (alreadyPulled = 0)
  // this is exactly the 99.01% / 0.99% split of the brief.
  const { pullAmount, fee: feePart, merchantAmount: merchantPart } = computeSplitForPull(periodAmount, alreadyPulled);
  if (pullAmount <= 0n) throw new Error("Nothing left to pull in this period");

  const [merchantAta] = await findAssociatedTokenPda({
    owner: address(merchantWallet),
    mint: address(mint),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  const [feeAta] = await findAssociatedTokenPda({
    owner: address(feeWallet),
    mint: address(mint),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  const sameAta = String(merchantAta) === String(feeAta);

  const ixs: Instruction[] = [];
  ixs.push(
    await getCreateAssociatedTokenIdempotentInstructionAsync({
      payer: relayer,
      ata: merchantAta,
      owner: address(merchantWallet),
      mint: address(mint),
    }),
  );
  if (feePart > 0n && !sameAta) {
    ixs.push(
      await getCreateAssociatedTokenIdempotentInstructionAsync({
        payer: relayer,
        ata: feeAta,
        owner: address(feeWallet),
        mint: address(mint),
      }),
    );
  }

  const base = {
    caller: relayer,
    delegator: address(subscriberWallet),
    planPda: address(planPda),
    subscriptionPda: address(subscriptionPda),
    tokenMint: address(mint),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  };
  if (merchantPart > 0n) {
    ixs.push(
      await getTransferSubscriptionOverlayInstructionAsync({
        ...base,
        receiverAta: merchantAta,
        amount: merchantPart,
      }),
    );
  }
  if (feePart > 0n) {
    ixs.push(
      await getTransferSubscriptionOverlayInstructionAsync({
        ...base,
        receiverAta: sameAta ? merchantAta : feeAta,
        amount: feePart,
      }),
    );
  }

  let sig: string;
  try {
    const { value: latestBlockhash } = await withRpcRetry(() => rpc.getLatestBlockhash({ commitment: "confirmed" }).send());
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(relayer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
      (m) => appendTransactionMessageInstructions(ixs, m),
    );
    const signed = await signTransactionMessageWithSigners(message);
    sig = getSignatureFromTransaction(signed);
    const wire = getBase64EncodedWireTransaction(signed);
    // Broadcasts are idempotent (same signed bytes), so retrying on 429 is safe.
    const blockhash = latestBlockhash.blockhash;
    await withRpcRetry(async () => {
      try {
        await rpc
          .sendTransaction(wire, { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 2n })
          .send();
      } catch (err) {
        // If a previous attempt actually landed, treat "already processed" as success.
        if (/already been processed|AlreadyProcessed/i.test(String(err))) return;
        void blockhash;
        throw err;
      }
    });
  } catch (e) {
    const c = classifyChargeError(e);
    return { ok: false, failureKind: c.kind, error: c.message };
  }

  const status = await waitForSignature(sig);
  if (status === "timeout") return { ok: false, txSig: sig, failureKind: "timeout", error: "Transaction confirmation timed out" };
  if (status === "failed") return { ok: false, txSig: sig, failureKind: "onchain_rejected", error: "Transaction failed on-chain" };

  // Read the authoritative period state back from the chain.
  let periodStart: number | undefined;
  let periodEnd: number | undefined;
  let pulled: bigint | undefined;
  try {
    const st = await fetchSubscriptionState(subscriptionPda);
    if (st.exists && st.currentPeriodStartTs !== undefined && st.periodHours !== undefined) {
      periodStart = st.currentPeriodStartTs;
      periodEnd = st.currentPeriodStartTs + Number(st.periodHours) * 3600;
      pulled = st.amountPulledInPeriod;
    }
  } catch {
    // The payment itself is confirmed; period info is best-effort and can be reconciled later.
  }

  return { ok: true, txSig: sig, periodStart, periodEnd, amountPulledInPeriod: pulled };
}
