import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, ok, readJson } from "@/lib/http";
import { randomHex } from "@/lib/ids";
import { serializeWebhook } from "@/lib/serialize";
import { validateWebhookUrl } from "@/lib/webhooks";
import type { WebhookRow } from "@/lib/types";

/** PATCH /api/webhooks/:id { url?, active? } */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const { id } = await ctx.params;
  const cur = (await db<WebhookRow>(`SELECT * FROM webhooks WHERE id = $1 AND merchant_id = $2`, [id, auth.merchant.id])).rows[0];
  if (!cur) return fail(404, "webhook_not_found", "Webhook not found");
  const body = await readJson<{ url?: string; active?: boolean; rotateSecret?: boolean }>(req);
  const url = body?.url ? validateWebhookUrl(String(body.url).trim()) : cur.url;
  if (!url) return fail(400, "invalid_url", "Enter a valid http(s) URL");
  const active = body?.active !== undefined ? Boolean(body.active) : cur.active;
  const secret = body?.rotateSecret ? `whsec_${randomHex(24)}` : cur.secret;
  await db(`UPDATE webhooks SET url = $2, active = $3, secret = $4, updated_at = $5 WHERE id = $1`, [
    id,
    url,
    active,
    secret,
    Math.floor(Date.now() / 1000),
  ]);
  const row = (await db<WebhookRow>(`SELECT * FROM webhooks WHERE id = $1`, [id])).rows[0];
  return ok({ webhook: serializeWebhook(row) });
}

/** DELETE /api/webhooks/:id */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const { id } = await ctx.params;
  const res = await db(`DELETE FROM webhooks WHERE id = $1 AND merchant_id = $2`, [id, auth.merchant.id]);
  if (res.rowCount === 0) return fail(404, "webhook_not_found", "Webhook not found");
  return ok({ deleted: true });
}
