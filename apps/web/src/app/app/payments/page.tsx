"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, ReceiptText } from "lucide-react";
import { AddressPill, Amount, EmptyState, PageHeader, Skeleton, StatusBadge, TxLink, formatDate } from "@/components/ui";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";

interface Payment {
  id: string;
  subscriptionId: string;
  planId: string;
  planName?: string;
  subscriberWallet?: string;
  token?: string;
  amount: string;
  fee: string;
  merchantAmount: string;
  status: "pending" | "success" | "failed";
  txSig: string | null;
  failureReason: string | null;
  source: string;
  attempt: number;
  createdAt: number;
}

interface PlanLite {
  id: string;
  name: string;
}

export default function PaymentsPage() {
  const toast = useToast();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [plans, setPlans] = useState<PlanLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [planId, setPlanId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const query = useMemo(() => {
    const qs = new URLSearchParams();
    if (status) qs.set("status", status);
    if (planId) qs.set("planId", planId);
    if (from) qs.set("from", String(Math.floor(new Date(`${from}T00:00:00`).getTime() / 1000)));
    if (to) qs.set("to", String(Math.floor(new Date(`${to}T23:59:59`).getTime() / 1000)));
    return qs;
  }, [status, planId, from, to]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ payments: Payment[] }>(`/api/payments?${query.toString()}`);
      setPayments(res.payments);
    } catch (e) {
      toast.error("Could not load payments", errorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiFetch<{ plans: PlanLite[] }>("/api/plans").then((r) => setPlans(r.plans)).catch(() => {});
  }, []);

  const summary = useMemo(() => {
    let ok = 0;
    let failed = 0;
    let volume = 0n;
    let fees = 0n;
    for (const p of payments) {
      if (p.status === "success") {
        ok++;
        volume += BigInt(p.amount);
        fees += BigInt(p.fee);
      } else if (p.status === "failed") failed++;
    }
    return { ok, failed, volume: volume.toString(), fees: fees.toString() };
  }, [payments]);

  const csvHref = `/api/payments?${query.toString()}${query.toString() ? "&" : ""}format=csv`;
  const hasFilters = Boolean(status || planId || from || to);

  return (
    <>
      <PageHeader title="Payments" subtitle="Every charge attempt, successful or not, with its on-chain transaction and exact fee split." />

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div>
          <label className="label" htmlFor="pay-status">Status</label>
          <select id="pay-status" className="input !w-auto min-w-[140px]" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            <option value="success">Succeeded</option>
            <option value="failed">Failed</option>
            <option value="pending">Pending</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pay-plan">Plan</label>
          <select id="pay-plan" className="input !w-auto min-w-[160px]" value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">All plans</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pay-from">From</label>
          <input id="pay-from" type="date" className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="pay-to">To</label>
          <input id="pay-to" type="date" className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="ml-auto flex items-center gap-2.5">
          {hasFilters ? <button className="btn-ghost btn-sm" onClick={() => { setStatus(""); setPlanId(""); setFrom(""); setTo(""); }}>Reset</button> : null}
          <a href={csvHref} className="btn-secondary" download>
            <Download size={15} /> Download CSV
          </a>
        </div>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <div className="text-[12px] text-faint">Succeeded{hasFilters ? " (filtered)" : ""}</div>
          <div className="tabular mt-1 text-[20px] font-semibold text-success">{summary.ok}</div>
        </div>
        <div className="card p-4">
          <div className="text-[12px] text-faint">Failed{hasFilters ? " (filtered)" : ""}</div>
          <div className="tabular mt-1 text-[20px] font-semibold text-danger">{summary.failed}</div>
        </div>
        <div className="card p-4">
          <div className="text-[12px] text-faint">Volume · fees{hasFilters ? " (filtered)" : ""}</div>
          <div className="tabular mt-1 text-[15px] font-semibold text-ink">
            <Amount amount={summary.volume} /> <span className="text-muted">·</span> <span className="mono text-[#c4a1ff]">{summary.fees ? <Amount amount={summary.fees} /> : "0.00"}</span>
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-5">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-11" />)}</div>
        ) : payments.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title={hasFilters ? "No payments match these filters" : "No payments yet"}
            message={hasFilters ? "Try a wider date range or clear the filters." : "Charge attempts show up here as soon as a subscriber completes checkout."}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[960px]">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Subscriber</th>
                  <th>Plan</th>
                  <th className="text-right">Amount</th>
                  <th className="text-right">You received</th>
                  <th>Status</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap text-muted">{formatDate(p.createdAt, true)}</td>
                    <td>{p.subscriberWallet ? <AddressPill address={p.subscriberWallet} /> : "—"}</td>
                    <td className="text-ink">{p.planName ?? "—"}</td>
                    <td className="text-right"><Amount amount={p.amount} token={p.token} /></td>
                    <td className="text-right"><Amount amount={p.merchantAmount} token={p.token} /></td>
                    <td>
                      <StatusBadge status={p.status} />
                      {p.status === "failed" && p.failureReason ? (
                        <div className="mt-1 max-w-[260px] truncate text-[11.5px] text-danger/80" title={p.failureReason}>
                          {p.failureReason}
                        </div>
                      ) : null}
                    </td>
                    <td><TxLink sig={p.txSig} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="mt-4 text-[12.5px] text-faint">
        Fee split: merchant receives 99.01% and Recurla 0.99% of every successful charge (fee = floor(amount × 99 / 10,000)). Failed attempts move no funds.
      </p>
    </>
  );
}
