"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { BellRing, Building2, Check, ShieldCheck, Trash2, Wallet } from "lucide-react";
import { AddressPill, ConfirmModal, PageHeader, Spinner, cn } from "@/components/ui";
import { useMerchant, type Merchant } from "@/components/app-shell";
import { ConnectWalletButton } from "@/components/wallet-button";
import { useChainConfig } from "@/components/providers";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";
import { signInWithSolana } from "@/lib/siws-client";

export default function SettingsPage() {
  const merchant = useMerchant();
  const config = useChainConfig();
  const toast = useToast();
  const router = useRouter();
  const { publicKey, signMessage, connected } = useWallet();

  const [name, setName] = useState(merchant.name);
  const [email, setEmail] = useState(merchant.email ?? "");
  const [notifyEmail, setNotifyEmail] = useState(merchant.notifyEmail);
  const [payoutWallet, setPayoutWallet] = useState(merchant.payoutWallet ?? merchant.wallet ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPayout, setSavingPayout] = useState(false);
  const [linking, setLinking] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const refreshMe = useCallback(async () => {
    try {
      const res = await apiFetch<{ merchant: Merchant }>("/api/me");
      setName(res.merchant.name);
      setEmail(res.merchant.email ?? "");
      setNotifyEmail(res.merchant.notifyEmail);
      setPayoutWallet(res.merchant.payoutWallet ?? res.merchant.wallet ?? "");
    } catch {
      /* ignore */
    }
  }, []);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiFetch("/api/me", { method: "PATCH", body: { name, email: email.trim() || null, notifyEmail } });
      toast.success("Profile saved");
      await refreshMe();
      router.refresh();
    } catch (err) {
      toast.error("Could not save profile", errorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePayout(e: FormEvent) {
    e.preventDefault();
    setSavingPayout(true);
    try {
      await apiFetch("/api/me", { method: "PATCH", body: { payoutWallet: payoutWallet.trim() } });
      toast.success("Payout wallet updated", "New plans will collect to this wallet. Existing plans keep the wallet they were created with.");
      await refreshMe();
    } catch (err) {
      toast.error("Could not update payout wallet", errorMessage(err));
    } finally {
      setSavingPayout(false);
    }
  }

  async function linkWallet() {
    if (!connected || !publicKey) {
      toast.info("Connect a wallet first");
      return;
    }
    setLinking(true);
    try {
      const res = await signInWithSolana({ publicKey, signMessage }, "link");
      if (res.merchant && !email && res.merchant.name) {
        toast.success("Wallet linked", "You can now publish plans on-chain.");
        window.location.reload();
      } else {
        toast.success("Wallet linked", "You can now publish plans on-chain.");
        await refreshMe();
        window.location.reload();
      }
    } catch (err) {
      toast.error("Could not link wallet", errorMessage(err));
    } finally {
      setLinking(false);
    }
  }

  async function deleteAccount() {
    if (deleteText !== "DELETE") return;
    setDeleting(true);
    try {
      await apiFetch("/api/me", { method: "DELETE", body: { confirm: "DELETE" } });
      toast.info("Account deleted");
      router.replace("/");
      router.refresh();
    } catch (err) {
      toast.error("Could not delete account", errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Business profile, payout wallet and account controls." />

      <div className="grid gap-5 xl:grid-cols-2">
        {/* PROFILE */}
        <section className="card p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="rounded-[10px] border border-subtle bg-elevated p-2 text-accent2"><Building2 size={17} /></span>
            <div>
              <h2 className="text-[16px] font-semibold text-ink">Business profile</h2>
              <p className="text-[12.5px] text-faint">Shown to subscribers on checkout and used for account notifications.</p>
            </div>
          </div>
          <form onSubmit={saveProfile} className="flex flex-col gap-4">
            <div>
              <label className="label" htmlFor="set-name">Business name</label>
              <input id="set-name" className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
            </div>
            <div>
              <label className="label" htmlFor="set-email">Notification e-mail</label>
              <input id="set-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="billing@yourcompany.com" />
              <p className="mt-1.5 text-[12px] text-faint">Used for past-due alerts. Subscriber receipts are sent through your own webhooks.</p>
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-[12px] border border-subtle bg-[#0e1117] p-3.5">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#14F195]" checked={notifyEmail} onChange={(e) => setNotifyEmail(e.target.checked)} />
              <span>
                <span className="flex items-center gap-1.5 text-[13.5px] font-medium text-ink"><BellRing size={14} /> E-mail me when a subscription becomes past due</span>
                <span className="mt-0.5 block text-[12px] text-faint">Sent after 3 failed charge attempts in a row. Dunning keeps retrying every 72 hours.</span>
              </span>
            </label>
            <div className="flex justify-end">
              <button type="submit" className="btn-primary" disabled={savingProfile}>{savingProfile ? <Spinner /> : <Check size={15} />} Save profile</button>
            </div>
          </form>
        </section>

        {/* PAYOUT WALLET */}
        <section className="card p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="rounded-[10px] border border-subtle bg-elevated p-2 text-accent2"><Wallet size={17} /></span>
            <div>
              <h2 className="text-[16px] font-semibold text-ink">Payout wallet</h2>
              <p className="text-[12.5px] text-faint">Where your 99.01% share is sent on every charge. Recurla never holds it.</p>
            </div>
          </div>
          <form onSubmit={savePayout} className="flex flex-col gap-4">
            <div>
              <label className="label" htmlFor="set-payout">Collection wallet address</label>
              <input id="set-payout" className="input mono text-[13px]" value={payoutWallet} onChange={(e) => setPayoutWallet(e.target.value)} placeholder="Solana wallet address" required spellCheck={false} />
              {merchant.payoutWallet ? (
                <div className="mt-2 flex items-center gap-2 text-[12.5px] text-faint">Current: <AddressPill address={merchant.payoutWallet} /></div>
              ) : null}
            </div>
            <div className="rounded-[12px] border border-warning/25 bg-warning/[0.07] p-3.5 text-[12.5px] leading-relaxed text-warning/90">
              The payout wallet is written into each plan on-chain when you create it. Changing it here affects <strong>new plans only</strong>; existing plans keep collecting to their original wallet. The platform fee wallet is fixed at 0.99% and cannot be changed by you.
            </div>
            <div className="flex justify-end">
              <button type="submit" className="btn-primary" disabled={savingPayout || payoutWallet.trim() === (merchant.payoutWallet ?? "")}>{savingPayout ? <Spinner /> : <Check size={15} />} Save payout wallet</button>
            </div>
          </form>
        </section>

        {/* SIGNING WALLET */}
        <section className="card p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span className="rounded-[10px] border border-subtle bg-elevated p-2 text-accent2"><ShieldCheck size={17} /></span>
            <div>
              <h2 className="text-[16px] font-semibold text-ink">Signing wallet</h2>
              <p className="text-[12.5px] text-faint">The wallet that proves your identity (SIWS) and signs plan creation.</p>
            </div>
          </div>
          {merchant.wallet ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-subtle bg-[#0e1117] p-4">
              <div>
                <div className="text-[12px] text-faint">Linked wallet</div>
                <div className="mt-1.5"><AddressPill address={merchant.wallet} chars={6} /></div>
              </div>
              <span className="badge border-success/30 bg-success/10 text-success"><Check size={12} /> Verified</span>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-[13.5px] leading-relaxed text-muted">You signed up with e-mail. Link a Solana wallet to publish plans and receive on-chain payments. We&apos;ll ask you to sign a message — no transaction, no fee.</p>
              <div className="flex flex-wrap items-center gap-2.5">
                <ConnectWalletButton />
                <button className="btn-primary" onClick={() => void linkWallet()} disabled={!connected || linking}>{linking ? <Spinner /> : <ShieldCheck size={15} />} Verify & link wallet</button>
              </div>
            </div>
          )}
        </section>

        {/* NETWORK INFO */}
        <section className="card p-5 sm:p-6">
          <h2 className="text-[16px] font-semibold text-ink">Network & program</h2>
          <p className="mt-0.5 text-[12.5px] text-faint">Recurla runs on Solana&apos;s native Subscriptions Delegation Program. No custom program is deployed.</p>
          <dl className="mt-4 space-y-3 text-[13px]">
            {[
              ["Network", config?.cluster ?? "—"],
              ["Program ID", config?.programId ?? "—"],
              ["Platform fee", `${((config?.feeBps ?? 99) / 100).toFixed(2)}% per successful charge`],
              ["Platform fee wallet", config?.feeWallet ?? "—"],
              ["Charges relayer (puller)", config?.relayer ?? "—"],
            ].map(([k, v]) => (
              <div key={k} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-subtle bg-[#0e1117] px-3.5 py-2.5">
                <dt className="text-muted">{k}</dt>
                <dd className="mono max-w-full truncate text-[12.5px] text-ink" title={v}>{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* DANGER ZONE */}
        <section className="card border-danger/25 p-5 sm:p-6 xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 text-[16px] font-semibold text-danger"><Trash2 size={16} /> Delete account</h2>
              <p className="mt-1 max-w-2xl text-[13px] text-muted">Permanently removes your profile, plans, subscribers, payments, API keys and webhooks from Recurla. On-chain plan accounts and existing delegations stay on Solana (only your wallet can manage them). This cannot be undone.</p>
            </div>
            <button className="btn-danger" onClick={() => { setDeleteText(""); setDeleteOpen(true); }}>Delete account…</button>
          </div>
        </section>
      </div>

      <ConfirmModal
        open={deleteOpen}
        onClose={() => { if (!deleting) setDeleteOpen(false); }}
        onConfirm={() => void deleteAccount()}
        title="Delete your Recurla account?"
        confirmLabel="Delete permanently"
        danger
        busy={deleting}
      >
        <p>This removes all Recurla data for <strong className="text-ink">{merchant.name}</strong> and signs you out. Automated charging stops immediately.</p>
        <label className="label mt-4" htmlFor="delete-confirm">Type DELETE to confirm</label>
        <input id="delete-confirm" className={cn("input mono")} value={deleteText} onChange={(e) => setDeleteText(e.target.value)} placeholder="DELETE" autoComplete="off" />
      </ConfirmModal>
    </>
  );
}
