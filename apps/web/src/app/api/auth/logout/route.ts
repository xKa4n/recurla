import { NextRequest } from "next/server";
import { SESSION_COOKIE, clearSessionCookie, destroyMerchantSession } from "@/lib/auth";
import { ok } from "@/lib/http";

/** POST /api/auth/logout */
export async function POST(req: NextRequest) {
  await destroyMerchantSession(req.cookies.get(SESSION_COOKIE)?.value);
  const res = ok({ ok: true });
  clearSessionCookie(res);
  return res;
}
