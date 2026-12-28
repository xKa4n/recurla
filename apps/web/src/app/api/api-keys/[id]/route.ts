import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, ok } from "@/lib/http";

/** DELETE /api/api-keys/:id — revokes a key (immediately invalid). */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const { id } = await ctx.params;
  const res = await db(`UPDATE api_keys SET revoked_at = $3 WHERE id = $1 AND merchant_id = $2 AND revoked_at IS NULL`, [
    id,
    auth.merchant.id,
    Math.floor(Date.now() / 1000),
  ]);
  if (res.rowCount === 0) return fail(404, "api_key_not_found", "API key not found or already revoked");
  return ok({ revoked: true });
}
