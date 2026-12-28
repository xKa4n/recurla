import { NextRequest, NextResponse } from "next/server";
import { authenticate } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { listPayments, paymentsCsv, type PaymentFilters } from "@/lib/payments";

function parseFilters(req: NextRequest): PaymentFilters {
  const sp = req.nextUrl.searchParams;
  const f: PaymentFilters = {};
  const status = sp.get("status");
  if (status === "success" || status === "failed" || status === "pending") f.status = status;
  if (sp.get("planId")) f.planId = sp.get("planId")!;
  if (sp.get("subscriptionId")) f.subscriptionId = sp.get("subscriptionId")!;
  const from = sp.get("from");
  const to = sp.get("to");
  if (from && /^\d+$/.test(from)) f.from = Number(from);
  if (to && /^\d+$/.test(to)) f.to = Number(to);
  if (sp.get("limit") && /^\d+$/.test(sp.get("limit")!)) f.limit = Number(sp.get("limit"));
  return f;
}

/** GET /api/payments?status=&planId=&from=&to=&format=csv */
export async function GET(req: NextRequest) {
  const auth = await authenticate(req);
  if (!auth) return fail(401, "unauthorized", "Sign in required");
  const filters = parseFilters(req);
  if (req.nextUrl.searchParams.get("format") === "csv") {
    const csv = await paymentsCsv(auth.merchant.id, filters);
    return new NextResponse(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="recurla-payments-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }
  const payments = await listPayments(auth.merchant.id, filters);
  return ok({ payments });
}
