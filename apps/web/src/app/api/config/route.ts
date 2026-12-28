import { appUrl, cluster, feeWallet, publicMints, rpcUrl } from "@/lib/config";
import { ok } from "@/lib/http";
import { PROGRAM_ID } from "@/lib/solana/core";
import { relayerAddressOrNull } from "@/lib/solana/relayer";
import { FEE_BPS } from "@recurla/shared";

export const dynamic = "force-dynamic";

/** GET /api/config — public chain configuration used by wallet-connected clients. */
export async function GET() {
  const relayer = await relayerAddressOrNull();
  let fee: string | null = null;
  try {
    fee = feeWallet();
  } catch {
    fee = null;
  }
  return ok({
    cluster: cluster(),
    programId: String(PROGRAM_ID),
    feeBps: FEE_BPS,
    feeWallet: fee,
    relayer,
    mints: publicMints(),
    rpcUrl: process.env.NEXT_PUBLIC_SOLANA_RPC_URL || rpcUrl(),
    appUrl: appUrl(),
  });
}
