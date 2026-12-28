import { INTERVALS, formatTokenAmount, nowSecs } from "@recurla/shared";
import { big, db, num } from "@/lib/db";
import { serializePayment, tokenLabel } from "@/lib/serialize";
import type { PaymentRow, PlanRow, SubscriptionRow } from "@/lib/types";

export interface PaymentFilters {
  status?: string;
  planId?: string;
  from?: number;
  to?: number;
  subscriptionId?: string;
  limit?: number;
}

export async function listPayments(merchantId: string, filters: PaymentFilters = {}) {
  const where: string[] = ["p.merchant_id = $1"];
  const params: unknown[] = [merchantId];
  if (filters.status) {
    params.push(filters.status);
    where.push(`p.status = $${params.length}`);
  }
  if (filters.planId) {
    params.push(filters.planId);
    where.push(`p.plan_id = $${params.length}`);
  }
  if (filters.subscriptionId) {
    params.push(filters.subscriptionId);
    where.push(`p.subscription_id = $${params.length}`);
  }
  if (filters.from !== undefined) {
    params.push(filters.from);
    where.push(`p.created_at >= $${params.length}`);
  }
  if (filters.to !== undefined) {
    params.push(filters.to);
    where.push(`p.created_at <= $${params.length}`);
  }
  params.push(Math.min(filters.limit ?? 200, 1000));
  const res = await db<PaymentRow & { plan_name: string; subscriber_wallet: string; mint: string }>(
    `SELECT p.*, pl.name AS plan_name, s.subscriber_wallet, pl.mint
     FROM payments p
     JOIN plans pl ON pl.id = p.plan_id
     JOIN subscriptions s ON s.id = p.subscription_id
     WHERE ${where.join(" AND ")}
     ORDER BY p.created_at DESC, p.attempt DESC
     LIMIT $${params.length}`,
    params,
  );
  return res.rows.map((r) => serializePayment(r));
}

export async function paymentsCsv(merchantId: string, filters: PaymentFilters = {}): Promise<string> {
  const rows = await listPayments(merchantId, { ...filters, limit: 5000 });
  const header = ["date", "payment_id", "subscriber_wallet", "plan", "amount", "fee", "merchant_amount", "token", "status", "tx_sig", "failure_reason"];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.join(",")];
  for (const p of rows) {
    lines.push(
      [
        new Date(p.createdAt * 1000).toISOString(),
        p.id,
        p.subscriberWallet,
        p.planName,
        formatTokenAmount(p.amount, 6),
        formatTokenAmount(p.fee, 6),
        formatTokenAmount(p.merchantAmount, 6),
        p.token,
        p.status,
        p.txSig ?? "",
        p.failureReason ?? "",
      ]
        .map(esc)
        .join(","),
    );
  }
  return lines.join("\n") + "\n";
}

function monthlyFactor(intervalSecs: number): number {
  // MRR normalization: daily x30, weekly x30/7, monthly x1, yearly /12.
  const m = INTERVALS.monthly.seconds;
  return m / intervalSecs;
}

export interface DashboardStats {
  mrr: string; // base units (monthly normalized)
  activeSubscribers: number;
  pastDueSubscribers: number;
  failedPayments30d: number;
  todayCollected: string; // base units
  volume30d: string;
  fees30d: string;
  totalVolume: string;
  totalFees: string;
  totalSubscribers: number;
  series: { date: string; revenue: string; fees: string; newSubscribers: number }[];
  recentPayments: ReturnType<typeof serializePayment>[];
  currency: string;
}

