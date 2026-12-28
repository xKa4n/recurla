"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  Info,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { ConnectWalletButton } from "@/components/wallet-button";
import { AddressPill, LogoMark, Spinner, TxLink, cn, formatAmount, formatDate } from "@/components/ui";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";
import { buildSubscribeIxs } from "@/lib/solana/client-tx";
import { signAndSendWalletTx } from "@/lib/wallet-tx";
import { INTERVALS, formatTokenAmount, parseTokenAmount } from "@recurla/shared";

export interface CheckoutPlan {
  id: string;
  name: string;
  description: string;
  merchantName: string;
  amount: string;
  token: string;
  mint: string;
  intervalSecs: number;
  periodHours: number;
  trialSecs: number;
  active: boolean;
}

interface PrepareResult {
  plan: { id: string; name: string; amount: string; token: string; intervalSecs: number; trialSecs: number; mint: string; onchainPubkey: string; onchainPlanId: string; ownerWallet: string; active: boolean; checkoutUrl: string };
  merchantName: string;
  alreadySubscribed: boolean;
  previousCanceled?: boolean;
  previousCanceledExpiresAt?: number | null;
  chain: {
    planPda: string;
    planId: string;
    ownerWallet: string;
    mint: string;
    amount: string;
    periodHours: number;
    createdAt: number;
    subscriptionPda: string;
    userAta: string;
    needsAta: boolean;
    authorityExists: boolean;
    authorityInitId: number | null;
  };
}

interface SubView {
  id: string;
  planId: string;
  subscriberWallet: string;
  onchainPubkey: string;
  status: "active" | "trialing" | "past_due" | "canceled";
  nextChargeTs: number;
  totalPaid: string;
  createdAt: number;
}

interface PayView {
  id: string;
  amount: string;
  fee: string;
  merchantAmount: string;
  status: "pending" | "success" | "failed";
  txSig: string | null;
  failureReason: string | null;
  createdAt: number;
}

type Phase = "idle" | "consent" | "preparing" | "signing" | "confirming" | "polling";

function periodWord(secs: number): string {
  return Object.values(INTERVALS).find((i) => i.seconds === secs)?.short ?? "period";
}

