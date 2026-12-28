"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Check, Copy, Layers, Pause, Pencil, Play, Plus, QrCode, Users, Wallet } from "lucide-react";
import {
  AddressPill,
  ConfirmModal,
  EmptyState,
  Modal,
  PageHeader,
  Skeleton,
  Spinner,
  StatusBadge,
  cn,
  formatAmount,
} from "@/components/ui";
import { useMerchant } from "@/components/app-shell";
import { useChainConfig } from "@/components/providers";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";
import { buildCreatePlanIx } from "@/lib/solana/client-tx";
import { signAndSendWalletTx } from "@/lib/wallet-tx";
import { INTERVALS, INTERVAL_KEYS, computeFeeSplit, formatTokenAmount, parseTokenAmount, type IntervalKey, type TokenSymbol } from "@recurla/shared";

interface Plan {
  id: string;
  name: string;
  description: string;
  token: string;
  mint: string;
  amount: string;
  intervalSecs: number;
  periodHours: number;
  trialSecs: number;
  active: boolean;
  onchainPlanId: string;
  onchainPubkey: string;
  createdAt: number;
  checkoutUrl: string;
  activeSubscribers: number;
  mrr: string;
  totalCollected: string;
}

interface PrepareResponse {
  onchainPlanId: string;
  planPda: string;
  merchantWallet: string;
  payoutWallet: string;
  feeWallet: string;
  mint: string;
  token: TokenSymbol;
  amount: string;
  periodHours: number;
  destinations: string[];
  pullers: string[];
  metadataUri: string;
}

function intervalLabel(secs: number): string {
  const def = Object.values(INTERVALS).find((i) => i.seconds === secs);
  return def ? def.short : `${Math.round(secs / 86400)} days`;
}

function daysLabel(secs: number): string {
  return secs % 86400 === 0 ? `${secs / 86400} day${secs === 86400 ? "" : "s"}` : `${Math.round(secs / 3600)} hours`;
}

