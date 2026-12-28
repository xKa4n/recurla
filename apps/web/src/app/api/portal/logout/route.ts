import { NextRequest } from "next/server";
import { PORTAL_COOKIE, sha256hex } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok } from "@/lib/http";

/** POST /api/portal/logout */
export async function POST(req: NextRequest) {
  const token = req.cookies.get(PORTAL_COOKIE)?.value;
  if (token) await db(`DELETE FROM portal_sessions WHERE id = $1`, [sha256hex(token)]);
  const res = ok({ ok: true });
  res.cookies.set(PORTAL_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
