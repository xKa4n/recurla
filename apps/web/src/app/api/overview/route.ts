import { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { merchantDashboard } from "@/lib/payments";
import { serializeMerchant } from "@/lib/serialize";

/** GET /api/overview — dashboard stats for the signed-in merchant. */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const stats = await merchantDashboard(auth.merchant.id);
  return ok({ stats, merchant: serializeMerchant(auth.merchant) });
}
