/**
 * Isomorphic Solana helpers (no secret material). Used by the relayer/worker
 * and by browser transaction builders.
 */
import { address, type Address, type Instruction, type TransactionSigner } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import {
  findPlanPda,
  findSubscriptionAuthorityPda,
  findSubscriptionDelegationPda,
  SUBSCRIPTIONS_PROGRAM_ADDRESS,
} from "@solana/subscriptions";

export const PROGRAM_ID = SUBSCRIPTIONS_PROGRAM_ADDRESS;
export const TOKEN_PROGRAM = TOKEN_PROGRAM_ADDRESS;
/** SPL Associated Token Account program. */
export const ATA_PROGRAM = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const SYSTEM_PROGRAM = address("11111111111111111111111111111111");

export { address };

/** A signer placeholder for read-only/unsigned builders (the wallet signs in the browser). */
export function dummySigner(wallet: string): TransactionSigner {
  const a = address(wallet);
  return {
    address: a,
    signTransactions: async (txs: readonly unknown[]) => txs,
  } as unknown as TransactionSigner;
}

export async function planPdaOf(merchantWallet: string, planId: bigint | number): Promise<Address> {
  const [pda] = await findPlanPda({ owner: address(merchantWallet), planId: BigInt(planId) });
  return pda;
}

export async function subscriptionPdaOf(planPda: string, subscriber: string): Promise<Address> {
  const [pda] = await findSubscriptionDelegationPda({
    planPda: address(planPda),
    subscriber: address(subscriber),
  });
  return pda;
}

export async function subscriptionAuthorityPdaOf(wallet: string, mint: string): Promise<Address> {
  const [pda] = await findSubscriptionAuthorityPda({ user: address(wallet), tokenMint: address(mint) });
  return pda;
}

export async function ataOf(wallet: string, mint: string): Promise<Address> {
  const [ata] = await findAssociatedTokenPda({
    owner: address(wallet),
    mint: address(mint),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  return ata;
}

/** @solana/kit AccountRole: 0 = readonly, 1 = writable, 2 = readonly signer, 3 = writable signer. */
export function roleFlags(role: number): { isSigner: boolean; isWritable: boolean } {
  return { isSigner: role === 2 || role === 3, isWritable: role === 1 || role === 3 };
}

export type KitIx = Instruction;
