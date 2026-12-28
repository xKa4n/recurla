import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { fail, ok, readJson } from "@/lib/http";
import { getPlanById } from "@/lib/plans";
import { rateLimit } from "@/lib/rate-limit";
import { serializePlan } from "@/lib/serialize";

/** API-key guard with a simple per-key rate limit. */
async function apiKeyAuth(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth || auth.via !== "api_key") return { error: fail(401, "unauthorized", "A valid API key (Authorization: Bearer rk_...) is required") };
  const rl = rateLimit(`v1:${auth.apiKeyId}`, 120, 60_000);
  if (!rl.allowed) return { error: fail(429, "rate_limited", "API rate limit exceeded", { retryAfter: rl.retryAfterSecs }) };
  return { auth };
}

/**
 * POST /api/v1/checkout/links { planId }
 * SDK: `const link = await recurla.checkout.createLink({ planId })`
 */
export async function POST(req: NextRequest) {
  const guard = await apiKeyAuth(req);
  if ("error" in guard) return guard.error;
  const body = await readJson<{ planId?: string }>(req);
  const planId = String(body?.planId ?? "");
  if (!planId) return fail(400, "invalid_request", "planId is required");
  const plan = await getPlanById(planId);
  if (!plan || plan.merchant_id !== guard.auth.merchant.id) return fail(404, "plan_not_found", "Plan not found for this API key");
  if (!plan.active) return fail(409, "plan_inactive", "Plan is paused");
  const view = serializePlan(plan);
  return ok({ planId: plan.id, url: view.checkoutUrl, checkoutUrl: view.checkoutUrl, plan: { id: plan.id, name: plan.name, amount: view.amount, token: view.token, intervalSecs: view.intervalSecs, active: view.active } });
}
