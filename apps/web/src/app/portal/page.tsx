"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { CalendarClock, CheckCircle2, History, LogOut, RefreshCw, ShieldCheck, Undo2, XCircle } from "lucide-react";
import { ConnectWalletButton } from "@/components/wallet-button";
import { AddressPill, ConfirmModal, Logo, Spinner, StatusBadge, TxLink, cn, formatAmount, formatDate, relativeTime } from "@/components/ui";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";
import { signInWithSolana } from "@/lib/siws-client";
import { buildCancelSubscriptionIx, buildRevokeSubscriptionIx } from "@/lib/solana/client-tx";
import { signAndSendWalletTx } from "@/lib/wallet-tx";
import { INTERVALS } from "@recurla/shared";

interface PortalPayment {
  id: string;
  amount: string;
  fee: string;
  merchantAmount: string;
  status: "pending" | "success" | "failed";
  txSig: string | null;
  failureReason: string | null;
  createdAt: number;
}

interface PortalSubscription {
  id: string;
  planId: string;
  planName?: string;
  merchantName?: string;
  description: string;
  token?: string;
  amount?: string;
  intervalSecs?: number;
  subscriberWallet: string;
  onchainPubkey: string;
  planPda: string;
  planActive: boolean;
  status: "active" | "trialing" | "past_due" | "canceled";
  nextChargeTs: number;
  accessUntil: number | null;
  totalPaid: string;
  createdAt: number;
  canceledAt: number | null;
  payments: PortalPayment[];
}

function periodWord(secs?: number): string {
  return Object.values(INTERVALS).find((i) => i.seconds === secs)?.short ?? "period";
}