export function CheckoutClient({ plan }: { plan: CheckoutPlan }) {
  const toast = useToast();
  const { connection } = useConnection();
  const { publicKey, connected, signTransaction } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;

  const [phase, setPhase] = useState<Phase>("idle");
  const [sub, setSub] = useState<SubView | null>(null);
  const [payment, setPayment] = useState<PayView | null>(null);
  const [trial, setTrial] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const period = periodWord(plan.intervalSecs);
  const amountDisplay = formatTokenAmount(plan.amount, 6, { trim: true });
  const intervalDef = Object.values(INTERVALS).find((i) => i.seconds === plan.intervalSecs);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const startPolling = useCallback(
    (walletAddr: string) => {
      stopPolling();
      setPhase("polling");
      let attempts = 0;
      pollRef.current = setInterval(async () => {
        attempts += 1;
        try {
          const res = await apiFetch<{ subscription: SubView | null; payment: PayView | null }>(`/api/checkout/${plan.id}/status?wallet=${walletAddr}`);
          if (res.subscription) setSub(res.subscription);
          if (res.payment) setPayment(res.payment);
          if (res.payment && res.payment.status !== "pending") {
            stopPolling();
            setPhase("idle");
          }
        } catch {
          /* keep polling */
        }
        if (attempts >= 25) {
          stopPolling();
          setPhase("idle");
        }
      }, 2400);
    },
    [plan.id, stopPolling],
  );

  // On connect / reload: show the existing subscription instead of asking again.
  const loadExisting = useCallback(
    async (walletAddr: string) => {
      try {
        const res = await apiFetch<{ subscription: SubView | null; payment: PayView | null }>(`/api/checkout/${plan.id}/status?wallet=${walletAddr}`);
        if (res.subscription && res.subscription.status !== "canceled") {
          setSub(res.subscription);
          setPayment(res.payment);
          const hasPaid = res.subscription.totalPaid !== "0";
          setTrial(!hasPaid && res.subscription.status === "trialing");
          if (!hasPaid && res.subscription.status === "trialing") setPhase("idle");
          else if (res.payment?.status === "pending") startPolling(walletAddr);
        } else {
          // No subscription, or an old one that was canceled: show the subscribe UI again.
          setSub(null);
          setPayment(null);
        }
      } catch {
        /* ignore */
      }
    },
    [plan.id, startPolling],
  );

  useEffect(() => {
    setInitError(null);
    if (wallet && connected) void loadExisting(wallet);
    else {
      setSub(null);
      setPayment(null);
      stopPolling();
    }
    return () => stopPolling();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet, connected]);

  async function subscribe() {
    if (!publicKey || !wallet || !signTransaction) {
      toast.info("Connect a wallet first");
      return;
    }
    try {
      setNotice(null);
      setPhase("preparing");
      const prep = await apiFetch<PrepareResult>(`/api/checkout/${plan.id}/prepare`, { method: "POST", body: { wallet } });
      if (prep.previousCanceled) {
        setPhase("idle");
        setNotice(
          `You already canceled a subscription to this plan${prep.previousCanceledExpiresAt ? ` (access until ${formatDate(prep.previousCanceledExpiresAt)})` : ""}. ` +
            `Open the subscriber portal, close the old subscription with “Close & reclaim rent”, then come back here to subscribe again.`,
        );
        return;
      }
      if (!prep.alreadySubscribed) {
        setPhase("signing");
        const ixs = await buildSubscribeIxs({
          wallet,
          merchantWallet: prep.chain.ownerWallet,
          planId: prep.chain.planId,
          mint: prep.chain.mint,
          amount: prep.chain.amount,
          periodHours: prep.chain.periodHours,
          planCreatedAt: prep.chain.createdAt,
          userAta: prep.chain.userAta,
          needsAta: prep.chain.needsAta,
          authorityExists: prep.chain.authorityExists,
          authorityInitId: prep.chain.authorityInitId,
          subscriptionAuthorityPda: "",
        });
        // The wallet signs ONE transaction that approves the delegation and creates the subscription.
        await signAndSendWalletTx(connection, signTransaction, publicKey, ixs);
      }
      setPhase("confirming");
      const res = await apiFetch<{ subscription: SubView; payment: PayView | null; charge: { status: string; reason?: string } | null }>(`/api/checkout/${plan.id}/confirm`, {
        method: "POST",
        body: { wallet },
      });
      setSub(res.subscription);
      setPayment(res.payment);
      setTrial(!res.payment && res.subscription.status === "trialing");
      if (res.payment?.status === "pending" || res.charge?.status === "busy" || (res.charge?.status === "failed" && res.charge.reason === "timeout")) {
        startPolling(wallet);
      } else {
        setPhase("idle");
      }
      if (res.payment?.status === "success") toast.success("Payment received", `${formatAmount(res.payment.amount)} ${plan.token} collected.`);
    } catch (e) {
      setPhase("consent");
      toast.error("Subscription failed", errorMessage(e));
    }
  }

  const busy = phase === "preparing" || phase === "signing" || phase === "confirming";
  const isSubscribed = sub !== null && phase !== "consent" && !busy;
  const showSuccess = isSubscribed;

  if (!plan.active) {
    return (
      <Shell plan={plan}>
        <div className="text-center">
          <div className="mx-auto inline-flex rounded-[16px] border border-warning/30 bg-warning/10 p-4 text-warning"><CircleAlert size={26} /></div>
          <h1 className="mt-4 text-[22px] font-bold text-ink">Not accepting subscribers</h1>
          <p className="mt-2 text-[14px] text-muted">This plan is paused by the merchant. Please check back later or contact them directly.</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell plan={plan}>
      {showSuccess && sub ? (
        <SuccessView plan={plan} sub={sub} payment={payment} trial={trial} polling={phase === "polling"} onRefresh={() => wallet && startPolling(wallet)} />
      ) : (
        <div className="animate-fade-up">
          <div className="flex items-start gap-3">
            <div className="gradient-bg flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-[18px] font-bold text-[#07110c]">
              {plan.merchantName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] text-faint">Subscribe to</div>
              <h1 className="truncate text-[19px] font-semibold text-ink">{plan.name}</h1>
              <div className="text-[13px] text-muted">by {plan.merchantName}</div>
            </div>
          </div>

          {plan.description ? <p className="mt-4 text-[14px] leading-relaxed text-muted">{plan.description}</p> : null}

          <div className="mt-5 rounded-[14px] border border-subtle bg-[#0e1117] p-5">
            <div className="text-[12px] font-semibold tracking-wide text-faint uppercase">You pay</div>
            <div className="mt-1 flex flex-wrap items-end gap-2">
              <span className="tabular mono text-[36px] leading-none font-bold text-ink">{amountDisplay}</span>
              <span className="pb-1 text-[15px] font-semibold text-muted">{plan.token}</span>
              <span className="pb-1 text-[13px] text-faint">every {period}</span>
            </div>
            {plan.trialSecs > 0 ? (
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/15 px-3 py-1 text-[12.5px] font-medium text-[#c4a1ff]">
                <Sparkles size={13} /> {Math.round(plan.trialSecs / 86400)}-day free trial · first charge after the trial
              </div>
            ) : null}
            <div className="mt-4 grid gap-2 border-t border-subtle pt-4 text-[12.5px] text-muted">
              <div className="flex items-center gap-2"><ShieldCheck size={14} className="text-success" /> Non-custodial — funds go straight to the merchant&apos;s wallet</div>
              <div className="flex items-center gap-2"><CalendarClock size={14} className="text-accent2" /> Renews every {intervalDef?.label.toLowerCase() ?? period} until you cancel</div>
              <div className="flex items-center gap-2"><Lock size={14} className="text-muted" /> One signature. No seed phrase, no private key.</div>
            </div>
          </div>

          {notice ? (
            <div className="animate-fade-up mt-6 rounded-[14px] border border-warning/35 bg-warning/[0.08] p-4 text-[13.5px] leading-relaxed text-warning">
              <div className="mb-1 flex items-center gap-2 font-semibold"><Info size={15} /> Previous subscription canceled</div>
              {notice}{" "}
              <Link href="/portal" className="font-semibold underline">Open subscriber portal</Link>
            </div>
          ) : null}

          {!connected ? (
            <div className="mt-6">
              <ConnectWalletButton className="w-full !py-3.5 !text-[15px]" />
              <p className="mt-3 text-center text-[12.5px] text-faint">Phantom, Solflare, Backpack, MetaMask (Solana) and other Solana wallets.</p>
            </div>
          ) : phase === "idle" && !busy ? (
            <div className="mt-6 flex flex-col gap-2.5">
              <button className="btn-primary w-full !py-3.5 !text-[15px]" onClick={() => setPhase("consent")}>
                Subscribe with {plan.token} <ArrowRight size={16} />
              </button>
              <div className="flex items-center justify-center gap-2 text-[12.5px] text-faint">
                Connected <AddressPill address={wallet!} link={false} />
              </div>
            </div>
          ) : null}

          {phase === "consent" ? (
            <div className="animate-fade-up mt-6 rounded-[14px] border border-accent/35 bg-accent/[0.07] p-5">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#c4a1ff]"><Info size={15} /> Permission request</div>
              <p className="mt-2.5 text-[14px] leading-relaxed text-ink">
                {plan.trialSecs > 0 ? (
                  <>After your {Math.round(plan.trialSecs / 86400)}-day trial, you allow Recurla to pull up to <strong>{amountDisplay} {plan.token}</strong> from your wallet every {period} for <strong>{plan.merchantName}</strong>.</>
                ) : (
                  <>You allow Recurla to pull up to <strong>{amountDisplay} {plan.token}</strong> from your wallet every {period} for <strong>{plan.merchantName}</strong>, starting with the first payment right now.</>
                )}{" "}
                You can cancel anytime from the subscriber portal.
              </p>
              <ul className="mt-3 space-y-1.5 text-[12.5px] text-muted">
                <li>• 99.01% goes directly to {plan.merchantName}, 0.99% is the Recurla fee — enforced on-chain.</li>
                <li>• The approval is limited to this amount per period; Recurla cannot pull more or send it elsewhere.</li>
                <li>• Your wallet will ask you to sign one transaction.</li>
              </ul>
              <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                <button className="btn-primary flex-1 !py-3" onClick={() => void subscribe()}>
                  Allow &amp; subscribe <ArrowRight size={15} />
                </button>
                <button className="btn-secondary flex-1 !py-3" onClick={() => setPhase("idle")}>Cancel</button>
              </div>
            </div>
          ) : null}

          {busy ? (
            <div className="mt-6 flex flex-col gap-3 rounded-[14px] border border-subtle bg-[#0e1117] p-5">
              {[
                ["preparing", "Preparing your subscription…"],
                ["signing", "Waiting for your wallet signature…"],
                ["confirming", "Confirming on Solana and collecting the first payment…"],
              ].map(([key, label]) => {
                const order = ["preparing", "signing", "confirming"];
                const activeIdx = order.indexOf(phase);
                const idx = order.indexOf(key);
                const done = activeIdx > idx;
                const current = activeIdx === idx;
                return (
                  <div key={key} className={cn("flex items-center gap-2.5 text-[13.5px]", done ? "text-success" : current ? "text-ink" : "text-faint")}>
                    {done ? <CheckCircle2 size={16} /> : current ? <Spinner /> : <span className="h-4 w-4 rounded-full border border-subtle" />}
                    {label}
                  </div>
                );
              })}
              <p className="text-[12px] text-faint">Keep this page open. Nothing is charged until you approve it in your wallet.</p>
            </div>
          ) : null}
          {initError ? <p className="mt-3 text-[13px] text-danger">{initError}</p> : null}
        </div>
      )}
    </Shell>
  );
}

function SuccessView({
  plan,
  sub,
  payment,
  trial,
  polling,
  onRefresh,
}: {
  plan: CheckoutPlan;
  sub: SubView;
  payment: PayView | null;
  trial: boolean;
  polling: boolean;
  onRefresh: () => void;
}) {
  const failed = payment?.status === "failed";
  const pending = payment?.status === "pending" || polling;
  const succeeded = payment?.status === "success";
  const isFirstPayment = !payment || BigInt(sub.totalPaid) <= BigInt(payment.amount);
  return (
    <div className="animate-fade-up text-center">
      <div className={cn("mx-auto inline-flex rounded-full p-3.5", failed ? "border border-warning/35 bg-warning/10 text-warning" : "border border-success/30 bg-success/10 text-success")}>
        {failed ? <CircleAlert size={30} /> : <BadgeCheck size={30} />}
      </div>
      <h1 className="mt-4 text-[26px] font-bold tracking-[-0.4px] text-ink">{failed ? "You're subscribed — payment pending" : "You're subscribed!"}</h1>
      <p className="mt-1.5 text-[14px] text-muted">
        {plan.name} · {plan.merchantName}
      </p>

      <div className="mt-5 rounded-[14px] border border-subtle bg-[#0e1117] p-4 text-left">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-muted">{isFirstPayment ? "First payment" : "Latest payment"}</span>
          {trial && !payment ? (
            <span className="badge border-accent/40 bg-accent/15 text-[#c4a1ff]">Free trial</span>
          ) : succeeded ? (
            <span className="badge border-success/30 bg-success/10 text-success">Paid</span>
          ) : failed ? (
            <span className="badge border-warning/40 bg-warning/10 text-warning">Failed</span>
          ) : (
            <span className="badge border-subtle bg-elevated text-muted"><Spinner size={11} /> {pending ? "Confirming…" : "Pending"}</span>
          )}
        </div>
        {succeeded && payment ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span className="mono text-[15px] font-semibold text-ink">{formatAmount(payment.amount)} {plan.token}</span>
            <TxLink sig={payment.txSig} />
          </div>
        ) : null}
        {failed ? (
          <div className="mt-2 text-[13px] leading-relaxed text-muted">
            <p>Your subscription is active, but the first charge could not be collected ({payment?.failureReason?.includes("insufficient") ? "insufficient balance" : "the transaction failed"}).</p>
            <p className="mt-1.5">Top up your wallet with {plan.token} on Solana. Recurla retries automatically — first after 24 hours, then 72 hours — and your access starts as soon as the payment succeeds.</p>
            {payment?.txSig ? <div className="mt-1.5">Transaction: <TxLink sig={payment.txSig} /></div> : null}
          </div>
        ) : null}
        {trial && !payment ? (
          <div className="mt-2 text-[13px] leading-relaxed text-muted">
            Your trial is active. The first charge of {formatAmount(plan.amount)} {plan.token} happens on {formatDate(sub.nextChargeTs)}. Make sure your wallet holds {plan.token} on Solana by then.
          </div>
        ) : null}
        {pending && !failed ? <div className="mt-2 text-[13px] text-muted">Waiting for the payment to confirm on Solana. This usually takes a few seconds…</div> : null}
      </div>

      <div className="mt-4 flex flex-col gap-2.5">
        <Link href={`/portal?wallet=${sub.subscriberWallet}`} className="btn-primary w-full !py-3">
          <UserRound size={16} /> Open subscriber portal
        </Link>
        {failed || pending ? (
          <button className="btn-secondary w-full" onClick={onRefresh}><RefreshCw size={14} /> Refresh status</button>
        ) : null}
      </div>
      <p className="mt-4 text-[12px] leading-relaxed text-faint">
        Manage or cancel this subscription anytime from the portal — no need to come back here. Next payment: {sub.status === "trialing" ? "after the trial" : formatDate(sub.nextChargeTs)}.
      </p>
    </div>
  );
}

function Shell({ plan, children }: { plan: CheckoutPlan; children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col">
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[460px] w-[760px] -translate-x-1/2 rounded-full bg-accent/15 blur-[130px]" />
      <header className="relative z-10 mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-5">
        <Link href="/" className="inline-flex items-center gap-2">
          <LogoMark size={26} />
          <span className="text-[15px] font-bold text-ink">Recurla</span>
        </Link>
        <Link href="/portal" className="text-[13px] text-muted transition-colors hover:text-ink">Subscriber portal ↗</Link>
      </header>
      <main className="relative z-10 flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:pt-12">
        <div className="gradient-border w-full max-w-[480px] rounded-[22px] p-[1px] shadow-[0_30px_90px_-40px_rgba(153,69,255,0.55)]">
          <div className="rounded-[21px] bg-surface p-6 sm:p-7">{children}</div>
        </div>
      </main>
      <footer className="relative z-10 mx-auto w-full max-w-5xl px-5 pb-8 text-center text-[12px] leading-relaxed text-faint">
        Secured by Solana&apos;s native Subscriptions program · Non-custodial ·{" "}
        <Link href="/docs" className="underline hover:text-muted">How it works</Link>
        <div className="mt-1.5">
          {plan.merchantName} receives 99.01% of every charge directly in their wallet. Recurla charges a 0.99% fee.
        </div>
      </footer>
    </div>
  );
}

// re-export for convenience in tests
export const __checkoutHelpers = { parseTokenAmount };
