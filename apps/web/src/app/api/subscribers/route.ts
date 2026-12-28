import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { serializeSubscription } from "@/lib/serialize";
import { listSubscriptions } from "@/lib/subscriptions";

/** GET /api/subscribers?status=&planId=&search=&limit= */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const sp = req.nextUrl.searchParams;
  const rows = await listSubscriptions(auth.merchant.id, {
    status: sp.get("status") || undefined,
    planId: sp.get("planId") || undefined,
    search: sp.get("search") || undefined,
    limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
  });
  return ok({ subscriptions: rows.map((r) => serializeSubscription(r)) });
}
