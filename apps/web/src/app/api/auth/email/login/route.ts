import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { createMerchantSession, setSessionCookie } from "@/lib/auth";
import { getMerchantByEmail } from "@/lib/merchants";
import { serializeMerchant } from "@/lib/serialize";
import { clientIp, fail, ok, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

/** POST /api/auth/email/login */
export async function POST(req: NextRequest) {
  const rl = rateLimit(`login:${clientIp(req)}`, 15, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "Too many login attempts", { retryAfter: rl.retryAfterSecs });

  const body = await readJson<{ email?: string; password?: string }>(req);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");
  if (!email || !password) return fail(400, "invalid_request", "email and password are required");

  const merchant = await getMerchantByEmail(email);
  const valid = merchant?.password_hash ? await bcrypt.compare(password, merchant.password_hash) : false;
  if (!merchant || !valid) return fail(401, "invalid_credentials", "Invalid e-mail or password");

  const session = await createMerchantSession(merchant.id);
  const res = ok({ merchant: serializeMerchant(merchant), onboardingRequired: !merchant.name });
  setSessionCookie(res, session.token);
  return res;
}
