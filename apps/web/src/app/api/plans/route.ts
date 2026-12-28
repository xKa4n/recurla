import { NextRequest } from "next/server";
import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { clientIp, fail, ok, readJson } from "@/lib/http";
import { confirmPlanCreation, listPlans, preparePlanCreation, validatePlanInput } from "@/lib/plans";
import { rateLimit } from "@/lib/rate-limit";
import { serializePlan } from "@/lib/serialize";

const planSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  amount: z.string().regex(/^\d+$/),
  interval: z.enum(["daily", "weekly", "monthly", "yearly"]),
  token: z.enum(["USDC", "USDT"]),
  trialDays: z.number().int().min(0).max(365).optional(),
});

/** GET /api/plans — merchant's plans with subscriber stats. */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const plans = await listPlans(auth.merchant.id);
  return ok({
    plans: plans.map((p) => ({
      ...serializePlan(p),
      activeSubscribers: Number(p.active_subscribers ?? 0),
      mrr: String(p.mrr ?? "0"),
      totalCollected: String(p.total_collected ?? "0"),
    })),
  });
}

/**
 * POST /api/plans — two-step on-chain plan creation.
 *   { intent: "prepare", ...plan }            -> data the merchant wallet signs (create_plan)
 *   { intent: "confirm", ...plan, onchainPlanId, txSig } -> verifies the on-chain plan and saves it
 * `intent` defaults to "prepare".
 */
export async function POST(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const rl = rateLimit(`plans:${auth.merchant.id}:${clientIp(req)}`, 60, 60_000);
  if (!rl.allowed) return fail(429, "rate_limited", "Too many requests", { retryAfter: rl.retryAfterSecs });

  const body = await readJson<Record<string, unknown>>(req);
  if (!body) return fail(400, "invalid_body", "Invalid JSON body");
  const parsed = planSchema.safeParse(body);
  if (!parsed.success) return fail(400, "invalid_plan", "Invalid plan fields", { issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
  const validated = validatePlanInput(parsed.data);
  if (!validated.ok) return fail(400, "invalid_plan", validated.message);
  const intent = body.intent === "confirm" ? "confirm" : "prepare";

  try {
    if (intent === "prepare") {
      const data = await preparePlanCreation(auth.merchant, validated.value);
      return ok({ intent: "prepare", ...data });
    }
    const onchainPlanId = String(body.onchainPlanId ?? "");
    if (!/^\d+$/.test(onchainPlanId)) return fail(400, "invalid_onchain_plan_id", "onchainPlanId is required");
    const plan = await confirmPlanCreation(auth.merchant, {
      ...validated.value,
      onchainPlanId,
      txSig: typeof body.txSig === "string" ? body.txSig : undefined,
    });
    return ok({ intent: "confirm", plan: serializePlan(plan) }, { status: 201 });
  } catch (e) {
    if (e instanceof AppError) return fail(e.status, e.code, e.message);
    const msg = e instanceof Error ? e.message : String(e);
    if (/unique|duplicate/i.test(msg)) return fail(409, "plan_exists", "A plan with this on-chain id already exists");
    return fail(400, "plan_creation_failed", msg.slice(0, 300));
  }
}
