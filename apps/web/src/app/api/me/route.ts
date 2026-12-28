import { NextRequest } from "next/server";
import { authenticate, clearSessionCookie, destroyMerchantSession, SESSION_COOKIE } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, ok, readJson } from "@/lib/http";
import { getMerchantById, updateMerchant } from "@/lib/merchants";
import { serializeMerchant } from "@/lib/serialize";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** GET /api/me — current merchant profile. */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  return ok({ merchant: serializeMerchant(auth.merchant) });
}

/** PATCH /api/me — update business profile, payout wallet, notification preference. */
export async function PATCH(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  if (auth.via !== "session") return fail(403, "session_required", "Use the dashboard session to change account settings");
  const body = await readJson<{ name?: string; email?: string | null; payoutWallet?: string | null; notifyEmail?: boolean }>(req);
  if (!body) return fail(400, "invalid_body", "Invalid JSON body");
  if (body.name !== undefined && (body.name.trim().length < 1 || body.name.trim().length > 100)) {
    return fail(400, "invalid_name", "Business name must be 1-100 characters");
  }
  if (body.email !== undefined && body.email !== null && body.email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
    return fail(400, "invalid_email", "Enter a valid e-mail address");
  }
  if (body.payoutWallet !== undefined && body.payoutWallet !== null && !BASE58_RE.test(body.payoutWallet)) {
    return fail(400, "invalid_wallet", "Payout wallet must be a valid Solana address");
  }
  try {
    const updated = await updateMerchant(auth.merchant.id, {
      name: body.name,
      email: body.email === "" ? null : body.email,
      payoutWallet: body.payoutWallet,
      notifyEmail: body.notifyEmail,
    });
    return ok({ merchant: serializeMerchant(updated!) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/unique|duplicate/i.test(msg)) return fail(409, "conflict", "That e-mail is already used by another account");
    return fail(500, "update_failed", "Could not update profile");
  }
}

/** DELETE /api/me — deletes the merchant account and all related data. Requires {"confirm":"DELETE"}. */
export async function DELETE(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  if (auth.via !== "session") return fail(403, "session_required", "Use the dashboard session to delete the account");
  const body = await readJson<{ confirm?: string }>(req);
  if (body?.confirm !== "DELETE") return fail(400, "confirm_required", 'Send {"confirm":"DELETE"} to delete the account');
  await destroyMerchantSession(req.cookies.get(SESSION_COOKIE)?.value);
  await db(`DELETE FROM merchants WHERE id = $1`, [auth.merchant.id]);
  const res = ok({ deleted: true });
  clearSessionCookie(res);
  return res;
}

export { getMerchantById };
