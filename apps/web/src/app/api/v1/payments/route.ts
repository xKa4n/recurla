import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { listPayments } from "@/lib/payments";
import { rateLimit } from "@/lib/rate-limit";

/** GET /api/v1/payments?status=&planId=&subscriptionId=&limit= (API key) */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth || auth.via !== "api_key") return fail(401, "unauthorized", "A valid API key is required");
  const rl = rateLimit(`v1:${auth.apiKeyId}`, 120, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "API rate limit exceeded", { retryAfter: rl.retryAfterSecs });
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status");
  const payments = await listPayments(auth.merchant.id, {
    status: status === "success" || status === "failed" || status === "pending" ? status : undefined,
    planId: sp.get("planId") || undefined,
    subscriptionId: sp.get("subscriptionId") || undefined,
    limit: sp.get("limit") && /^\d+$/.test(sp.get("limit")!) ? Number(sp.get("limit")) : undefined,
  });
  return ok({ payments });
}