export default function PortalPage() {
  const toast = useToast();
  const { connection } = useConnection();
  const { publicKey, connected, signMessage, signTransaction } = useWallet();

  const [wallet, setWallet] = useState<string | null>(null);
  const [subs, setSubs] = useState<PortalSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [action, setAction] = useState<"cancel" | "revoke" | null>(null);
  const [target, setTarget] = useState<PortalSubscription | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const mounted = useRef(true);

  const loadSubs = useCallback(async () => {
    try {
      const res = await apiFetch<{ wallet: string; subscriptions: PortalSubscription[] }>("/api/portal/subscriptions");
      if (!mounted.current) return;
      setWallet(res.wallet);
      setSubs(res.subscriptions);
    } catch {
      if (mounted.current) {
        setWallet(null);
        setSubs([]);
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void loadSubs();
    return () => {
      mounted.current = false;
    };
  }, [loadSubs]);

  async function signIn() {
    if (!publicKey || !connected) {
      toast.info("Connect a wallet first");
      return;
    }
    setSigningIn(true);
    try {
      await signInWithSolana({ publicKey, signMessage }, "portal");
      toast.success("Signed in", "Showing subscriptions for your wallet.");
      await loadSubs();
    } catch (e) {
      toast.error("Sign-in failed", errorMessage(e));
    } finally {
      setSigningIn(false);
    }
  }

  async function signOut() {
    try {
      await apiFetch("/api/portal/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    setWallet(null);
    setSubs([]);
  }

  async function confirmAction() {
    if (!target || !action || !wallet || !publicKey || !signTransaction) return;
    setBusyId(target.id);
    try {
      if (action === "cancel") {
        const ix = await buildCancelSubscriptionIx({ wallet, planPda: target.planPda });
        await signAndSendWalletTx(connection, signTransaction, publicKey, [ix]);
        await apiFetch("/api/portal/cancel", { method: "POST", body: { subscriptionId: target.id } });
        toast.success("Subscription canceled", "You will not be charged again. Your access continues until the end of the paid period.");
      } else {
        const ix = await buildRevokeSubscriptionIx({ wallet, planPda: target.planPda, subscriptionPda: target.onchainPubkey });
        await signAndSendWalletTx(connection, signTransaction, publicKey, [ix]);
        toast.success("Subscription closed", "The on-chain delegation was removed and its rent returned to your wallet.");
      }
      setTarget(null);
      setAction(null);
      await loadSubs();
    } catch (e) {
      toast.error(action === "cancel" ? "Could not cancel" : "Could not close subscription", errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  const activeCount = useMemo(() => subs.filter((s) => s.status !== "canceled").length, [subs]);
  const now = Math.floor(Date.now() / 1000);

  return (
    <div className="relative min-h-screen">
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[760px] -translate-x-1/2 rounded-full bg-accent/15 blur-[130px]" />
      <header className="relative z-10 mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-5">
        <Logo />
        <div className="flex items-center gap-2">
          <Link href="/docs" className="btn-ghost btn-sm">Docs</Link>
          {wallet ? (
            <>
              <span className="hidden sm:inline-flex"><AddressPill address={wallet} link={false} /></span>
              <button className="btn-secondary btn-sm" onClick={() => void signOut()}><LogOut size={14} /> Sign out</button>
            </>
          ) : null}
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-5xl px-5 pt-8 pb-20">
        {loading ? (
          <div className="flex justify-center py-24 text-muted"><Spinner size={22} /></div>
        ) : !wallet ? (
          <div className="mx-auto max-w-md">
            <div className="card p-7 text-center sm:p-8">
              <div className="mx-auto inline-flex rounded-[14px] border border-subtle bg-elevated p-3 text-accent2"><ShieldCheck size={22} /></div>
              <h1 className="mt-4 text-[24px] font-bold tracking-[-0.4px] text-ink">Subscriber portal</h1>
              <p className="mt-2 text-[14px] leading-relaxed text-muted">See every subscription paid from your wallet, review charges and cancel anytime. Sign in by signing a message — it&apos;s free and proves the wallet is yours.</p>
              <div className="mt-6 flex flex-col gap-3">
                <ConnectWalletButton className="w-full !py-3" />
                <button className="btn-primary w-full !py-3" onClick={() => void signIn()} disabled={!connected || signingIn}>
                  {signingIn ? <Spinner /> : <ShieldCheck size={16} />} Sign in with Solana
                </button>
              </div>
              <p className="mt-4 text-[12px] text-faint">Your wallet only signs a text message. No transaction, no fee, no private key.</p>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-[28px] font-bold tracking-[-0.4px] text-ink">Your subscriptions</h1>
                <p className="mt-1.5 text-[14px] text-muted">
                  {subs.length === 0 ? "No subscriptions found for this wallet." : `${subs.length} subscription${subs.length === 1 ? "" : "s"} · ${activeCount} active`}
                </p>
              </div>
              <button className="btn-secondary btn-sm" onClick={() => void loadSubs()}><RefreshCw size={14} /> Refresh</button>
            </div>

            {subs.length === 0 ? (
              <div className="card flex flex-col items-center px-6 py-14 text-center">
                <div className="rounded-[14px] border border-subtle bg-elevated p-3.5 text-muted"><History size={22} /></div>
                <h2 className="mt-4 text-[17px] font-semibold text-ink">Nothing here yet</h2>
                <p className="mt-1.5 max-w-sm text-[13.5px] text-muted">Subscriptions you start with this wallet appear here. If you just subscribed, give it a few seconds and refresh.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {subs.map((s) => {
                  const isCanceled = s.status === "canceled";
                  const accessUntil = s.accessUntil ?? s.nextChargeTs;
                  const canRevoke = isCanceled && now >= accessUntil;
                  const open = expanded[s.id] ?? false;
                  const failed = s.payments.find((p) => p.status === "failed");
                  return (
                    <div key={s.id} className="card p-5 sm:p-6">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-[12px] font-semibold tracking-wide text-faint uppercase">{s.merchantName || "Merchant"}</div>
                          <h2 className="mt-1 text-[19px] font-semibold text-ink">{s.planName}</h2>
                          {s.description ? <p className="mt-1 max-w-xl text-[13px] text-muted">{s.description}</p> : null}
                          <div className="mt-3 flex flex-wrap items-baseline gap-1.5">
                            <span className="mono tabular text-[22px] font-bold text-ink">{formatAmount(s.amount)}</span>
                            <span className="text-[13px] font-semibold text-muted">{s.token} / {periodWord(s.intervalSecs)}</span>
                          </div>
                        </div>
                        <StatusBadge status={s.status} />
                      </div>

                      <div className="mt-4 grid gap-3 sm:grid-cols-3">
                        <div className="rounded-[12px] border border-subtle bg-[#0e1117] p-3.5">
                          <div className="text-[11px] font-semibold tracking-wide text-faint uppercase">{isCanceled ? "Access until" : s.status === "trialing" ? "First charge" : "Next payment"}</div>
                          <div className="mt-1 text-[13.5px] font-medium text-ink">{isCanceled ? formatDate(accessUntil) : formatDate(s.nextChargeTs)}</div>
                          <div className="mt-0.5 text-[12px] text-faint">{isCanceled ? (canRevoke ? "period ended" : relativeTime(accessUntil)) : relativeTime(s.nextChargeTs)}</div>
                        </div>
                        <div className="rounded-[12px] border border-subtle bg-[#0e1117] p-3.5">
                          <div className="text-[11px] font-semibold tracking-wide text-faint uppercase">Total paid</div>
                          <div className="mono mt-1 text-[13.5px] font-medium text-ink">{formatAmount(s.totalPaid)} {s.token}</div>
                          <div className="mt-0.5 text-[12px] text-faint">since {formatDate(s.createdAt)}</div>
                        </div>
                        <div className="rounded-[12px] border border-subtle bg-[#0e1117] p-3.5">
                          <div className="text-[11px] font-semibold tracking-wide text-faint uppercase">Subscription account</div>
                          <div className="mt-1.5"><AddressPill address={s.onchainPubkey} /></div>
                        </div>
                      </div>

                      {s.status === "past_due" ? (
                        <div className="mt-4 rounded-[12px] border border-warning/30 bg-warning/10 p-3.5 text-[13px] leading-relaxed text-warning">
                          Your last payment{plural(s.payments)} could not be collected{s.payments.filter((p) => p.status === "failed").length > 1 ? ` (${s.payments.filter((p) => p.status === "failed").length} attempts)` : ""}. Top up {s.token} in this wallet — Recurla retries automatically. {failed?.failureReason?.includes("insufficient") ? "The last error was insufficient balance." : ""}
                        </div>
                      ) : null}
                      {isCanceled ? (
                        <div className="mt-4 rounded-[12px] border border-subtle bg-elevated p-3.5 text-[13px] leading-relaxed text-muted">
                          Canceled{s.canceledAt ? ` on ${formatDate(s.canceledAt, true)}` : ""}. No further charges will be made. You keep access until <strong className="text-ink">{formatDate(accessUntil)}</strong>.
                          {canRevoke ? " The paid period is over — you can now close the on-chain subscription and reclaim its rent." : " After that date you can close the on-chain subscription and reclaim its rent below."}
                        </div>
                      ) : null}

                      <div className="mt-4 flex flex-wrap items-center gap-2.5">
                        {!isCanceled ? (
                          <button
                            className="btn-danger btn-sm"
                            onClick={() => {
                              setTarget(s);
                              setAction("cancel");
                            }}
                          >
                            <XCircle size={14} /> Cancel subscription
                          </button>
                        ) : null}
                        {canRevoke ? (
                          <button
                            className="btn-secondary btn-sm"
                            onClick={() => {
                              setTarget(s);
                              setAction("revoke");
                            }}
                          >
                            <Undo2 size={14} /> Close &amp; reclaim rent
                          </button>
                        ) : null}
                        <button className="btn-ghost btn-sm ml-auto" onClick={() => setExpanded((e) => ({ ...e, [s.id]: !open }))}>
                          <History size={14} /> Payment history ({s.payments.length}) {open ? "▲" : "▼"}
                        </button>
                      </div>

                      {open ? (
                        <div className="animate-fade-up mt-3 overflow-hidden rounded-[12px] border border-subtle">
                          {s.payments.length === 0 ? (
                            <div className="bg-[#0e1117] p-4 text-[13px] text-faint">No charges yet.</div>
                          ) : (
                            s.payments.map((p) => (
                              <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle/70 bg-[#0e1117] px-4 py-3 last:border-b-0">
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="mono text-[14px] font-semibold text-ink">{formatAmount(p.amount)} {s.token}</span>
                                    <StatusBadge status={p.status} />
                                  </div>
                                  <div className="mt-1 text-[12px] text-faint">{formatDate(p.createdAt, true)} · {formatAmount(p.merchantAmount)} {s.token} to merchant · {formatAmount(p.fee)} {s.token} fee</div>
                                  {p.failureReason ? <div className="mt-1 max-w-md text-[12px] break-words text-danger/85">{p.failureReason}</div> : null}
                                </div>
                                <TxLink sig={p.txSig} />
                              </div>
                            ))
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}

            <p className="mt-6 flex items-start gap-2 text-[12.5px] leading-relaxed text-faint">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
              Canceling revokes your approval at the end of the current billing period — the on-chain program then rejects any further charge. Recurla can only pull up to your plan&apos;s amount per period, and only to the merchant and platform fee wallets.
            </p>
          </>
        )}
      </main>

      <ConfirmModal
        open={target !== null && action !== null}
        onClose={() => {
          if (!busyId) {
            setTarget(null);
            setAction(null);
          }
        }}
        onConfirm={() => void confirmAction()}
        title={action === "cancel" ? "Cancel this subscription?" : "Close the subscription account?"}
        confirmLabel={action === "cancel" ? "Sign & cancel" : "Sign & close"}
        danger={action === "cancel"}
        busy={busyId !== null}
      >
        {action === "cancel" && target ? (
          <div className="space-y-2.5">
            <p>
              <strong className="text-ink">{target.planName}</strong> ({formatAmount(target.amount)} {target.token} / {periodWord(target.intervalSecs)})
            </p>
            <p>Your wallet will sign one transaction. No future payments will be taken. You keep access until <strong className="text-ink">{formatDate(target.accessUntil ?? target.nextChargeTs)}</strong>, the end of the period you already paid for.</p>
            <div className="flex items-center gap-2 text-[12.5px] text-faint"><CalendarClock size={14} /> You can close the on-chain account and reclaim rent after that date.</div>
          </div>
        ) : (
          <p>Your wallet will sign one transaction that closes the canceled subscription account on Solana and returns its rent (SOL) to you. This does not move any USDC.</p>
        )}
      </ConfirmModal>
    </div>
  );
}

function plural(payments: PortalPayment[]): string {
  return payments.length === 1 ? "" : "";
}
