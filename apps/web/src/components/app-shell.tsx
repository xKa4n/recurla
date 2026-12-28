"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CreditCard,
  ExternalLink,
  LayoutDashboard,
  Layers,
  LogOut,
  Plug,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import { ConnectWalletButton } from "@/components/wallet-button";
import { Logo, Spinner, cn } from "@/components/ui";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";

export interface Merchant {
  id: string;
  name: string;
  email: string | null;
  wallet: string | null;
  payoutWallet: string | null;
  feeBps: number;
  notifyEmail: boolean;
  createdAt: number;
  onboarded: boolean;
}

const MerchantContext = createContext<Merchant | null>(null);
export function useMerchant(): Merchant {
  const m = useContext(MerchantContext);
  if (!m) throw new Error("useMerchant must be used inside the app shell");
  return m;
}

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/app", label: "Overview", icon: LayoutDashboard },
  { href: "/app/plans", label: "Plans", icon: Layers },
  { href: "/app/subscribers", label: "Subscribers", icon: Users },
  { href: "/app/payments", label: "Payments", icon: CreditCard },
  { href: "/app/integration", label: "Integration", icon: Plug },
  { href: "/app/settings", label: "Settings", icon: Settings },
];

function NavLinks({ pathname }: { pathname: string }) {
  return (
    <>
      {NAV.map((item) => {
        const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[13.5px] font-medium transition-colors",
              active ? "bg-elevated text-ink shadow-[inset_0_0_0_1px_rgba(153,69,255,0.35)]" : "text-muted hover:bg-elevated/60 hover:text-ink",
            )}
          >
            <item.icon size={16} className={active ? "text-accent2" : ""} />
            {item.label}
          </Link>
        );
      })}
    </>
  );
}

function Onboarding({ merchant, onDone }: { merchant: Merchant; onDone: (m: Merchant) => void }) {
  const toast = useToast();
  const [name, setName] = useState(merchant.name);
  const [payout, setPayout] = useState(merchant.payoutWallet || merchant.wallet || "");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body: Record<string, unknown> = { name };
      if (payout.trim()) body.payoutWallet = payout.trim();
      const res = await apiFetch<{ merchant: Merchant }>("/api/me", { method: "PATCH", body });
      toast.success("You're all set", "Welcome to Recurla.");
      onDone(res.merchant);
    } catch (err) {
      toast.error("Could not save", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-12">
      <div aria-hidden className="pointer-events-none absolute -top-32 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-accent/15 blur-[120px]" />
      <div className="relative w-full max-w-lg">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <form onSubmit={submit} className="card p-7 sm:p-8">
          <div className="text-[12.5px] font-semibold tracking-[0.2px] text-accent2 uppercase">One last step</div>
          <h1 className="mt-2 text-[24px] font-bold tracking-[-0.4px] text-ink">Set up your business</h1>
          <p className="mt-1.5 text-[14px] text-muted">This is what subscribers see on your checkout page.</p>
          <div className="mt-6 flex flex-col gap-4">
            <div>
              <label className="label" htmlFor="ob-name">Business name</label>
              <input id="ob-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Game Studio" required maxLength={100} autoFocus />
            </div>
            <div>
              <label className="label" htmlFor="ob-wallet">Payout wallet (USDC/USDT is collected here)</label>
              <input id="ob-wallet" className="input mono" value={payout} onChange={(e) => setPayout(e.target.value)} placeholder="Your Solana wallet address" required />
              <p className="mt-1.5 text-[12px] text-faint">
                {merchant.wallet
                  ? "Defaults to the wallet you signed in with. You can change it later; existing plans keep the wallet they were created with."
                  : "Paste the Solana wallet where you want to receive payments. You'll link a signing wallet in Settings before creating plans."}
              </p>
            </div>
          </div>
          <button type="submit" className="btn-primary mt-6 w-full !py-3" disabled={busy}>
            {busy ? <Spinner /> : null} Continue to dashboard
          </button>
        </form>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ merchant: Merchant }>("/api/me");
      setMerchant(res.merchant);
    } catch {
      router.replace("/login");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function logout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    toast.info("Signed out");
    router.replace("/");
    router.refresh();
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted">
        <Spinner size={22} />
      </div>
    );
  }
  if (!merchant) return null;
  if (!merchant.onboarded) return <Onboarding merchant={merchant} onDone={setMerchant} />;

  return (
    <MerchantContext.Provider value={merchant}>
      <div className="flex min-h-screen">
        {/* Sidebar (desktop) */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col border-r border-subtle bg-[#0d1017] px-4 py-5 lg:flex">
          <div className="px-2"><Logo href="/app" subtitle="Merchant" /></div>
          <nav className="mt-7 flex flex-col gap-1">
            <NavLinks pathname={pathname} />
          </nav>
          <div className="mt-auto flex flex-col gap-2 border-t border-subtle pt-4">
            <div className="px-2 pb-1">
              <div className="truncate text-[13.5px] font-semibold text-ink">{merchant.name}</div>
              <div className="truncate text-[12px] text-faint">{merchant.email || (merchant.wallet ? `${merchant.wallet.slice(0, 6)}…${merchant.wallet.slice(-4)}` : "—")}</div>
            </div>
            <Link href="/docs" target="_blank" className="flex items-center gap-2 rounded-[10px] px-3 py-2 text-[13px] text-muted transition-colors hover:bg-elevated hover:text-ink">
              <ExternalLink size={14} /> Docs
            </Link>
            <button onClick={() => void logout()} className="flex items-center gap-2 rounded-[10px] px-3 py-2 text-left text-[13px] text-muted transition-colors hover:bg-elevated hover:text-ink">
              <LogOut size={14} /> Sign out
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col lg:pl-[236px]">
          {/* Mobile top bar */}
          <header className="sticky top-0 z-30 border-b border-subtle bg-canvas/85 backdrop-blur-xl lg:hidden">
            <div className="flex items-center justify-between px-4 py-3">
              <Logo href="/app" />
              <div className="flex items-center gap-2">
                <ConnectWalletButton compact />
                <button onClick={() => void logout()} className="btn-ghost btn-sm" aria-label="Sign out"><LogOut size={15} /></button>
              </div>
            </div>
            <nav className="scrollbar-thin flex gap-1 overflow-x-auto px-3 pb-2">
              {NAV.map((item) => {
                const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
                return (
                  <Link key={item.href} href={item.href} className={cn("shrink-0 rounded-[10px] px-3 py-1.5 text-[13px] font-medium", active ? "bg-elevated text-ink" : "text-muted")}>
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </header>

          {/* Desktop top bar */}
          <div className="hidden items-center justify-end gap-3 px-8 pt-6 lg:flex">
            <Link href="/portal" target="_blank" className="text-[13px] text-muted transition-colors hover:text-ink">Subscriber portal ↗</Link>
            <ConnectWalletButton />
          </div>

          <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">{children}</main>
        </div>
      </div>
    </MerchantContext.Provider>
  );
}
