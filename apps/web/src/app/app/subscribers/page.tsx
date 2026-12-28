"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, RefreshCw, Search, Users, XCircle } from "lucide-react";
import {
  AddressPill,
  Amount,
  ConfirmModal,
  Drawer,
  EmptyState,
  PageHeader,
  Skeleton,
  Spinner,
  StatusBadge,
  TxLink,
  cn,
  formatAmount,
  formatDate,
  relativeTime,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";

interface Subscription {
  id: string;
  planId: string;
  planName?: string;
  token?: string;
  amount?: string;
  intervalSecs?: number;
  subscriberWallet: string;
  onchainPubkey: string;
  status: "active" | "trialing" | "past_due" | "canceled";
  nextChargeTs: number;
  totalPaid: string;
  dunningAttempts: number;
  createdAt: number;
  activatedAt: number | null;
  canceledAt: number | null;
  pastDueAt: number | null;
}

interface Payment {
  id: string;
  amount: string;
  fee: string;
  merchantAmount: string;
  status: string;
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

const STATUS_OPTIONS = [
  ["", "All statuses"],
  ["active", "Active"],
  ["trialing", "Trialing"],
  ["past_due", "Past due"],
  ["canceled", "Canceled"],
];

export default function SubscribersPage() {
  const toast = useToast();
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [plans, setPlans] = useState<PlanLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [planId, setPlanId] = useState("");
  const [search, setSearch] = useState("");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ subscription: Subscription; payments: Payment[] } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState<"charge" | "cancel" | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const load = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const qs = new URLSearchParams();
        if (status) qs.set("status", status);
        if (planId) qs.set("planId", planId);
        if (search.trim()) qs.set("search", search.trim());
        const res = await apiFetch<{ subscriptions: Subscription[] }>(`/api/subscribers?${qs.toString()}`);
        setSubs(res.subscriptions);
      } catch (e) {
        toast.error("Could not load subscribers", errorMessage(e));
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [status, planId, search],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiFetch<{ plans: PlanLite[] }>("/api/plans").then((r) => setPlans(r.plans)).catch(() => {});
  }, []);

  const loadDetail = useCallback(
    async (id: string) => {
      setDetailLoading(true);
      try {
        const res = await apiFetch<{ subscription: Subscription; payments: Payment[] }>(`/api/subscribers/${id}`);
        setDetail({ subscription: res.subscription, payments: res.payments });
      } catch (e) {
        toast.error("Could not load subscription", errorMessage(e));
      } finally {
        setDetailLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  function openSub(id: string) {
    setSelectedId(id);
    setDetail(null);
    void loadDetail(id);
  }

  function onSearchChange(v: string) {
    setSearch(v);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      void load();
    }, 350);
  }

  async function retryNow() {
    if (!selectedId) return;
    setBusy("charge");
    try {
      const res = await apiFetch<{ outcome: { status: string; reason?: string }; subscription: Subscription }>(`/api/subscribers/${selectedId}/charge`, { method: "POST" });
      if (res.outcome.status === "success") toast.success("Payment collected", "The due charge went through.");
      else if (res.outcome.status === "skipped") toast.info("Nothing was charged", res.outcome.reason === "already_collected" ? "This period is already paid." : `Reason: ${res.outcome.reason ?? "skipped"}`);
      else if (res.outcome.status === "busy") toast.info("A charge is already in progress", "Try again in a moment.");
      else toast.error("Charge failed", res.outcome.reason ?? "The subscriber could not be charged.");
      await load({ silent: true });
      await loadDetail(selectedId);
    } catch (e) {
      toast.error("Charge failed", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function cancelSub() {
    if (!selectedId) return;
    setBusy("cancel");
    try {
      await apiFetch(`/api/subscribers/${selectedId}/cancel`, { method: "POST" });
      toast.success("Subscription canceled", "No future charges will be made.");
      setConfirmCancel(false);
      await load({ silent: true });
      await loadDetail(selectedId);
    } catch (e) {
      toast.error("Could not cancel", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const s = detail?.subscription;

  return (
    <>
      <PageHeader title="Subscribers" subtitle="Everyone subscribed to your plans, with their status, next charge date and full payment history." />

      <div className="card mb-4 flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" />
          <input className="input !pl-9" placeholder="Search by wallet address…" value={search} onChange={(e) => onSearchChange(e.target.value)} />
        </div>
        <select className="input !w-auto min-w-[150px]" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select className="input !w-auto min-w-[160px]" value={planId} onChange={(e) => setPlanId(e.target.value)} aria-label="Filter by plan">
          <option value="">All plans</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-11" />)}</div>
        ) : subs.length === 0 ? (
          <EmptyState
            icon={Users}
            title={status || planId || search ? "No subscribers match these filters" : "No subscribers yet"}
            message={status || planId || search ? "Try clearing the filters." : "Share your checkout link. New subscribers appear here right after their first payment."}
            action={status || planId || search ? <button className="btn-secondary" onClick={() => { setStatus(""); setPlanId(""); setSearch(""); }}>Clear filters</button> : <Link href="/app/plans" className="btn-primary">Go to plans</Link>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[880px]">
              <thead>
                <tr>
                  <th>Wallet</th>
                  <th>Plan</th>
                  <th>Status</th>
                  <th>Next payment</th>
                  <th className="text-right">Total paid</th>
                  <th>Started</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {subs.map((sub) => (
                  <tr key={sub.id} className="cursor-pointer" onClick={() => openSub(sub.id)}>
                    <td><AddressPill address={sub.subscriberWallet} /></td>
                    <td>
                      <div className="font-medium text-ink">{sub.planName}</div>
                      <div className="text-[12px] text-faint">{sub.amount ? `${formatAmount(sub.amount)} ${sub.token}` : ""}</div>
                    </td>
                    <td><StatusBadge status={sub.status} /></td>
                    <td>
                      {sub.status === "canceled" ? (
                        <span className="text-faint">—</span>
                      ) : (
                        <div>
                          <div className="text-ink">{formatDate(sub.nextChargeTs)}</div>
                          <div className="text-[12px] text-faint">{relativeTime(sub.nextChargeTs)}</div>
                        </div>
                      )}
                    </td>
                    <td className="text-right"><Amount amount={sub.totalPaid} token={sub.token} /></td>
                    <td className="whitespace-nowrap text-muted">{formatDate(sub.createdAt)}</td>
                    <td className="text-faint"><ChevronRight size={16} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Drawer open={selectedId !== null} onClose={() => setSelectedId(null)} title="Subscription" subtitle={s ? <AddressPill address={s.subscriberWallet} /> : "Loading…"}>
        {detailLoading || !s ? (
          <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[17px] font-semibold text-ink">{s.planName}</div>
                <div className="mt-0.5 text-[13px] text-muted">{s.amount ? `${formatAmount(s.amount)} ${s.token}` : ""} per period</div>
              </div>
              <StatusBadge status={s.status} />
            </div>

            {s.status === "past_due" ? (
              <div className="rounded-[12px] border border-warning/30 bg-warning/10 p-4 text-[13px] leading-relaxed text-warning">
                This subscription is past due after {s.dunningAttempts} failed attempts. Recurla keeps retrying automatically every 72 hours. The subscriber can top up their wallet and you can retry now.
              </div>
            ) : null}
            {s.status === "canceled" ? (
              <div className="rounded-[12px] border border-subtle bg-elevated p-4 text-[13px] text-muted">
                Canceled {s.canceledAt ? formatDate(s.canceledAt, true) : ""}. No further charges will be made. If the subscriber canceled on-chain, they can reclaim rent from the portal after the paid period ends.
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              {[
                ["Next payment", s.status === "canceled" ? "—" : `${formatDate(s.nextChargeTs)} (${relativeTime(s.nextChargeTs)})`],
                ["Total paid", `${formatAmount(s.totalPaid)} ${s.token ?? ""}`],
                ["Started", formatDate(s.createdAt, true)],
                ["First payment", s.activatedAt ? formatDate(s.activatedAt, true) : "—"],
                ["Failed attempts (consecutive)", String(s.dunningAttempts)],
                ["Past due since", s.pastDueAt ? formatDate(s.pastDueAt, true) : "—"],
              ].map(([k, v]) => (
                <div key={k} className="rounded-[12px] border border-subtle bg-[#0e1117] p-3.5">
                  <div className="text-[11px] font-semibold tracking-wide text-faint uppercase">{k}</div>
                  <div className="mt-1 text-[13.5px] font-medium text-ink">{v}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-subtle bg-[#0e1117] px-3.5 py-3">
              <span className="text-[12px] text-faint">On-chain subscription PDA</span>
              <AddressPill address={s.onchainPubkey} />
            </div>

            <div className="flex flex-wrap gap-2.5">
              {s.status !== "canceled" ? (
                <>
                  <button className="btn-secondary flex-1" onClick={() => void retryNow()} disabled={busy !== null}>
                    {busy === "charge" ? <Spinner /> : <RefreshCw size={15} />} Retry payment now
                  </button>
                  <button className="btn-danger flex-1" onClick={() => setConfirmCancel(true)} disabled={busy !== null}>
                    <XCircle size={15} /> Cancel subscription
                  </button>
                </>
              ) : null}
            </div>

            <div>
              <h3 className="mb-2.5 text-[14px] font-semibold text-ink">Payment history</h3>
              {detail.payments.length === 0 ? (
                <div className="rounded-[12px] border border-subtle bg-[#0e1117] p-4 text-[13px] text-faint">No payment attempts yet.</div>
              ) : (
                <div className="overflow-hidden rounded-[12px] border border-subtle">
                  {detail.payments.map((p) => (
                    <div key={p.id} className="flex items-start justify-between gap-3 border-b border-subtle/70 bg-[#0e1117] px-3.5 py-3 last:border-b-0">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Amount amount={p.amount} token={s.token} />
                          <StatusBadge status={p.status} />
                          <span className="text-[11.5px] text-faint uppercase">{p.source} · attempt {p.attempt}</span>
                        </div>
                        <div className="mt-1 text-[12px] text-faint">{formatDate(p.createdAt, true)}</div>
                        {p.failureReason ? <div className="mt-1 text-[12px] break-words text-danger/90">{p.failureReason}</div> : null}
                      </div>
                      <div className="shrink-0 pt-0.5"><TxLink sig={p.txSig} /></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className={cn("text-[12px] leading-relaxed text-faint")}>
              Fee split per charge:{" "}
              {s.amount
                ? `${formatAmount((BigInt(s.amount) * 9901n) / 10000n)} ${s.token} to you, ${formatAmount(BigInt(s.amount) - (BigInt(s.amount) * 9901n) / 10000n)} ${s.token} platform fee.`
                : "—"}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmModal
        open={confirmCancel}
        onClose={() => { if (!busy) setConfirmCancel(false); }}
        onConfirm={() => void cancelSub()}
        title="Cancel this subscription?"
        confirmLabel="Cancel subscription"
        danger
        busy={busy === "cancel"}
      >
        <p>Recurla will stop charging this subscriber immediately. The on-chain delegation stays in place until the subscriber revokes it from the portal — Recurla will never pull from it again.</p>
      </ConfirmModal>
    </>
  );
}