export async function merchantDashboard(merchantId: string, now = nowSecs()): Promise<DashboardStats> {
  const dayStart = Math.floor(now / 86400) * 86400;
  const from30 = dayStart - 29 * 86400;
  const [subsRes, paysRes, recentRes, plansRes] = await Promise.all([
    db<SubscriptionRow & { interval_secs: number; amount: string }>(
      `SELECT s.*, p.interval_secs, p.amount FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.merchant_id = $1`,
      [merchantId],
    ),
    db<PaymentRow & { created_day: string }>(
      `SELECT *, (created_at - (created_at % 86400)) AS created_day FROM payments WHERE merchant_id = $1 AND created_at >= $2`,
      [merchantId, from30],
    ),
    db<PaymentRow & { plan_name: string; subscriber_wallet: string; mint: string }>(
      `SELECT p.*, pl.name AS plan_name, s.subscriber_wallet, pl.mint FROM payments p
       JOIN plans pl ON pl.id = p.plan_id JOIN subscriptions s ON s.id = p.subscription_id
       WHERE p.merchant_id = $1 ORDER BY p.created_at DESC, p.attempt DESC LIMIT 8`,
      [merchantId],
    ),
    db<PlanRow>(`SELECT * FROM plans WHERE merchant_id = $1 ORDER BY created_at ASC`, [merchantId]),
  ]);

  const subs = subsRes.rows;
  const pays = paysRes.rows;
  let mrr = 0;
  let active = 0;
  let pastDue = 0;
  for (const s of subs) {
    if (s.status === "active" || s.status === "trialing" || s.status === "past_due") {
      if (s.status === "past_due") pastDue += 1;
      else active += 1;
      // Trialing subscriptions are not yet paying; count only active/past_due MRR.
      if (s.status !== "trialing") mrr += Number(s.amount) * monthlyFactor(Number(s.interval_secs));
    }
  }
  let todayCollected = 0n;
  let volume30 = 0n;
  let fees30 = 0n;
  let failed30 = 0;
  const byDay = new Map<string, { revenue: bigint; fees: bigint }>();
  for (const p of pays) {
    if (p.status === "success") {
      const amt = big(p.amount);
      volume30 += amt;
      fees30 += big(p.fee);
      if (num(p.created_at) >= dayStart) todayCollected += amt;
      const key = String(num(p.created_day));
      const cur = byDay.get(key) ?? { revenue: 0n, fees: 0n };
      cur.revenue += amt;
      cur.fees += big(p.fee);
      byDay.set(key, cur);
    } else if (p.status === "failed") {
      failed30 += 1;
    }
  }

  const newByDay = new Map<number, number>();
  let totalSubs = 0;
  for (const s of subs) {
    const d = Math.floor(num(s.created_at) / 86400) * 86400;
    newByDay.set(d, (newByDay.get(d) ?? 0) + 1);
    if (d >= from30) totalSubs += 1;
  }

  const series: DashboardStats["series"] = [];
  for (let d = from30; d <= dayStart; d += 86400) {
    const key = String(d);
    const rev = byDay.get(key);
    series.push({
      date: new Date(d * 1000).toISOString().slice(0, 10),
      revenue: (rev?.revenue ?? 0n).toString(),
      fees: (rev?.fees ?? 0n).toString(),
      newSubscribers: newByDay.get(d) ?? 0,
    });
  }

  const totalsRes = await db<{ vol: unknown; fees: unknown }>(
    `SELECT COALESCE(SUM(amount),0) AS vol, COALESCE(SUM(fee),0) AS fees FROM payments WHERE merchant_id = $1 AND status = 'success'`,
    [merchantId],
  );

  // Primary currency label comes from the merchant's first plan (if any).
  const firstPlan = plansRes.rows[0];
  const currency = firstPlan ? tokenLabel(firstPlan.mint) : "";

  return {
    mrr: Math.round(mrr).toString(),
    activeSubscribers: active,
    pastDueSubscribers: pastDue,
    failedPayments30d: failed30,
    todayCollected: todayCollected.toString(),
    volume30d: volume30.toString(),
    fees30d: fees30.toString(),
    totalVolume: big(totalsRes.rows[0]?.vol ?? 0).toString(),
    totalFees: big(totalsRes.rows[0]?.fees ?? 0).toString(),
    totalSubscribers: subs.length,
    series,
    recentPayments: recentRes.rows.map((r) => serializePayment(r)),
    currency,
  };
}

export function csvAmountPreview(base: unknown): string {
  return formatTokenAmount(String(base ?? "0"), 6);
}
