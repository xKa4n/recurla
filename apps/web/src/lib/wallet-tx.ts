"use client";
import { Transaction, type Connection, type PublicKey, type TransactionInstruction } from "@solana/web3.js";

type SignTx = (tx: Transaction) => Promise<Transaction>;

/**
 * Builds a legacy transaction with the connected wallet as fee payer, asks the
 * wallet to sign it, sends it through the RPC and waits for confirmation.
 */
export async function signAndSendWalletTx(
  connection: Connection,
  signTransaction: SignTx,
  feePayer: PublicKey,
  instructions: TransactionInstruction[],
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer, recentBlockhash: blockhash }).add(...instructions);
  const signed = await signTransaction(tx);
  const sig = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false, maxRetries: 3 });
  const confirmation = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (confirmation.value.err) throw new Error(`Transaction failed on-chain: ${JSON.stringify(confirmation.value.err)}`);
  return sig;
}
