import bs58 from "bs58";
import { createKeyPairSignerFromBytes, createSolanaRpc, type KeyPairSigner } from "@solana/kit";
import { rpcUrl } from "@/lib/config";

type GlobalState = { signer?: Promise<KeyPairSigner>; rpc?: ReturnType<typeof createSolanaRpc> };
const g = globalThis as unknown as { __recurlaRelayer?: GlobalState };
const state: GlobalState = (g.__recurlaRelayer ??= {});

/**
 * Relayer ("puller") signer. It is listed in every plan's `pullers` on-chain,
 * so it can pull charges ONLY to the plan's whitelisted destinations
 * (merchant payout wallet + platform fee wallet), up to the plan amount per
 * period. Funds never touch this wallet — it only pays transaction fees.
 *
 * RELAYER_SECRET_KEY accepts a base58 64-byte secret key or a JSON byte array
 * (solana-keygen format).
 */
export function parseSecretKey(raw: string): Uint8Array {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    const arr = JSON.parse(trimmed) as number[];
    if (arr.length !== 64) throw new Error("RELAYER_SECRET_KEY JSON must contain 64 bytes");
    return Uint8Array.from(arr);
  }
  const bytes = bs58.decode(trimmed);
  if (bytes.length !== 64) throw new Error("RELAYER_SECRET_KEY must be a 64-byte base58 secret key");
  return bytes;
}

export async function getRelayerSigner(): Promise<KeyPairSigner> {
  state.signer ??= (async () => {
    const raw = process.env.RELAYER_SECRET_KEY;
    if (!raw) throw new Error("RELAYER_SECRET_KEY is not configured");
    return createKeyPairSignerFromBytes(parseSecretKey(raw));
  })();
  try {
    return await state.signer;
  } catch (e) {
    state.signer = undefined;
    throw e;
  }
}

export async function relayerAddressOrNull(): Promise<string | null> {
  try {
    return (await getRelayerSigner()).address;
  } catch {
    return null;
  }
}

export function getRpc() {
  state.rpc ??= createSolanaRpc(rpcUrl());
  return state.rpc;
}

/** For tests: forget the cached signer/rpc after changing env. */
export function resetRelayer(): void {
  state.signer = undefined;
  state.rpc = undefined;
}
