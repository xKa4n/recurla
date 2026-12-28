import { NextRequest } from "next/server";
import { heliusWebhookSecret } from "@/lib/config";
import { fail, ok, readJson } from "@/lib/http";
import { extractHeliusSignatures, reconcileSignature } from "@/lib/indexer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/webhooks/helius — Helius (or any indexer) webhook receiver.
 * Configure the Helius webhook with auth header `Bearer <HELIUS_WEBHOOK_SECRET>`
 * (or append ?secret=<HELIUS_WEBHOOK_SECRET> to the URL). Every transaction in
 * the payload is reconciled against the DB by decoding the program's events.
 */
export async function POST(req: NextRequest) {
  const secret = heliusWebhookSecret();
  if (!secret) return fail(503, "not_configured", "HELIUS_WEBHOOK_SECRET is not configured");
  const auth = req.headers.get("authorization") ?? "";
  const given = auth.replace(/^Bearer\s+/i, "") || req.headers.get("x-helius-secret") || req.nextUrl.searchParams.get("secret") || "";
  if (given !== secret) return fail(401, "unauthorized", "Invalid webhook secret");

  const body = await readJson(req);
  if (body === null) return fail(400, "invalid_body", "Invalid JSON payload");
  const sigs = extractHeliusSignatures(body).slice(0, 50);
  const results: Array<Record<string, unknown>> = [];
  for (const sig of sigs) {
    try {
      const r = await reconcileSignature(sig);
      results.push({ sig, ...r });
    } catch (e) {
      results.push({ sig, error: e instanceof Error ? e.message.slice(0, 200) : "reconcile failed" });
    }
  }
  return ok({ received: sigs.length, results });
}
