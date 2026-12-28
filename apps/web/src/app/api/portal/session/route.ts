import { NextRequest } from "next/server";
import { createPortalSession, setPortalCookie, verifySiws } from "@/lib/auth";
import { fail, ok, readJson, clientIp } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

/**
 * POST /api/portal/session { wallet, nonce, signature }
 * Opens a subscriber portal session from a wallet signature (SIWS message
 * obtained from POST /api/auth/nonce with purpose "portal"). Equivalent to
 * POST /api/auth/verify for portal nonces, exposed under the brief's endpoint.
 */
export async function POST(req: NextRequest) {
  const rl = rateLimit(`portal-session:${clientIp(req)}`, 30, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "Too many requests", { retryAfter: rl.retryAfterSecs });
  const body = await readJson<{ wallet?: string; nonce?: string; signature?: string }>(req);
  const wallet = String(body?.wallet ?? "");
  const nonce = String(body?.nonce ?? "");
  const signature = String(body?.signature ?? "");
  if (!wallet || !nonce || !signature) return fail(400, "invalid_request", "wallet, nonce and signature are required");
  const v = await verifySiws({ nonce, wallet, signature });
  if (!v.ok) return fail(401, `siws_${v.code}`, "Signature verification failed or the nonce is no longer valid");
  if (v.purpose !== "portal") return fail(400, "wrong_nonce_purpose", "This nonce was not issued for the subscriber portal");
  const session = await createPortalSession(v.wallet);
  const res = ok({ wallet: v.wallet });
  setPortalCookie(res, session.token);
  return res;
}
