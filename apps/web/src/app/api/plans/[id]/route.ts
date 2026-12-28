import { NextRequest } from "next/server";
import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, ok, readJson } from "@/lib/http";
import { getPlanById, updatePlan } from "@/lib/plans";
import { serializePlan } from "@/lib/serialize";
import type { SubscriptionRow } from "@/lib/types";

/** GET /api/plans/:id */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const { id } = await ctx.params;
  const plan = await getPlanById(id);
  if (!plan || plan.merchant_id !== auth.merchant.id) return fail(404, "plan_not_found", "Plan not found");
  const subs = await db<{ status: string; total_paid: unknown; amount: unknown; interval_secs: unknown }>(
    `SELECT s.status, s.total_paid, s.amount, p.interval_secs FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.plan_id = $1`,
    [id],
  );
  const active = subs.rows.filter((s) => s.status === "active" || s.status === "trialing" || s.status === "past_due").length;
  const totalCollected = subs.rows.reduce((acc, s) => acc + BigInt(String(s.total_paid ?? "0")), 0n);
  const mrr = subs.rows
    .filter((s) => s.status === "active" || s.status === "past_due")
    .reduce((acc, s) => acc + BigInt(String(s.amount ?? "0")) * BigInt(Math.round(2592000 / Number(s.interval_secs ?? 2592000))), 0n);
  return ok({ plan: { ...serializePlan(plan), activeSubscribers: active, totalCollected: totalCollected.toString(), mrr: mrr.toString() } });
}

const patchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(500).optional(),
  active: z.boolean().optional(),
});

/**
 * PATCH /api/plans/:id — edit display name/description or pause/resume.
 * Pausing stops new checkouts and all automated charges; on-chain terms
 * (amount, period, mint, destinations) are immutable by the program.
 */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const { id } = await ctx.params;
  const body = await readJson(req);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return fail(400, "invalid_patch", "Invalid plan update");
  try {
    const plan = await updatePlan(auth.merchant.id, id, parsed.data);
    if (!plan) return fail(404, "plan_not_found", "Plan not found");
    return ok({ plan: serializePlan(plan) });
  } catch (e) {
    return fail(400, "update_failed", e instanceof Error ? e.message : "Update failed");
  }
}

export type { SubscriptionRow };
