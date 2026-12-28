import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { dispatchEvent } from "@/lib/webhooks";
import type { WebhookRow } from "@/lib/types";

/** POST /api/webhooks/:id/test — sends a signed `webhook.test` event to the endpoint. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const { id } = await ctx.params;
  const hook = (await db<WebhookRow>(`SELECT * FROM webhooks WHERE id = $1 AND merchant_id = $2`, [id, auth.merchant.id])).rows[0];
  if (!hook) return fail(404, "webhook_not_found", "Webhook not found");
  if (!hook.active) return fail(409, "webhook_inactive", "Activate the webhook before testing");
  const results = await dispatchEvent(
    auth.merchant.id,
    "webhook.test",
    { message: "This is a test event from Recurla.", merchantId: auth.merchant.id },
    { webhookId: id },
  );
  return ok({ results: results[0] ?? null });
}
