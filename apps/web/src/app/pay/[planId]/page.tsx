import { notFound } from "next/navigation";
import { CheckoutClient } from "@/components/checkout-client";
import { db } from "@/lib/db";
import { getPlanById } from "@/lib/plans";
import { tokenLabel } from "@/lib/serialize";
import type { MerchantRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ planId: string }> }) {
  const { planId } = await params;
  try {
    const plan = await getPlanById(planId);
    if (!plan) return { title: "Checkout" };
    return { title: `${plan.name} — subscribe`, description: plan.description || `Subscribe to ${plan.name} with USDC on Solana.` };
  } catch {
    return { title: "Checkout" };
  }
}

export default async function PayPage({ params }: { params: Promise<{ planId: string }> }) {
  const { planId } = await params;
  let plan = null;
  let merchant: MerchantRow | null = null;
  try {
    plan = await getPlanById(planId);
    if (plan) {
      merchant = (await db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [plan.merchant_id])).rows[0] ?? null;
    }
  } catch (e) {
    console.error("[pay] could not load plan", e);
  }
  if (!plan) notFound();

  return (
    <CheckoutClient
      plan={{
        id: plan.id,
        name: plan.name,
        description: plan.description,
        merchantName: merchant?.name || "Recurla merchant",
        amount: String(plan.amount),
        token: tokenLabel(plan.mint),
        mint: plan.mint,
        intervalSecs: Number(plan.interval_secs),
        periodHours: Number(plan.period_hours),
        trialSecs: Number(plan.trial_secs),
        active: Boolean(plan.active),
      }}
    />
  );
}
