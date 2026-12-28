
export type Cluster = "devnet" | "mainnet-beta";

export function cluster(): Cluster {
  return process.env.NEXT_PUBLIC_SOLANA_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet";
}

export function rpcUrl(): string {
  const explicit = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
  if (explicit) return explicit;
  return cluster() === "mainnet-beta"
    ? "https://api.mainnet-beta.solana.com"
    : "https://api.devnet.solana.com";
}

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function usdcMint(): string {
  return (
    process.env.NEXT_PUBLIC_USDC_MINT ||
    process.env.USDC_MINT ||
    (cluster() === "mainnet-beta"
      ? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
      : "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU")
  );
}

export function usdtMint(): string {
  return (
    process.env.NEXT_PUBLIC_USDT_MINT ||
    process.env.USDT_MINT ||
    (cluster() === "mainnet-beta"
      ? "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
      : "EJwZgeZrdC8TXTQbQBoL6bfuAnFUUy1PVCMB4DYPzVaS")
  );
}

export function mintForToken(token: "USDC" | "USDT"): string {
  return token === "USDC" ? usdcMint() : usdtMint();
}

export function publicMints(): { USDC: string; USDT: string } {
  return { USDC: usdcMint(), USDT: usdtMint() };
}

/** Platform fee wallet (public key). Must be set via NEXT_PUBLIC_FEE_WALLET. */
export function feeWallet(): string {
  const w = process.env.NEXT_PUBLIC_FEE_WALLET || process.env.FEE_WALLET;
  if (!w) throw new Error("NEXT_PUBLIC_FEE_WALLET is not configured");
  return w;
}

export function cronSecret(): string {
  return process.env.CRON_SECRET || "";
}

export function heliusWebhookSecret(): string {
  return process.env.HELIUS_WEBHOOK_SECRET || "";
}

export function dunningConfig() {
  return {
    retry1: Number(process.env.DUNNING_RETRY_1_SECS ?? 86_400),
    retry2: Number(process.env.DUNNING_RETRY_2_SECS ?? 259_200),
    pastDueRetry: Number(process.env.DUNNING_PAST_DUE_RETRY_SECS ?? 259_200),
  };
}

export function explorerCluster(): string {
  return cluster();
}
