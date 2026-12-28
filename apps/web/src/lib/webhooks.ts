import { createHmac, timingSafeEqual } from "node:crypto";
import { nowSecs } from "@recurla/shared";
import { db } from "@/lib/db";
import { newId } from "@/lib/ids";
import type { WebhookRow } from "@/lib/types";

export const SIGNATURE_HEADER = "X-Recurla-Signature";

/**
 * Stripe-style signature: `t=<unix>,v1=<hex hmac_sha256(secret, `${t}.${body}`)>`.
 * `webhooks.verifySignature` (and the exported SDK helper) recompute it.
 */
export function signWebhookPayload(secret: string, body: string, timestamp = nowSecs()): string {
  const sig = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

export function verifyWebhookSignature(secret: string, body: string, header: string, toleranceSecs = 300, now = nowSecs()): boolean {
  const parts = Object.fromEntries(
    header
      .split(",")
      .map((p) => p.trim().split("="))
      .filter((p) => p.length === 2),
  ) as Record<string, string>;
  if (!parts.t || !parts.v1) return false;
  const ts = Number(parts.t);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > toleranceSecs) return false;
  const expected = createHmac("sha256", secret).update(`${parts.t}.${body}`).digest();
  let got: Buffer;
  try {
    got = Buffer.from(parts.v1, "hex");
  } catch {
    return false;
  }
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export function validateWebhookUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  const isPrivate =
    host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".local") || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (isPrivate && process.env.NODE_ENV === "production" && process.env.ALLOW_PRIVATE_WEBHOOKS !== "1") return null;
  return u.toString();
}

export interface DispatchResult {
  webhookId: string;
  url: string;
  ok: boolean;
  status?: number;
  error?: string;
}

export interface WebhookEnvelope {
  id: string;
  event: string;
  createdAt: number;
  data: Record<string, unknown>;
}

/** Delivers an event to every active webhook of a merchant and logs each attempt. */
export async function dispatchEvent(
  merchantId: string,
  event: string,
  data: Record<string, unknown>,
  opts?: { webhookId?: string; now?: number; fetchImpl?: typeof fetch },
): Promise<DispatchResult[]> {
  const now = opts?.now ?? nowSecs();
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const hooks = await db<WebhookRow>(
    `SELECT * FROM webhooks WHERE merchant_id = $1 AND active = true ${opts?.webhookId ? "AND id = $2" : ""}`,
    opts?.webhookId ? [merchantId, opts.webhookId] : [merchantId],
  );
  const results: DispatchResult[] = [];
  for (const hook of hooks.rows) {
    const envelope: WebhookEnvelope = { id: newId("evt"), event, createdAt: now, data };
    const body = JSON.stringify(envelope);
    const signature = signWebhookPayload(hook.secret, body, now);
    let statusCode: number | null = null;
    let okFlag = false;
    let error: string | undefined;
    try {
      const res = await fetchImpl(hook.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "Recurla-Webhooks/1.0",
          [SIGNATURE_HEADER]: signature,
          "X-Recurla-Event": event,
          "X-Recurla-Delivery": envelope.id,
        },
        body,
        signal: AbortSignal.timeout(8000),
      });
      statusCode = res.status;
      okFlag = res.ok;
      if (!res.ok) error = `HTTP ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 300) : "delivery failed";
    }
    await db(
      `INSERT INTO webhook_logs (id, merchant_id, webhook_id, event, payload, response_code, ok, error, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [newId("whl"), merchantId, hook.id, event, body, statusCode, okFlag, error ?? null, now],
    );
    results.push({ webhookId: hook.id, url: hook.url, ok: okFlag, status: statusCode ?? undefined, error });
  }
  return results;
}
