import { createHash, randomBytes } from "node:crypto";
import bs58 from "bs58";
import nacl from "tweetnacl";
import type { NextRequest, NextResponse } from "next/server";
import { buildSiwsMessage, nowSecs } from "@recurla/shared";
import { db, num } from "@/lib/db";
import { cluster } from "@/lib/config";
import { randomHex, randomToken } from "@/lib/ids";
import type { MerchantRow } from "@/lib/types";

export const SESSION_COOKIE = "recurla_session";
export const PORTAL_COOKIE = "recurla_portal";
export const SESSION_TTL_SECS = 30 * 24 * 3600;
export const PORTAL_TTL_SECS = 7 * 24 * 3600;
export const NONCE_TTL_SECS = 600;

export function sha256hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

const CHAIN_IDS = {
  devnet: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
  "mainnet-beta": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
} as const;

export type NoncePurpose = "login" | "link" | "portal";

const STATEMENTS: Record<NoncePurpose, string> = {
  login: "Sign in to your Recurla merchant dashboard.",
  link: "Link this wallet to your Recurla merchant account.",
  portal: "Sign in to the Recurla subscriber portal.",
};

/** Creates a one-time SIWS nonce and stores the exact message the wallet must sign. */
export async function createSiwsNonce(input: {
  purpose: NoncePurpose;
  wallet: string;
  domain: string;
  origin: string;
  merchantId?: string | null;
  now?: number;
}): Promise<{ nonce: string; message: string; expiresAt: number }> {
  const now = input.now ?? nowSecs();
  const nonce = randomHex(16);
  const expiresAt = now + NONCE_TTL_SECS;
  const message = buildSiwsMessage({
    domain: input.domain,
    address: input.wallet,
    statement: STATEMENTS[input.purpose],
    uri: input.origin,
    chainId: CHAIN_IDS[cluster()],
    nonce,
    issuedAt: new Date(now * 1000).toISOString(),
    expirationTime: new Date(expiresAt * 1000).toISOString(),
  });
  await db(
    `INSERT INTO auth_nonces (nonce, purpose, wallet, merchant_id, message, domain, expires_at, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [nonce, input.purpose, input.wallet, input.merchantId ?? null, message, input.domain, expiresAt, now],
  );
  // Opportunistic cleanup of stale nonces.
  await db(`DELETE FROM auth_nonces WHERE expires_at < $1`, [now - 3600]).catch(() => {});
  return { nonce, message, expiresAt };
}

export type VerifyResult =
  | { ok: true; purpose: NoncePurpose; wallet: string; merchantId: string | null }
  | { ok: false; code: "unknown_nonce" | "nonce_used" | "nonce_expired" | "wallet_mismatch" | "invalid_signature" };

/** Verifies an Ed25519 signature over the stored SIWS message and burns the nonce. */
export async function verifySiws(input: {
  nonce: string;
  wallet: string;
  signature: string;
  now?: number;
}): Promise<VerifyResult> {
  const now = input.now ?? nowSecs();
  const res = await db<{ nonce: string; purpose: NoncePurpose; wallet: string; merchant_id: string | null; message: string; expires_at: unknown; used_at: unknown }>(
    `SELECT nonce, purpose, wallet, merchant_id, message, expires_at, used_at FROM auth_nonces WHERE nonce = $1`,
    [input.nonce],
  );
  const row = res.rows[0];
  if (!row) return { ok: false, code: "unknown_nonce" };
  if (row.used_at !== null) return { ok: false, code: "nonce_used" };
  if (num(row.expires_at) < now) return { ok: false, code: "nonce_expired" };
  if (row.wallet !== input.wallet) return { ok: false, code: "wallet_mismatch" };

  let sigBytes: Uint8Array;
  try {
    sigBytes = new Uint8Array(Buffer.from(input.signature, "base64"));
  } catch {
    return { ok: false, code: "invalid_signature" };
  }
  if (sigBytes.length !== 64) return { ok: false, code: "invalid_signature" };
  let pubkey: Uint8Array;
  try {
    pubkey = bs58.decode(input.wallet);
  } catch {
    return { ok: false, code: "invalid_signature" };
  }
  if (pubkey.length !== 32) return { ok: false, code: "invalid_signature" };

  const okSig = nacl.sign.detached.verify(new TextEncoder().encode(row.message), sigBytes, pubkey);
  if (!okSig) return { ok: false, code: "invalid_signature" };

  // Burn the nonce atomically — a nonce can only be used once.
  const burned = await db<{ nonce: string }>(
    `UPDATE auth_nonces SET used_at = $2 WHERE nonce = $1 AND used_at IS NULL RETURNING nonce`,
    [input.nonce, now],
  );
  if (burned.rows.length === 0) return { ok: false, code: "nonce_used" };
  return { ok: true, purpose: row.purpose, wallet: row.wallet, merchantId: row.merchant_id };
}

/* ----------------------------- sessions ----------------------------- */

export async function createMerchantSession(merchantId: string, now = nowSecs()): Promise<{ token: string; expiresAt: number }> {
  const token = randomToken(32);
  const expiresAt = now + SESSION_TTL_SECS;
  await db(`INSERT INTO sessions (id, merchant_id, expires_at, created_at) VALUES ($1,$2,$3,$4)`, [
    sha256hex(token),
    merchantId,
    expiresAt,
    now,
  ]);
  return { token, expiresAt };
}

export async function getMerchantBySessionToken(token: string | undefined | null): Promise<MerchantRow | null> {
  if (!token) return null;
  const res = await db<MerchantRow & { expires_at: unknown }>(
    `SELECT m.*, s.expires_at FROM sessions s JOIN merchants m ON m.id = s.merchant_id WHERE s.id = $1`,
    [sha256hex(token)],
  );
  const row = res.rows[0];
  if (!row) return null;
  if (num(row.expires_at) < nowSecs()) {
    await db(`DELETE FROM sessions WHERE id = $1`, [sha256hex(token)]);
    return null;
  }
  return row;
}

export async function destroyMerchantSession(token: string | undefined | null): Promise<void> {
  if (!token) return;
  await db(`DELETE FROM sessions WHERE id = $1`, [sha256hex(token)]);
}

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export async function createPortalSession(wallet: string, now = nowSecs()): Promise<{ token: string; expiresAt: number }> {
  const token = randomToken(32);
  const expiresAt = now + PORTAL_TTL_SECS;
  await db(`INSERT INTO portal_sessions (id, wallet, expires_at, created_at) VALUES ($1,$2,$3,$4)`, [
    sha256hex(token),
    wallet,
    expiresAt,
    now,
  ]);
  return { token, expiresAt };
}

export async function getPortalWallet(token: string | undefined | null): Promise<string | null> {
  if (!token) return null;
  const res = await db<{ wallet: string; expires_at: unknown }>(`SELECT wallet, expires_at FROM portal_sessions WHERE id = $1`, [
    sha256hex(token),
  ]);
  const row = res.rows[0];
  if (!row) return null;
  if (num(row.expires_at) < nowSecs()) {
    await db(`DELETE FROM portal_sessions WHERE id = $1`, [sha256hex(token)]);
    return null;
  }
  return row.wallet;
}

export function setPortalCookie(res: NextResponse, token: string): void {
  res.cookies.set(PORTAL_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: PORTAL_TTL_SECS,
  });
}

/* ----------------------------- API keys ----------------------------- */

export function generateApiKey(): { key: string; hash: string; prefix: string } {
  const env = cluster() === "mainnet-beta" ? "live" : "test";
  const key = `rk_${env}_${randomBytes(24).toString("hex")}`;
  return { key, hash: sha256hex(key), prefix: key.slice(0, 14) };
}

export type AuthContext = { merchant: MerchantRow; via: "session" | "api_key"; apiKeyId?: string };

/** Resolves the merchant from an API key (Bearer rk_...) or the dashboard session cookie. */
export async function authenticate(req: NextRequest): Promise<AuthContext | null> {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) {
    const key = auth.slice(7).trim();
    if (!key.startsWith("rk_")) return null;
    const res = await db<MerchantRow & { api_key_id: string }>(
      `SELECT m.*, k.id AS api_key_id FROM api_keys k JOIN merchants m ON m.id = k.merchant_id
       WHERE k.key_hash = $1 AND k.revoked_at IS NULL`,
      [sha256hex(key)],
    );
    const row = res.rows[0];
    if (!row) return null;
    const { api_key_id, ...merchant } = row;
    await db(`UPDATE api_keys SET last_used_at = $2 WHERE id = $1`, [api_key_id, nowSecs()]).catch(() => {});
    return { merchant: merchant as MerchantRow, via: "api_key", apiKeyId: api_key_id };
  }
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const merchant = await getMerchantBySessionToken(token);
  if (!merchant) return null;
  return { merchant, via: "session" };
}
