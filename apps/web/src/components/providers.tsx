"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Buffer } from "buffer";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { BackpackWalletAdapter } from "@solana/wallet-adapter-backpack";
import { ToastProvider } from "@/components/toast";

// web3.js (wallet adapters, signing helpers) expects a global Buffer in the browser.
if (typeof window !== "undefined") {
  (window as unknown as { Buffer?: typeof Buffer }).Buffer ??= Buffer;
}

export const PUBLIC_CLUSTER = process.env.NEXT_PUBLIC_SOLANA_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet";
export const RPC_ENDPOINT =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ||
  (PUBLIC_CLUSTER === "mainnet-beta" ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com");

export interface ChainConfig {
  cluster: "devnet" | "mainnet-beta";
  programId: string;
  feeBps: number;
  feeWallet: string | null;
  relayer: string | null;
  mints: { USDC: string; USDT: string };
  rpcUrl: string;
  appUrl: string;
}

const ChainConfigContext = createContext<ChainConfig | null>(null);

export function useChainConfig(): ChainConfig | null {
  return useContext(ChainConfigContext);
}

export function ChainConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ChainConfig | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (alive && c) setConfig(c as ChainConfig);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return <ChainConfigContext.Provider value={config}>{children}</ChainConfigContext.Provider>;
}

export function Providers({ children }: { children: ReactNode }) {
  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter(), new BackpackWalletAdapter()],
    [],
  );
  return (
    <ConnectionProvider endpoint={RPC_ENDPOINT}>
      <WalletProvider wallets={wallets} autoConnect onError={(e) => console.warn("[wallet]", e?.message ?? e)}>
        <ChainConfigProvider>
          <ToastProvider>{children}</ToastProvider>
        </ChainConfigProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
