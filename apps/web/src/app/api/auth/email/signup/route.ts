import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { createMerchantSession, setSessionCookie } from "@/lib/auth";
import { createEmailMerchant, getMerchantByEmail } from "@/lib/merchants";
import { serializeMerchant } from "@/lib/serialize";
import { clientIp, fail, ok, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** POST /api/auth/email/signup — secondary auth: e-mail + password. */
export async function POST(req: NextRequest) {
  const rl = rateLimit(`signup:${clientIp(req)}`, 10, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "Too many sign-up attempts", { retryAfter: rl.retryAfterSecs });

  const body = await readJson<{ email?: string; password?: string; name?: string }>(req);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");
  const name = String(body?.name ?? "").trim().slice(0, 100);
  if (!EMAIL_RE.test(email)) return fail(400, "invalid_email", "Enter a valid e-mail address");
  if (password.length < 8) return fail(400, "weak_password", "Password must be at least 8 characters");
  if (await getMerchantByEmail(email)) return fail(409, "email_taken", "An account with this e-mail already exists");

  const passwordHash = await bcrypt.hash(password, 10);
  const merchant = await createEmailMerchant({ email, passwordHash, name });
  const session = await createMerchantSession(merchant.id);
  const res = ok({ merchant: serializeMerchant(merchant), onboardingRequired: !merchant.name });
  setSessionCookie(res, session.token);
  return res;
}
