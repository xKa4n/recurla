import { NextRequest } from "next/server";
import { PORTAL_COOKIE, getPortalWallet } from "@/lib/auth";
import { db, nullableNum, num } from "@/lib/db";
import { fail, ok } from "@/lib/http";
import { serializePayment, serializeSubscription } from "@/lib/serialize";
import { listPortalSubscriptions } from "@/lib/subscriptions";
import type { PaymentRow } from "@/lib/types";

/** GET /api/portal/subscriptions — subscriptions + payment history of the portal wallet. */
export async function GET(req: NextRequest) {
  const wallet = await getPortalWallet(req.cookies.get(PORTAL_COOKIE)?.value);
  if (!wallet) return fail(401, "unauthorized", "Connect your wallet and sign in");
  const subs = await listPortalSubscriptions(wallet);
  const out = [];
  for (const s of subs) {
    const pays = await db<PaymentRow>(
      `SELECT p.*, pl.name AS plan_name, pl.mint, s.subscriber_wallet FROM payments p
       JOIN plans pl ON pl.id = p.plan_id JOIN subscriptions s ON s.id = p.subscription_id
       WHERE p.subscription_id = $1 ORDER BY p.created_at DESC, p.attempt DESC LIMIT 50`,
      [s.id],
    );
    const subView = serializeSubscription(s) as ReturnType<typeof serializeSubscription> & Record<string, unknown>;
    out.push({
      ...subView,
      description: (s as unknown as { plan_description?: string }).plan_description ?? "",
      planPda: (s as unknown as { plan_pda?: string }).plan_pda ?? "",
      planActive: Boolean((s as unknown as { plan_active?: boolean }).plan_active),
      // A canceled subscription stays usable until the on-chain expiry (next_charge_ts is set to expiry on cancel).
      accessUntil: s.status === "canceled" ? nullableNum(s.next_charge_ts) : null,
      payments: pays.rows.map((p) => serializePayment(p)),
    });
  }
  void num;
  return ok({ wallet, subscriptions: out });
}
