import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { getPlanById } from "@/lib/plans";
import { serializePlan } from "@/lib/serialize";
import type { MerchantRow } from "@/lib/types";

/** GET /api/public/plans/:id — public checkout data (no auth). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const plan = await getPlanById(id);
  if (!plan) return fail(404, "plan_not_found", "Plan not found");
  const merchant = (await db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [plan.merchant_id])).rows[0];
  const p = serializePlan(plan);
  return ok({
    plan: {
      id: p.id,
      name: p.name,
      description: p.description,
      merchantName: merchant?.name || "Recurla merchant",
      mint: p.mint,
      token: p.token,
      amount: p.amount,
      intervalSecs: p.intervalSecs,
      periodHours: p.periodHours,
      trialSecs: p.trialSecs,
      active: p.active,
      checkoutUrl: p.checkoutUrl,
    },
  });
}
