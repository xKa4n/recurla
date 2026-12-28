"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CircleAlert, CircleDollarSign, Copy, Plus, ReceiptText, Repeat, TrendingUp, Users } from "lucide-react";
import { RevenueChart, type SeriesPoint } from "@/components/charts";
import { AddressPill, Amount, EmptyState, PageHeader, Skeleton, StatCard, StatusBadge, TxLink, formatDate, formatAmount } from "@/components/ui";
import { useMerchant } from "@/components/app-shell";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";

interface OverviewStats {
  mrr: string;
  activeSubscribers: number;
  pastDueSubscribers: number;
  failedPayments30d: number;
  todayCollected: string;
  volume30d: string;
  fees30d: string;
  totalVolume: string;
  totalFees: string;
  totalSubscribers: number;
  series: SeriesPoint[];
  recentPayments: {
    id: string;
    planName?: string;
    subscriberWallet?: string;
    token?: string;
    amount: string;
    fee: string;
    status: string;
    txSig: string | null;
    createdAt: number;
  }[];
  currency: string;
}

interface PlanLite {
  id: string;
  name: string;
  active: boolean;
  checkoutUrl: string;
  token: string;
  activeSubscribers: number;
}

export default function DashboardPage() {
  const merchant = useMerchant();
  const toast = useToast();
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [plans, setPlans] = useState<PlanLite[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [o, p] = await Promise.all([
        apiFetch<{ stats: OverviewStats }>("/api/overview"),
        apiFetch<{ plans: PlanLite[] }>("/api/plans"),
      ]);
      setStats(o.stats);
      setPlans(p.plans);
    } catch (e) {
      toast.error("Could not load dashboard", errorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function copyLink() {
    const plan = plans.find((p) => p.active) ?? plans[0];
    if (!plan) {
      toast.info("No plan yet", "Create your first plan to get a checkout link.");
      return;
    }
    try {
      await navigator.clipboard.writeText(plan.checkoutUrl);
      toast.success("Checkout link copied", `${plan.name} · ${plan.checkoutUrl}`);
    } catch {
      toast.error("Could not copy", plan.checkoutUrl);
    }
  }

  const currency = stats?.currency || "USDC";
  const hasAnything = plans.length > 0 || (stats?.totalSubscribers ?? 0) > 0;

  return (
    <>
      <PageHeader
        title={`Welcome back, ${merchant.name.split(" ")[0] || "there"}`}
        subtitle="Your recurring revenue at a glance. Every number is live from your plans, subscribers and on-chain payments."
        actions={
          <>
            <button onClick={() => void copyLink()} className="btn-secondary"><Copy size={15} /> Copy checkout link</button>
            <Link href="/app/plans?new=1" className="btn-primary"><Plus size={16} /> New plan</Link>
          </>
        }
      />

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[132px]" />)}
        </div>
      ) : !hasAnything && stats ? (
        <div className="card relative overflow-hidden p-8 sm:p-10">
          <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-accent/20 blur-3xl" />
          <div className="relative max-w-2xl">
            <div className="inline-flex rounded-[12px] border border-subtle bg-elevated p-3 text-accent2"><Repeat size={22} /></div>
            <h2 className="mt-4 text-[24px] font-bold tracking-[-0.4px] text-ink">Start collecting subscriptions in three steps</h2>
            <p className="mt-2 text-[14.5px] text-muted">You&apos;re set up. Create a plan, share its checkout link, and the first payment arrives straight in your wallet.</p>
            <div className="mt-7 grid gap-3 sm:grid-cols-3">
              {[
                ["1", "Create a plan", "Choose a price and billing period. Sign once with your wallet."],
                ["2", "Share the link", "Send recurla.com/pay/… to your customers or embed the SDK button."],
                ["3", "Get paid every period", "99.01% goes to your wallet automatically, 0.99% is our fee."],
              ].map(([n, t, d]) => (
                <div key={n} className="rounded-[14px] border border-subtle bg-[#0e1117] p-4">
                  <div className="mono text-[12px] font-semibold text-accent2">0{n}</div>
                  <div className="mt-2 text-[14px] font-semibold text-ink">{t}</div>
                  <div className="mt-1 text-[12.5px] leading-relaxed text-muted">{d}</div>
                </div>
              ))}
            </div>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/app/plans?new=1" className="btn-primary">Create your first plan <ArrowRight size={15} /></Link>
              <Link href="/docs" className="btn-secondary">Read the quickstart</Link>
            </div>
          </div>
        </div>
      ) : stats ? (
        <div className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="MRR" value={`${formatAmount(stats.mrr, 0)} ${currency}`} sub="Monthly normalized, active + past due" icon={TrendingUp} accent />
            <StatCard label="Active subscribers" value={String(stats.activeSubscribers)} sub={stats.pastDueSubscribers > 0 ? `${stats.pastDueSubscribers} past due` : "All in good standing"} icon={Users} />
            <StatCard label="Failed payments" value={String(stats.failedPayments30d)} sub="Last 30 days · auto-retried by dunning" icon={CircleAlert} />
            <StatCard label="Collected today" value={`${formatAmount(stats.todayCollected)} ${currency}`} sub="Since 00:00 UTC" icon={CircleDollarSign} />
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
            <div className="card p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-semibold text-ink">Revenue — last 30 days</h2>
                  <p className="mt-0.5 text-[12.5px] text-faint">Successful charges per day, split by merchant share and platform fee.</p>
                </div>
                <div className="flex gap-5 text-right">
                  <div>
                    <div className="text-[11.5px] text-faint">Volume (30d)</div>
                    <div className="mono text-[14px] font-semibold text-ink">{formatAmount(stats.volume30d, 0)} {currency}</div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-faint">Fees (30d)</div>
                    <div className="mono text-[14px] font-semibold text-ink">{formatAmount(stats.fees30d)} {currency}</div>
                  </div>
                </div>
              </div>
              <RevenueChart data={stats.series} />
            </div>

            <div className="card p-5 sm:p-6">
              <h2 className="text-[16px] font-semibold text-ink">Lifetime</h2>
              <p className="mt-0.5 text-[12.5px] text-faint">All successful charges since you joined.</p>
              <div className="mt-5 space-y-4">
                <div className="rounded-[14px] border border-subtle bg-[#0e1117] p-4">
                  <div className="text-[12px] text-faint">Total volume</div>
                  <div className="mono mt-1 text-[24px] font-bold text-ink">{formatAmount(stats.totalVolume)} <span className="text-[13px] font-semibold text-muted">{currency}</span></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-[14px] border border-subtle bg-[#0e1117] p-4">
                    <div className="text-[12px] text-faint">Merchant share</div>
                    <div className="mono mt-1 text-[16px] font-semibold text-success">{formatAmount((BigInt(stats.totalVolume) - BigInt(stats.totalFees)).toString())}</div>
                  </div>
                  <div className="rounded-[14px] border border-subtle bg-[#0e1117] p-4">
                    <div className="text-[12px] text-faint">Platform fees</div>
                    <div className="mono mt-1 text-[16px] font-semibold text-[#c4a1ff]">{formatAmount(stats.totalFees)}</div>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-[14px] border border-subtle bg-[#0e1117] p-4">
                  <div>
                    <div className="text-[12px] text-faint">Subscribers (all time)</div>
                    <div className="mono mt-1 text-[16px] font-semibold text-ink">{stats.totalSubscribers}</div>
                  </div>
                  <Link href="/app/subscribers" className="btn-ghost btn-sm">View <ArrowRight size={13} /></Link>
                </div>
              </div>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
              <div>
                <h2 className="text-[16px] font-semibold text-ink">Recent payments</h2>
                <p className="mt-0.5 text-[12.5px] text-faint">The latest charge attempts across all plans.</p>
              </div>
              <Link href="/app/payments" className="btn-secondary btn-sm">All payments <ArrowRight size={13} /></Link>
            </div>
            {stats.recentPayments.length === 0 ? (
              <EmptyState icon={ReceiptText} title="No payments yet" message="Payments will appear here as soon as a subscriber completes checkout." />
            ) : (
              <div className="overflow-x-auto">
                <table className="table-base min-w-[760px]">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Subscriber</th>
                      <th>Plan</th>
                      <th className="text-right">Amount</th>
                      <th>Status</th>
                      <th>Transaction</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.recentPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="whitespace-nowrap text-muted">{formatDate(p.createdAt, true)}</td>
                        <td>{p.subscriberWallet ? <AddressPill address={p.subscriberWallet} /> : "—"}</td>
                        <td className="text-ink">{p.planName ?? "—"}</td>
                        <td className="text-right"><Amount amount={p.amount} token={p.token} /></td>
                        <td><StatusBadge status={p.status} /></td>
                        <td><TxLink sig={p.txSig} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
