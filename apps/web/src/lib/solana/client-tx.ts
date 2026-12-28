/**
 * Browser-side transaction builders. Wallet adapters speak web3.js v1
 * transactions, while the official Subscriptions SDK builds @solana/kit
 * instructions — this module converts one to the other and assembles the
 * exact instructions each flow needs. The wallet always signs; Recurla never
 * sees a private key.
 */
import { PublicKey, Transaction, TransactionInstruction, type Connection } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import {
  getCancelSubscriptionOverlayInstructionAsync,
  getCreatePlanOverlayInstructionAsync,
  getInitSubscriptionAuthorityOverlayInstructionAsync,
  getRevokeSubscriptionOverlayInstruction,
  getSubscribeOverlayInstructionAsync,
  UNKNOWN_INIT_ID,
} from "@solana/subscriptions";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { address, type Instruction, type KeyPairSigner } from "@solana/kit";
import { dummySigner, roleFlags } from "./core";

export function kitIxToWeb3(ix: Instruction, signer?: string): TransactionInstruction {
  const accounts = (ix.accounts ?? []) as readonly { address: unknown; role: number }[];
  const keys = accounts.map((a) => {
    const flags = roleFlags(a.role);
    const addr = String(a.address);
    // The program IDL marks PDAs (plan, subscription, authority) as signers because
    // the program signs for them with invoke_signed. At the transaction level only
    // the connected wallet signs; web3.js refuses to serialize otherwise.
    const isSigner = signer ? flags.isSigner && addr === signer : flags.isSigner;
    return { pubkey: new PublicKey(addr), isSigner, isWritable: flags.isWritable };
  });
  return new TransactionInstruction({
    programId: new PublicKey(String(ix.programAddress)),
    keys,
    data: Buffer.from(ix.data ?? new Uint8Array()),
  });
}

/** Merchant creates (publishes) a subscription plan on-chain. Owner + fee payer = merchant wallet. */
export async function buildCreatePlanIx(input: {
  owner: string;
  mint: string;
  planId: string;
  amount: string;
  periodHours: number;
  destinations: string[];
  pullers: string[];
  metadataUri: string;
}): Promise<TransactionInstruction> {
  const ix = await getCreatePlanOverlayInstructionAsync({
    owner: dummySigner(input.owner),
    mint: address(input.mint),
    planId: BigInt(input.planId),
    amount: BigInt(input.amount),
    periodHours: BigInt(input.periodHours),
    endTs: 0n,
    destinations: input.destinations.map((d) => address(d)),
    pullers: input.pullers.map((p) => address(p)),
    metadataUri: input.metadataUri,
  });
  return kitIxToWeb3(ix, input.owner);
}

export interface SubscribeIxInput {
  wallet: string;
  merchantWallet: string;
  planId: string;
  mint: string;
  amount: string;
  periodHours: number;
  /** plan.terms.created_at read from chain (returned by /api/checkout/:id/prepare). */
  planCreatedAt: number;
  userAta: string;
  needsAta: boolean;
  authorityExists: boolean;
  authorityInitId: number | null;
  subscriptionAuthorityPda: string;
}

/**
 * Subscriber consent transaction:
 *   [create ATA idempotent] -> [init SubscriptionAuthority] -> [subscribe]
 * When the SubscriptionAuthority is initialized in the same transaction the
 * program expects the sentinel UNKNOWN_INIT_ID (same-slot check), so the
 * approval + subscription are atomic.
 */
export async function buildSubscribeIxs(input: SubscribeIxInput): Promise<TransactionInstruction[]> {
  const out: TransactionInstruction[] = [];
  const wallet = address(input.wallet);
  if (input.needsAta) {
    out.push(
      createAssociatedTokenAccountIdempotentInstruction(
        new PublicKey(input.wallet),
        new PublicKey(input.userAta),
        new PublicKey(input.wallet),
        new PublicKey(input.mint),
      ),
    );
  }
  let expectedInitId: bigint;
  if (!input.authorityExists) {
    const initIx = await getInitSubscriptionAuthorityOverlayInstructionAsync({
      owner: dummySigner(input.wallet),
      tokenMint: address(input.mint),
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
      userAta: address(input.userAta),
    });
    out.push(kitIxToWeb3(initIx, input.wallet));
    expectedInitId = UNKNOWN_INIT_ID;
  } else {
    expectedInitId = BigInt(input.authorityInitId ?? 0);
  }
  const subIx = await getSubscribeOverlayInstructionAsync({
    merchant: address(input.merchantWallet),
    planId: BigInt(input.planId),
    subscriber: dummySigner(input.wallet),
    tokenMint: address(input.mint),
    expectedAmount: BigInt(input.amount),
    expectedPeriodHours: BigInt(input.periodHours),
    expectedCreatedAt: BigInt(input.planCreatedAt),
    expectedSubscriptionAuthorityInitId: expectedInitId,
  });
  out.push(kitIxToWeb3(subIx, input.wallet));
  void wallet;
  return out;
}

/** Subscriber cancels: program sets expiry to the end of the current paid period. */
export async function buildCancelSubscriptionIx(input: { wallet: string; planPda: string }): Promise<TransactionInstruction> {
  const ix = await getCancelSubscriptionOverlayInstructionAsync({
    subscriber: dummySigner(input.wallet),
    planPda: address(input.planPda),
  });
  return kitIxToWeb3(ix, input.wallet);
}

/** Subscriber closes an expired, canceled subscription PDA and reclaims its rent. */
export async function buildRevokeSubscriptionIx(input: {
  wallet: string;
  planPda: string;
  subscriptionPda: string;
}): Promise<TransactionInstruction> {
  const ix = getRevokeSubscriptionOverlayInstruction({
    authority: dummySigner(input.wallet),
    planPda: address(input.planPda),
    subscriptionPda: address(input.subscriptionPda),
  });
  return kitIxToWeb3(ix, input.wallet);
}

/** A tiny adapter so kit overlay builders accept a wallet-adapter public key as signer. */
export type { KeyPairSigner };