export default function PlansPage() {
  const merchant = useMerchant();
  const config = useChainConfig();
  const toast = useToast();
  const { connection } = useConnection();
  const { publicKey, signTransaction, connected } = useWallet();

  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [pausing, setPausing] = useState<Plan | null>(null);
  const [qrPlan, setQrPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);

  // create form
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("10");
  const [interval, setInterval] = useState<IntervalKey>("monthly");
  const [token, setToken] = useState<TokenSymbol>("USDC");
  const [trialDays, setTrialDays] = useState("0");
  const [step, setStep] = useState<string>("");

  // edit form
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ plans: Plan[] }>("/api/plans");
      setPlans(res.plans);
    } catch (e) {
      toast.error("Could not load plans", errorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new") === "1") setCreateOpen(true);
  }, []);

  const preview = useMemo(() => {
    try {
      const base = parseTokenAmount(amount || "0");
      const { fee, merchantAmount } = computeFeeSplit(base);
      return { base, fee, merchantAmount };
    } catch {
      return null;
    }
  }, [amount]);

  function resetForm() {
    setName("");
    setDescription("");
    setAmount("10");
    setInterval("monthly");
    setToken("USDC");
    setTrialDays("0");
    setStep("");
  }

  async function copy(value: string, label = "Checkout link copied") {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(label, value);
    } catch {
      toast.error("Could not copy", value);
    }
  }

  async function createPlan(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!config?.feeWallet) {
      toast.error("Chain configuration missing", "NEXT_PUBLIC_FEE_WALLET is not configured on the server.");
      return;
    }
    if (!connected || !publicKey || !signTransaction) {
      toast.error("Connect your wallet", "Plan creation is signed by the wallet linked to your account.");
      return;
    }
    if (!merchant.wallet || publicKey.toBase58() !== merchant.wallet) {
      toast.error("Wrong wallet connected", "Connect the wallet linked to your Recurla account to sign plan creation.");
      return;
    }
    let base: bigint;
    try {
      base = parseTokenAmount(amount);
    } catch (err) {
      toast.error("Invalid amount", errorMessage(err));
      return;
    }
    if (base < 1000n) {
      toast.error("Amount too small", "The minimum plan amount is 0.001.");
      return;
    }
    const trial = Math.max(0, Math.floor(Number(trialDays) || 0));
    setBusy(true);
    try {
      setStep("Preparing plan…");
      const body = { name: name.trim(), description: description.trim(), amount: base.toString(), interval, token, trialDays: trial };
      const prep = await apiFetch<PrepareResponse>("/api/plans", { method: "POST", body: { intent: "prepare", ...body } });
      setStep("Waiting for your wallet signature…");
      const ix = await buildCreatePlanIx({
        owner: publicKey.toBase58(),
        mint: prep.mint,
        planId: prep.onchainPlanId,
        amount: prep.amount,
        periodHours: prep.periodHours,
        destinations: prep.destinations,
        pullers: prep.pullers,
        metadataUri: prep.metadataUri,
      });
      setStep("Confirming on Solana…");
      const txSig = await signAndSendWalletTx(connection, signTransaction, publicKey, [ix]);
      setStep("Saving your plan…");
      const saved = await apiFetch<{ plan: Plan }>("/api/plans", {
        method: "POST",
        body: { intent: "confirm", ...body, onchainPlanId: prep.onchainPlanId, txSig },
      });
      toast.success("Plan is live", `${saved.plan.name} · ${saved.plan.checkoutUrl}`);
      setCreateOpen(false);
      resetForm();
      await load();
    } catch (err) {
      toast.error("Could not create plan", errorMessage(err));
    } finally {
      setBusy(false);
      setStep("");
    }
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      await apiFetch(`/api/plans/${editing.id}`, { method: "PATCH", body: { name: editName, description: editDescription } });
      toast.success("Plan updated");
      setEditing(null);
      await load();
    } catch (err) {
      toast.error("Could not update plan", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive() {
    if (!pausing) return;
    setBusy(true);
    try {
      const next = !pausing.active;
      await apiFetch(`/api/plans/${pausing.id}`, { method: "PATCH", body: { active: next } });
      toast.success(next ? "Plan resumed" : "Plan paused", next ? "New checkouts and automated charges are enabled again." : "New checkouts and automated charges are stopped. Existing subscriptions stay stored.");
      setPausing(null);
      await load();
    } catch (err) {
      toast.error("Could not update plan", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Plans"
        subtitle="Each plan lives on Solana and has its own checkout link. Amount, billing period and token are fixed on-chain — create a new plan to change them."
        actions={<button onClick={() => setCreateOpen(true)} className="btn-primary"><Plus size={16} /> New plan</button>}
      />

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[250px]" />)}</div>
      ) : plans.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Layers}
            title="No plans yet"
            message="Create your first subscription plan. You sign one transaction with your wallet; the checkout link appears instantly."
            action={<button className="btn-primary" onClick={() => setCreateOpen(true)}><Plus size={16} /> Create your first plan</button>}
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <div key={p.id} className={cn("card flex flex-col p-5", p.active ? "card-hover" : "opacity-80")}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-[17px] font-semibold text-ink">{p.name}</h3>
                  <p className="mt-0.5 line-clamp-2 min-h-[18px] text-[13px] text-muted">{p.description || "No description"}</p>
                </div>
                <StatusBadge status={p.active ? "active" : "paused"} />
              </div>

              <div className="mt-4 flex items-end gap-1.5">
                <span className="tabular mono text-[28px] leading-none font-bold text-ink">{formatTokenAmount(p.amount, 6, { trim: true })}</span>
                <span className="pb-0.5 text-[13px] font-semibold text-muted">{p.token} / {intervalLabel(p.intervalSecs)}</span>
              </div>
              {p.trialSecs > 0 ? <div className="mt-1.5 text-[12px] text-accent2">Free trial: {daysLabel(p.trialSecs)}</div> : null}

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-[12px] border border-subtle bg-[#0e1117] p-3">
                <div>
                  <div className="text-[10.5px] font-semibold tracking-wide text-faint uppercase">Subscribers</div>
                  <div className="tabular mt-1 text-[15px] font-semibold text-ink">{p.activeSubscribers}</div>
                </div>
                <div>
                  <div className="text-[10.5px] font-semibold tracking-wide text-faint uppercase">MRR</div>
                  <div className="tabular mono mt-1 text-[13px] font-semibold text-ink">{formatAmount(p.mrr, 0)}</div>
                </div>
                <div>
                  <div className="text-[10.5px] font-semibold tracking-wide text-faint uppercase">Collected</div>
                  <div className="tabular mono mt-1 text-[13px] font-semibold text-ink">{formatAmount(p.totalCollected, 0)}</div>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-1 rounded-[10px] border border-subtle bg-[#0e1117] py-1.5 pr-1 pl-3">
                <span className="mono min-w-0 flex-1 truncate text-[12px] text-muted">{p.checkoutUrl.replace(/^https?:\/\//, "")}</span>
                <button className="rounded-[8px] p-1.5 text-muted transition-colors hover:bg-elevated hover:text-ink" onClick={() => void copy(p.checkoutUrl)} title="Copy checkout link"><Copy size={14} /></button>
                <button className="rounded-[8px] p-1.5 text-muted transition-colors hover:bg-elevated hover:text-ink" onClick={() => setQrPlan(p)} title="Show QR code"><QrCode size={14} /></button>
              </div>

              <div className="mt-4 flex items-center gap-2 border-t border-subtle pt-4">
                <button
                  className="btn-secondary btn-sm flex-1"
                  onClick={() => {
                    setEditing(p);
                    setEditName(p.name);
                    setEditDescription(p.description);
                  }}
                >
                  <Pencil size={13} /> Edit
                </button>
                <button className="btn-secondary btn-sm flex-1" onClick={() => setPausing(p)}>
                  {p.active ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Resume</>}
                </button>
                <button className="btn-ghost btn-sm" onClick={() => void copy(p.checkoutUrl)} title="Copy checkout link"><Copy size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="mt-5 flex items-center gap-2 text-[12.5px] text-faint">
        <Users size={14} /> Pausing a plan stops new checkouts and all automated charges for it. Amount, interval and token are immutable on-chain; edit only changes the display name and description.
      </p>

      {/* CREATE MODAL */}
      <Modal open={createOpen} onClose={() => { if (!busy) { setCreateOpen(false); resetForm(); } }} title="New plan" description="Publish a subscription plan on Solana. Your wallet signs one transaction." width="max-w-xl">
        <form onSubmit={createPlan} className="flex flex-col gap-4">
          <div>
            <label className="label" htmlFor="plan-name">Plan name</label>
            <input id="plan-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Pro Membership" required maxLength={80} autoFocus />
          </div>
          <div>
            <label className="label" htmlFor="plan-desc">Description <span className="font-normal text-faint">(optional)</span></label>
            <textarea id="plan-desc" className="input min-h-[70px] resize-y" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What subscribers get" maxLength={500} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-1">
              <label className="label" htmlFor="plan-amount">Amount</label>
              <input id="plan-amount" className="input mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="10" required />
            </div>
            <div>
              <label className="label" htmlFor="plan-interval">Billing period</label>
              <select id="plan-interval" className="input" value={interval} onChange={(e) => setInterval(e.target.value as IntervalKey)}>
                {INTERVAL_KEYS.map((k) => <option key={k} value={k}>{INTERVALS[k].label}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="plan-token">Token</label>
              <select id="plan-token" className="input" value={token} onChange={(e) => setToken(e.target.value as TokenSymbol)}>
                <option value="USDC">USDC</option>
                <option value="USDT">USDT</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="plan-trial">Free trial <span className="font-normal text-faint">(days, optional)</span></label>
            <input id="plan-trial" className="input mono" type="number" min={0} max={365} value={trialDays} onChange={(e) => setTrialDays(e.target.value)} />
            <p className="mt-1.5 text-[12px] text-faint">Trials are managed off-chain: the first charge happens after the trial ends. Leave 0 for immediate billing.</p>
          </div>
          {preview && preview.base > 0n ? (
            <div className="rounded-[12px] border border-subtle bg-[#0e1117] p-4 text-[13px]">
              <div className="flex justify-between"><span className="text-muted">Subscriber pays</span><span className="mono font-semibold text-ink">{formatTokenAmount(preview.base, 6, { trim: true })} {token} / {INTERVALS[interval].short}</span></div>
              <div className="mt-1.5 flex justify-between"><span className="text-muted">You receive (99.01%)</span><span className="mono font-semibold text-success">{formatTokenAmount(preview.merchantAmount, 6, { trim: true })} {token}</span></div>
              <div className="mt-1.5 flex justify-between"><span className="text-muted">Recurla fee (0.99%)</span><span className="mono font-semibold text-[#c4a1ff]">{formatTokenAmount(preview.fee, 6, { trim: true })} {token}</span></div>
            </div>
          ) : null}
          {merchant.wallet ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-subtle bg-[#0e1117] px-4 py-3 text-[12.5px]">
              <span className="text-muted">Payout wallet</span>
              <AddressPill address={merchant.payoutWallet || merchant.wallet} />
            </div>
          ) : (
            <div className="rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[13px] text-warning">Link a wallet in Settings first — plans are published and signed by your wallet.</div>
          )}
          {step ? <div className="flex items-center gap-2 text-[13px] text-accent2"><Spinner /> {step}</div> : null}
          <div className="mt-1 flex justify-end gap-2.5">
            <button type="button" className="btn-secondary" onClick={() => { setCreateOpen(false); resetForm(); }} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy || !merchant.wallet}>
              {busy ? <Spinner /> : <Wallet size={15} />} {busy ? "Publishing…" : "Sign & publish plan"}
            </button>
          </div>
          {connected && merchant.wallet && publicKey && publicKey.toBase58() !== merchant.wallet ? (
            <p className="text-[12px] text-warning">The connected wallet ({publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)}) is not the wallet linked to this account. Switch wallets in your wallet extension before publishing.</p>
          ) : null}
        </form>
      </Modal>

      {/* EDIT MODAL */}
      <Modal open={editing !== null} onClose={() => { if (!busy) setEditing(null); }} title="Edit plan" description="Display name and description can be changed anytime. On-chain terms stay the same." width="max-w-lg">
        <form onSubmit={saveEdit} className="flex flex-col gap-4">
          <div>
            <label className="label" htmlFor="edit-name">Plan name</label>
            <input id="edit-name" className="input" value={editName} onChange={(e) => setEditName(e.target.value)} required maxLength={80} />
          </div>
          <div>
            <label className="label" htmlFor="edit-desc">Description</label>
            <textarea id="edit-desc" className="input min-h-[80px]" value={editDescription} onChange={(e) => setEditDescription(e.target.value)} maxLength={500} />
          </div>
          <div className="flex justify-end gap-2.5">
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy ? <Spinner /> : <Check size={15} />} Save changes</button>
          </div>
        </form>
      </Modal>

      {/* PAUSE CONFIRM */}
      <ConfirmModal
        open={pausing !== null}
        onClose={() => { if (!busy) setPausing(null); }}
        onConfirm={() => void toggleActive()}
        title={pausing?.active ? "Pause this plan?" : "Resume this plan?"}
        confirmLabel={pausing?.active ? "Pause plan" : "Resume plan"}
        danger={pausing?.active}
        busy={busy}
      >
        {pausing?.active ? (
          <p>New subscribers will see that <strong className="text-ink">{pausing.name}</strong> is not accepting sign-ups, and automated charges for its existing subscribers stop until you resume. You can resume anytime.</p>
        ) : (
          <p>New checkouts and automated charges for <strong className="text-ink">{pausing?.name}</strong> will be enabled again.</p>
        )}
      </ConfirmModal>

      {/* QR MODAL */}
      <Modal open={qrPlan !== null} onClose={() => setQrPlan(null)} title="Checkout QR code" description={qrPlan?.name} width="max-w-sm">
        {qrPlan ? (
          <div className="flex flex-col items-center gap-4">
            <div className="rounded-[16px] bg-[#EDF0F7] p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/qr?data=${encodeURIComponent(qrPlan.checkoutUrl)}`} alt={`QR code for ${qrPlan.name}`} width={240} height={240} className="h-[240px] w-[240px] rounded-[8px]" />
            </div>
            <div className="mono w-full truncate rounded-[10px] border border-subtle bg-[#0e1117] px-3 py-2 text-center text-[12.5px] text-muted">{qrPlan.checkoutUrl}</div>
            <button className="btn-primary w-full" onClick={() => void copy(qrPlan.checkoutUrl)}><Copy size={15} /> Copy checkout link</button>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
