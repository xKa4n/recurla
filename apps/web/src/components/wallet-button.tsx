"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import type { WalletName } from "@solana/wallet-adapter-base";
import { Check, ChevronDown, LogOut, Wallet } from "lucide-react";
import { AddressPill, Modal, cn } from "@/components/ui";

/** Custom wallet connect button + modal (Phantom, Solflare, Backpack + any Wallet Standard wallet e.g. MetaMask Solana). */
export function ConnectWalletButton({ className, compact, variant = "secondary" }: { className?: string; compact?: boolean; variant?: "secondary" | "primary" }) {
  const { wallets, wallet, publicKey, connected, connecting, select, connect, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [menu]);

  const options = wallets.filter((w) => w.readyState === "Installed" || w.readyState === "Loadable" || w.adapter.name === wallet?.adapter.name);

  // select() updates React state asynchronously, so connect() runs in an effect
  // once the chosen adapter is the active wallet.
  useEffect(() => {
    if (!pending || !wallet) return;
    if (wallet.adapter.name !== pending) return;
    let alive = true;
    (async () => {
      try {
        await connect();
        if (alive) setOpen(false);
      } catch (e) {
        console.warn("[wallet connect]", e);
      } finally {
        if (alive) setPending(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [pending, wallet, connect]);

  function pick(name: string) {
    setPending(name);
    select(name as WalletName);
  }

  if (connected && publicKey) {
    return (
      <div className={cn("relative", className)} onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => setMenu((m) => !m)}
          className="flex items-center gap-2 rounded-full border border-white/80 bg-white/55 px-3 py-1.5 text-sm shadow-[inset_0_1px_0_#fff] transition-colors hover:border-white hover:bg-white/80"
        >
          <span className="h-2 w-2 rounded-full bg-success" />
          <span className="mono text-[13px] text-ink">{publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)}</span>
          <ChevronDown size={14} className="text-muted" />
        </button>
        {menu ? (
          <div className="animate-fade-up glass-panel absolute right-0 z-50 mt-2 w-64 !rounded-[14px] p-3">
            <div className="mb-2 text-[11px] font-semibold tracking-wide text-faint uppercase">{wallet?.adapter.name ?? "Wallet"}</div>
            <AddressPill address={publicKey.toBase58()} />
            <button
              type="button"
              onClick={() => {
                setMenu(false);
                void disconnect();
              }}
              className="mt-3 flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-[13px] text-muted transition-colors hover:bg-white/70 hover:text-ink"
            >
              <LogOut size={14} /> Disconnect
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={connecting} className={cn(variant === "primary" ? "btn-primary" : "btn-secondary", className)}>
        <Wallet size={15} />
        {compact ? "Connect" : connecting ? "Connecting…" : "Connect wallet"}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Connect a wallet" description="Phantom, Solflare, Backpack, MetaMask (Solana) and other Wallet Standard wallets." width="max-w-md">
        <div className="flex flex-col gap-2">
          {options.length === 0 ? (
            <div className="rounded-[12px] border border-subtle bg-elevated p-4 text-[13.5px] text-muted">
              No Solana wallet detected. Install{" "}
              <a className="text-accent2 underline" href="https://phantom.com" target="_blank" rel="noreferrer">
                Phantom
              </a>{" "}
              or{" "}
              <a className="text-accent2 underline" href="https://solflare.com" target="_blank" rel="noreferrer">
                Solflare
              </a>{" "}
              and refresh the page.
            </div>
          ) : (
            options.map((w) => (
              <button
                key={w.adapter.name}
                type="button"
                disabled={pending !== null || w.readyState === "NotDetected"}
                onClick={() => pick(w.adapter.name)}
                className="flex items-center gap-3 rounded-[12px] border border-subtle bg-elevated px-4 py-3 text-left transition-colors hover:border-accent/50 hover:bg-white/80 disabled:opacity-60"
              >
                {w.adapter.icon ? <img src={w.adapter.icon} alt="" className="h-7 w-7 rounded-[8px]" /> : <Wallet size={22} />}
                <span className="flex-1 text-sm font-semibold text-ink">{w.adapter.name}</span>
                {pending === w.adapter.name ? (
                  <span className="text-[12px] text-muted">Check your wallet…</span>
                ) : w.readyState === "Installed" ? (
                  <span className="inline-flex items-center gap-1 text-[12px] text-success">
                    <Check size={13} /> Detected
                  </span>
                ) : w.readyState === "Loadable" ? (
                  <span className="text-[12px] text-muted">Available</span>
                ) : (
                  <span className="text-[12px] text-faint">Not installed</span>
                )}
              </button>
            ))
          )}
        </div>
      </Modal>
    </>
  );
}
