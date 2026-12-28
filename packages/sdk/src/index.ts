/**
 * @recurla/sdk — official TypeScript client for Recurla.
 *
 *   import { Recurla } from "@recurla/sdk";
 *   const recurla = new Recurla({ apiKey: process.env.RECURLA_KEY! });
 *   const link = await recurla.checkout.createLink({ planId: "pl_abc" });
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface RecurlaOptions {
  apiKey: string;
  /** Defaults to https://recurla.com */
  baseUrl?: string;
  /** Optional custom fetch implementation (tests, proxies). */
  fetch?: typeof fetch;
}

export class RecurlaError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "RecurlaError";
  }
}

export interface PlanSummary {
  id: string;
  name: string;
  amount: string;
  token: string;
  intervalSecs: number;
  active: boolean;
}

export interface CheckoutLink {
  planId: string;
  /** Hosted checkout URL to share with the subscriber. */
  url: string;
  checkoutUrl: string;
  plan: PlanSummary;
}

export interface SubscriptionSummary {
  id: string;
  planId: string;
  planName?: string;
  subscriberWallet: string;
  onchainPubkey: string;
  status: "active" | "trialing" | "past_due" | "canceled";
  nextChargeTs: number;
  totalPaid: string;
  dunningAttempts: number;
  createdAt: number;
  [key: string]: unknown;
}

export interface PaymentSummary {
  id: string;
  subscriptionId: string;
  planId: string;
  planName?: string;
  subscriberWallet?: string;
  amount: string;
  fee: string;
  merchantAmount: string;
  status: "pending" | "success" | "failed";
  txSig: string | null;
  failureReason: string | null;
  source: string;
  attempt: number;
  createdAt: number;
  [key: string]: unknown;
}

export interface ListParams {
  status?: string;
  planId?: string;
  subscriptionId?: string;
  search?: string;
  limit?: number;
}

function qs(params?: ListParams): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export class Recurla {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: RecurlaOptions) {
    if (!options?.apiKey) throw new Error("Recurla: apiKey is required");
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl || "https://recurla.com").replace(/\/$/, "");
    this.fetchImpl = options.fetch ?? fetch;
  }

  private async request<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        ...(init?.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
      throw new RecurlaError(res.status, err?.code ?? "http_error", err?.message ?? `Recurla request failed (${res.status})`);
    }
    return data as T;
  }

  readonly checkout = {
    /** Creates (or returns) the hosted checkout link for one of your plans. */
    createLink: (input: { planId: string }): Promise<CheckoutLink> =>
      this.request<CheckoutLink>("/api/v1/checkout/links", { method: "POST", body: { planId: input.planId } }),
    /** Builds the checkout URL locally without an API call. */
    linkUrl: (input: { planId: string }): string => `${this.baseUrl}/pay/${encodeURIComponent(input.planId)}`,
  };

  readonly plans = {
    list: (): Promise<{ plans: (PlanSummary & Record<string, unknown>)[] }> => this.request("/api/v1/plans"),
  };

  readonly subscriptions = {
    list: (params?: ListParams): Promise<{ subscriptions: SubscriptionSummary[] }> =>
      this.request(`/api/v1/subscriptions${qs(params)}`),
  };

  readonly payments = {
    list: (params?: ListParams): Promise<{ payments: PaymentSummary[] }> => this.request(`/api/v1/payments${qs(params)}`),
  };
}

/**
 * Verifies the `X-Recurla-Signature` header (`t=<unix>,v1=<hex>`).
 * Signature = HMAC-SHA256(secret, `${t}.${rawBody}`). Rejects timestamps older
 * than `toleranceSecs` (default 5 minutes) and uses a constant-time compare.
 */
export function verifyWebhookSignature(secret: string, payload: string, header: string, toleranceSecs = 300, now = Math.floor(Date.now() / 1000)): boolean {
  if (!secret || !header || typeof payload !== "string") return false;
  const parts = Object.fromEntries(
    header
      .split(",")
      .map((p) => p.trim().split("="))
      .filter((p) => p.length === 2),
  ) as Record<string, string>;
  if (!parts.t || !parts.v1) return false;
  const ts = Number(parts.t);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > toleranceSecs) return false;
  const expected = createHmac("sha256", secret).update(`${parts.t}.${payload}`).digest();
  let received: Buffer;
  try {
    received = Buffer.from(parts.v1, "hex");
  } catch {
    return false;
  }
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Signs a webhook payload (useful for tests and local mock endpoints). */
export function signWebhookPayload(secret: string, payload: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const sig = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  return `t=${timestamp},v1=${sig}`;
}
