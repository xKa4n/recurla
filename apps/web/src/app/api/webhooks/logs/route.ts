import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { db, nullableNum, num } from "@/lib/db";
import { fail, ok } from "@/lib/http";

/** GET /api/webhooks/logs — recent webhook delivery attempts. */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const res = await db<{ id: string; webhook_id: string | null; event: string; response_code: number | null; ok: boolean; error: string | null; created_at: unknown }>(
    `SELECT id, webhook_id, event, response_code, ok, error, created_at FROM webhook_logs WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [auth.merchant.id],
  );
  return ok({
    logs: res.rows.map((l) => ({
      id: l.id,
      webhookId: l.webhook_id,
      event: l.event,
      responseCode: nullableNum(l.response_code),
      ok: Boolean(l.ok),
      error: l.error,
      createdAt: num(l.created_at),
    })),
  });
}
