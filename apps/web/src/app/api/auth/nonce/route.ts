import { NextRequest } from "next/server";
import { SESSION_COOKIE, createSiwsNonce, getMerchantBySessionToken } from "@/lib/auth";
import { getMerchantByWallet } from "@/lib/merchants";
import { clientIp, fail, hostOf, ok, protoOf, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** POST /api/auth/nonce — issues a one-time SIWS message for login, wallet linking or the subscriber portal. */
export async function POST(req: NextRequest) {
  const rl = rateLimit(`nonce:${clientIp(req)}`, 40, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "Too many requests, slow down", { retryAfter: rl.retryAfterSecs });

  const body = await readJson<{ wallet?: string; purpose?: string }>(req);
  const wallet = String(body?.wallet ?? "");
  if (!BASE58_RE.test(wallet)) return fail(400, "invalid_wallet", "A valid Solana wallet address is required");
  const purpose = body?.purpose === "portal" ? "portal" : body?.purpose === "link" ? "link" : "login";

  let merchantId: string | null = null;
  if (purpose === "link") {
    const sessionMerchant = await getMerchantBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
    if (!sessionMerchant) return fail(401, "unauthorized", "Sign in to link a wallet");
    const other = await getMerchantByWallet(wallet);
    if (other && other.id !== sessionMerchant.id) return fail(409, "wallet_taken", "This wallet is already linked to another account");
    merchantId = sessionMerchant.id;
  }

  const host = hostOf(req);
  const origin = `${protoOf(req)}://${host}`;
  const { nonce, message, expiresAt } = await createSiwsNonce({ purpose, wallet, merchantId, domain: host, origin });
  return ok({ nonce, message, expiresAt, purpose });
}
