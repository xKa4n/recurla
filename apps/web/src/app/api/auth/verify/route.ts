import { NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  createMerchantSession,
  createPortalSession,
  getMerchantBySessionToken,
  setPortalCookie,
  setSessionCookie,
  verifySiws,
} from "@/lib/auth";
import { createWalletMerchant, getMerchantByWallet, updateMerchant } from "@/lib/merchants";
import { serializeMerchant } from "@/lib/serialize";
import { clientIp, fail, ok, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

/** POST /api/auth/verify — verifies the SIWS signature and starts the right session (login | link | portal). */
export async function POST(req: NextRequest) {
  const rl = rateLimit(`verify:${clientIp(req)}`, 40, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "Too many requests, slow down", { retryAfter: rl.retryAfterSecs });

  const body = await readJson<{ wallet?: string; nonce?: string; signature?: string }>(req);
  const wallet = String(body?.wallet ?? "");
  const nonce = String(body?.nonce ?? "");
  const signature = String(body?.signature ?? "");
  if (!wallet || !nonce || !signature) return fail(400, "invalid_request", "wallet, nonce and signature are required");

  const v = await verifySiws({ nonce, wallet, signature });
  if (!v.ok) return fail(401, `siws_${v.code}`, "Signature verification failed or the nonce is no longer valid");

  if (v.purpose === "login") {
    const merchant = await createWalletMerchant(v.wallet);
    const session = await createMerchantSession(merchant.id);
    const res = ok({ merchant: serializeMerchant(merchant), onboardingRequired: !merchant.name });
    setSessionCookie(res, session.token);
    return res;
  }

  if (v.purpose === "link") {
    const sessionMerchant = await getMerchantBySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
    if (!sessionMerchant) return fail(401, "unauthorized", "Sign in to link a wallet");
    const other = await getMerchantByWallet(v.wallet);
    if (other && other.id !== sessionMerchant.id) return fail(409, "wallet_taken", "This wallet is already linked to another account");
    const updated = await updateMerchant(sessionMerchant.id, {
      wallet: v.wallet,
      payoutWallet: sessionMerchant.payout_wallet ?? v.wallet,
    });
    return ok({ merchant: serializeMerchant(updated!) });
  }

  // portal
  const session = await createPortalSession(v.wallet);
  const res = ok({ wallet: v.wallet });
  setPortalCookie(res, session.token);
  return res;
}
