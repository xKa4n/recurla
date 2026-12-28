/**
 * @recurla/shared — pure helpers shared by web, worker, tests and SDK.
 * No Node or browser specific imports here.
 */

/* ------------------------------------------------------------------ */
/* Fee model                                                           */
/* ------------------------------------------------------------------ */

/** Platform commission: 0.99% = 99 basis points. */
export const FEE_BPS = 99;
export const BPS_DENOMINATOR = 10_000n;

/**
 * Splits a gross charge amount (in base units) into platform fee and merchant
 * share. `fee = floor(amount * 99 / 10000)`, merchant receives the remainder —
 * rounding always favors the merchant, as specified in the brief (6.3).
 *
 * The two parts always add up to `amount`, which is what the Solana
 * Subscriptions program enforces per billing period (amount_pulled_in_period).
 */
export function computeFeeSplit(amount: bigint): { fee: bigint; merchantAmount: bigint } {
  if (amount < 0n) throw new Error("amount must be non-negative");
  const fee = (amount * BigInt(FEE_BPS)) / BPS_DENOMINATOR;
  return { fee, merchantAmount: amount - fee };
}

/**
 * Works out what is still owed in a billing period when part of the plan
 * amount was already pulled on-chain (e.g. the merchant pulled directly).
 * Convention: earlier pulls are attributed to the merchant share first, then
 * to the platform fee. Returns the remaining split to pull now.
 */
export function computeSplitForPull(periodAmount: bigint, alreadyPulled: bigint): { pullAmount: bigint; fee: bigint; merchantAmount: bigint } {
  const full = computeFeeSplit(periodAmount);
  const pulled = alreadyPulled <= 0n ? 0n : alreadyPulled >= periodAmount ? periodAmount : alreadyPulled;
  const merchantAlready = pulled < full.merchantAmount ? pulled : full.merchantAmount;
  const feeAlready = pulled - merchantAlready;
  const merchantAmount = full.merchantAmount - merchantAlready;
  const fee = full.fee - feeAlready;
  return { pullAmount: merchantAmount + fee, fee, merchantAmount };
}

/** Formats basis points as a percentage string, e.g. 99 -> "0.99%". */
export function formatFeePct(bps: number = FEE_BPS): string {
  const pct = (bps / 100).toFixed(2);
  return `${pct.replace(".", ",")}%`;
}

/* ------------------------------------------------------------------ */
/* Billing intervals                                                   */
/* ------------------------------------------------------------------ */

export type IntervalKey = "daily" | "weekly" | "monthly" | "yearly";

export interface IntervalDef {
  key: IntervalKey;
  label: string;
  seconds: number;
  /** Solana Subscriptions plans only support whole hours. */
  periodHours: number;
  short: string;
}

export const INTERVALS: Record<IntervalKey, IntervalDef> = {
  daily: { key: "daily", label: "Daily", seconds: 86_400, periodHours: 24, short: "day" },
  weekly: { key: "weekly", label: "Weekly", seconds: 604_800, periodHours: 168, short: "week" },
  // The on-chain program works in hours; "monthly" = 30 days, "yearly" = 365 days.
  monthly: { key: "monthly", label: "Monthly", seconds: 2_592_000, periodHours: 720, short: "month" },
  yearly: { key: "yearly", label: "Yearly", seconds: 31_536_000, periodHours: 8760, short: "year" },
};

export const INTERVAL_KEYS = Object.keys(INTERVALS) as IntervalKey[];

export function intervalFromSeconds(seconds: number): IntervalDef | null {
  return Object.values(INTERVALS).find((i) => i.seconds === seconds) ?? null;
}

export function intervalFromPeriodHours(hours: number): IntervalDef | null {
  return Object.values(INTERVALS).find((i) => i.periodHours === hours) ?? null;
}

export function isIntervalKey(v: unknown): v is IntervalKey {
  return typeof v === "string" && (INTERVAL_KEYS as string[]).includes(v);
}

/** Maximum plan period accepted by the on-chain program (hours). */
export const MAX_PLAN_PERIOD_HOURS = 8760;

/* ------------------------------------------------------------------ */
/* Tokens                                                              */
/* ------------------------------------------------------------------ */

export type TokenSymbol = "USDC" | "USDT";
export const TOKEN_DECIMALS = 6;
export const TOKEN_SYMBOLS: TokenSymbol[] = ["USDC", "USDT"];

