export interface InitIds {
  authorityExists: boolean;
  initId: number | null;
}
export type { InitIds as default };

/** Reads the subscriber's SubscriptionAuthority account state from chain (same call as the prepare API). */
export async function walletOnchainInitIds(wallet: string, mint: string): Promise<InitIds> {
  const { fetchAuthorityState } = await import("@/lib/solana/charge");
  const st = await fetchAuthorityState(wallet, mint);
  return { authorityExists: st.exists, initId: st.initId };
}
