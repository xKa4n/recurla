import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, ok, readJson } from "@/lib/http";
import { newId, randomHex } from "@/lib/ids";
import { serializeWebhook } from "@/lib/serialize";
import { validateWebhookUrl } from "@/lib/webhooks";
import type { WebhookRow } from "@/lib/types";

/** GET /api/webhooks — list merchant webhook endpoints. */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const res = await db<WebhookRow>(`SELECT * FROM webhooks WHERE merchant_id = $1 ORDER BY created_at DESC`, [auth.merchant.id]);
  return ok({ webhooks: res.rows.map(serializeWebhook) });
}

/** POST /api/webhooks { url, active? } — register an endpoint; returns the HMAC signing secret. */
export async function POST(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  if (auth.via !== "session") return fail(403, "session_required", "Manage webhooks from the dashboard session");
  const body = await readJson<{ url?: string }>(req);
  const url = validateWebhookUrl(String(body?.url ?? "").trim());
  if (!url) return fail(400, "invalid_url", "Enter a valid public http(s) URL");
  const count = await db<{ n: unknown }>(`SELECT COUNT(*) AS n FROM webhooks WHERE merchant_id = $1`, [auth.merchant.id]);
  if (Number(count.rows[0]?.n ?? 0) >= 5) return fail(409, "too_many_webhooks", "At most 5 webhook endpoints per account");
  const now = Math.floor(Date.now() / 1000);
  const row: WebhookRow = {
    id: newId("whk"),
    merchant_id: auth.merchant.id,
    url,
    secret: `whsec_${randomHex(24)}`,
    active: true,
    created_at: String(now),
    updated_at: String(now),
  };
  await db(
    `INSERT INTO webhooks (id, merchant_id, url, secret, active, created_at, updated_at) VALUES ($1,$2,$3,$4,true,$5,$5)`,
    [row.id, row.merchant_id, row.url, row.secret, now],
  );
  return ok({ webhook: serializeWebhook(row) }, { status: 201 });
}