export const MAINNET_MINTS: Record<TokenSymbol, string> = {
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
};

/** Well-known devnet test mints (Circle USDC devnet / devnet USDT). */
export const DEVNET_MINTS: Record<TokenSymbol, string> = {
  USDC: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
  USDT: "EJwZgeZrdC8TXTQbQBoL6bfuAnFUUy1PVCMB4DYPzVaS",
};

export function tokenSymbolForMint(mint: string, mints: Partial<Record<TokenSymbol, string>>): TokenSymbol | null {
  for (const sym of TOKEN_SYMBOLS) {
    if (mints[sym] && mints[sym] === mint) return sym;
  }
  return null;
}

/** Converts a human token amount ("9.99") to base units (9990000n). */
export function parseTokenAmount(input: string, decimals = TOKEN_DECIMALS): bigint {
  const clean = input.trim();
  if (!/^\d+(\.\d+)?$/.test(clean)) throw new Error("Invalid amount");
  const [whole, frac = ""] = clean.split(".");
  if (frac.length > decimals) throw new Error(`At most ${decimals} decimals`);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** Converts base units to a human string with fixed decimals ("9.99"). */
export function formatTokenAmount(baseUnits: bigint | string, decimals = TOKEN_DECIMALS, opts?: { trim?: boolean }): string {
  const v = BigInt(baseUnits);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const div = 10n ** BigInt(decimals);
  const whole = abs / div;
  const frac = (abs % div).toString().padStart(decimals, "0");
  const fracOut = opts?.trim ? frac.replace(/0+$/, "") : frac;
  return `${neg ? "-" : ""}${whole.toString()}${fracOut ? "." + fracOut : ""}`;
}

export function shortAddress(addr: string, chars = 4): string {
  if (!addr) return "";
  if (addr.length <= chars * 2 + 1) return addr;
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}

/* ------------------------------------------------------------------ */
/* Domain types                                                        */
/* ------------------------------------------------------------------ */

export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled";
export type PaymentStatus = "pending" | "success" | "failed";
export type PlanStatusDb = "active" | "paused";

export type WebhookEvent =
  | "subscription.created"
  | "payment.succeeded"
  | "payment.failed"
  | "subscription.past_due"
  | "subscription.canceled"
  | "webhook.test";

export const WEBHOOK_EVENTS: WebhookEvent[] = [
  "subscription.created",
  "payment.succeeded",
  "payment.failed",
  "subscription.past_due",
  "subscription.canceled",
];

/** Dunning schedule: after failure #1 retry in 24h, after #2 in 72h, after #3 -> past_due. */
export const DUNNING_RETRY_1_SECS = 86_400;
export const DUNNING_RETRY_2_SECS = 259_200;
export const DUNNING_PAST_DUE_RETRY_SECS = 259_200;
export const DUNNING_MAX_ATTEMPTS = 3;

/* ------------------------------------------------------------------ */
/* SIWS (Sign-In With Solana) message                                  */
/* ------------------------------------------------------------------ */

export interface SiwsInput {
  domain: string;
  address: string;
  statement: string;
  uri: string;
  chainId: string;
  nonce: string;
  issuedAt: string;
  expirationTime: string;
}

/** Builds a SIWS-style plain-text message (fields follow the SIWS spec). */
export function buildSiwsMessage(i: SiwsInput): string {
  return [
    `${i.domain} wants you to sign in with your Solana account:`,
    i.address,
    "",
    i.statement,
    "",
    `URI: ${i.uri}`,
    `Version: 1`,
    `Chain ID: ${i.chainId}`,
    `Nonce: ${i.nonce}`,
    `Issued At: ${i.issuedAt}`,
    `Expiration Time: ${i.expirationTime}`,
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

export function nowSecs(): number {
  return Math.floor(Date.now() / 1000);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function explorerTxUrl(sig: string, cluster: string): string {
  const base = `https://solscan.io/tx/${sig}`;
  return cluster === "mainnet-beta" ? base : `${base}?cluster=devnet`;
}

export function explorerAddressUrl(addr: string, cluster: string): string {
  const base = `https://solscan.io/account/${addr}`;
  return cluster === "mainnet-beta" ? base : `${base}?cluster=devnet`;
}
