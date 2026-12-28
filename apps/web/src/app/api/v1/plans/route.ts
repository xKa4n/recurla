import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { listPlans } from "@/lib/plans";
import { rateLimit } from "@/lib/rate-limit";
import { serializePlan } from "@/lib/serialize";

/** GET /api/v1/plans (API key) */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth || auth.via !== "api_key") return fail(401, "unauthorized", "A valid API key is required");
  const rl = rateLimit(`v1:${auth.apiKeyId}`, 120, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "API rate limit exceeded", { retryAfter: rl.retryAfterSecs });
  const plans = await listPlans(auth.merchant.id);
  return ok({
    plans: plans.map((p) => ({
      ...serializePlan(p),
      activeSubscribers: Number(p.active_subscribers ?? 0),
      mrr: String(p.mrr ?? "0"),
    })),
  });
}
