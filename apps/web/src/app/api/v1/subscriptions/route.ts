import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { serializeSubscription } from "@/lib/serialize";
import { listSubscriptions } from "@/lib/subscriptions";

/** GET /api/v1/subscriptions?status=&planId=&search=&limit= (API key) */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth || auth.via !== "api_key") return fail(401, "unauthorized", "A valid API key is required");
  const rl = rateLimit(`v1:${auth.apiKeyId}`, 120, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "API rate limit exceeded", { retryAfter: rl.retryAfterSecs });
  const sp = req.nextUrl.searchParams;
  const limit = sp.get("limit") && /^\d+$/.test(sp.get("limit")!) ? Number(sp.get("limit")) : undefined;
  const rows = await listSubscriptions(auth.merchant.id, {
    status: sp.get("status") || undefined,
    planId: sp.get("planId") || undefined,
    search: sp.get("search") || undefined,
    limit,
  });
  return ok({ subscriptions: rows.map((r) => serializeSubscription(r)) });
}
