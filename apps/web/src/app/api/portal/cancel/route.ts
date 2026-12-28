import { NextRequest } from "next/server";
import { PORTAL_COOKIE, getPortalWallet } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { fail, ok, readJson } from "@/lib/http";
import { serializeSubscription } from "@/lib/serialize";
import { confirmPortalCancel } from "@/lib/subscriptions";

/**
 * POST /api/portal/cancel { subscriptionId }
 * Call AFTER the subscriber's on-chain `cancel_subscription` transaction has
 * confirmed. The handler re-reads the chain and only marks the subscription
 * canceled if the program actually set its expiry.
 */
export async function POST(req: NextRequest) {
  const wallet = await getPortalWallet(req.cookies.get(PORTAL_COOKIE)?.value);
  if (!wallet) return fail(401, "unauthorized", "Connect your wallet and sign in");
  const body = await readJson<{ subscriptionId?: string }>(req);
  const id = String(body?.subscriptionId ?? "");
  if (!id) return fail(400, "invalid_request", "subscriptionId is required");
  try {
    const sub = await confirmPortalCancel(wallet, id);
    return ok({ subscription: serializeSubscription(sub) });
  } catch (e) {
    if (e instanceof AppError) return fail(e.status, e.code, e.message);
    return fail(500, "cancel_failed", "Could not confirm the cancellation");
  }
}
