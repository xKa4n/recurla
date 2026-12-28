"use client";
import { apiFetch, bytesToBase64 } from "@/lib/api";

interface SignerWallet {
  publicKey: { toBase58(): string } | null;
  signMessage?: (message: Uint8Array) => Promise<Uint8Array>;
}

export interface SiwsAuthResult {
  merchant?: {
    id: string;
    name: string;
    email: string | null;
    wallet: string | null;
    payoutWallet: string | null;
    onboarded: boolean;
  };
  onboardingRequired?: boolean;
  wallet?: string;
}

/**
 * Full SIWS round-trip: ask the backend for a one-time message, sign it with
 * the connected wallet (ed25519), and let the backend verify + open a session.
 */
export async function signInWithSolana(wallet: SignerWallet, purpose: "login" | "link" | "portal"): Promise<SiwsAuthResult> {
  if (!wallet.publicKey) throw new Error("Connect a wallet first");
  if (typeof wallet.signMessage !== "function") throw new Error("This wallet does not support message signing");
  const address = wallet.publicKey.toBase58();
  const nonceRes = await apiFetch<{ nonce: string; message: string; expiresAt: number }>("/api/auth/nonce", {
    method: "POST",
    body: { wallet: address, purpose },
  });
  const signatureBytes = await wallet.signMessage(new TextEncoder().encode(nonceRes.message));
  return apiFetch<SiwsAuthResult>("/api/auth/verify", {
    method: "POST",
    body: { wallet: address, nonce: nonceRes.nonce, signature: bytesToBase64(signatureBytes) },
  });
}
