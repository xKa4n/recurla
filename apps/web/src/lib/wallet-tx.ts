"use client";
import { Transaction, type Connection, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { withRpcRetry, sleep } from "@/lib/solana/retry";

type SignTx = (tx: Transaction) => Promise<Transaction>;

/**
 * Builds a legacy transaction with the connected wallet as fee payer, asks the
 * wallet to sign it, broadcasts it and confirms it by polling over HTTP
 * (no WebSocket dependency, retries on public-RPC rate limits).
 */
export async function signAndSendWalletTx(
  connection: Connection,
  signTransaction: SignTx,
  feePayer: PublicKey,
  instructions: TransactionInstruction[],
): Promise<string> {
  const { blockhash } = await withRpcRetry(() => connection.getLatestBlockhash("confirmed"));
  const tx = new Transaction({ feePayer, recentBlockhash: blockhash }).add(...instructions);
  const signed = await signTransaction(tx);
  const raw = signed.serialize();
  // Broadcasts are idempotent (identical signed bytes): retry safe on 429.
  const sig = await withRpcRetry(async () => {
    try {
      return await connection.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 3 });
    } catch (err) {
      const msg = String(err);
      if (/already been processed|AlreadyProcessed/i.test(msg)) {
        const parsed = (err as { signature?: string })?.signature;
        if (parsed) return parsed;
      }
      throw err;
    }
  });
  const started = Date.now();
  while (Date.now() - started < 90_000) {
    const res = await connection.getSignatureStatus(sig, { searchTransactionHistory: true }).catch(() => null);
    const st = res?.value;
    if (st?.err) throw new Error(`Transaction failed on-chain: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return sig;
    await sleep(1200);
  }
  throw new Error("Transaction confirmation timed out — check your wallet activity on Solscan");
}
