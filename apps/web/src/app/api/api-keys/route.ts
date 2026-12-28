import { NextRequest } from "next/server";
import { authenticate, generateApiKey } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, ok, readJson } from "@/lib/http";
import { newId } from "@/lib/ids";
import { serializeApiKey } from "@/lib/serialize";
import type { ApiKeyRow } from "@/lib/types";

/** GET /api/api-keys — list API keys (hashes only; plaintext is shown once on creation). */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const res = await db<ApiKeyRow>(`SELECT * FROM api_keys WHERE merchant_id = $1 ORDER BY created_at DESC`, [auth.merchant.id]);
  return ok({ apiKeys: res.rows.map(serializeApiKey) });
}

/** POST /api/api-keys { name } — creates a key; the plaintext key is returned exactly once. */
export async function POST(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  if (auth.via !== "session") return fail(403, "session_required", "Create API keys from the dashboard session");
  const body = await readJson<{ name?: string }>(req);
  const name = String(body?.name ?? "").trim().slice(0, 60) || "Default key";
  const count = await db<{ n: unknown }>(`SELECT COUNT(*) AS n FROM api_keys WHERE merchant_id = $1 AND revoked_at IS NULL`, [auth.merchant.id]);
  if (Number(count.rows[0]?.n ?? 0) >= 20) return fail(409, "too_many_keys", "At most 20 active API keys");
  const { key, hash, prefix } = generateApiKey();
  const id = newId("key");
  const now = Math.floor(Date.now() / 1000);
  await db(`INSERT INTO api_keys (id, merchant_id, name, key_hash, prefix, created_at) VALUES ($1,$2,$3,$4,$5,$6)`, [
    id,
    auth.merchant.id,
    name,
    hash,
    prefix,
    now,
  ]);
  return ok(
    {
      apiKey: serializeApiKey({ id, merchant_id: auth.merchant.id, name, key_hash: hash, prefix, last_used_at: null, revoked_at: null, created_at: String(now) }),
      key,
    },
    { status: 201 },
  );
}
