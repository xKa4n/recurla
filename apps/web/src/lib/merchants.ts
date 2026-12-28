import { nowSecs } from "@recurla/shared";
import { db } from "@/lib/db";
import { newId } from "@/lib/ids";
import type { MerchantRow } from "@/lib/types";

export async function getMerchantById(id: string): Promise<MerchantRow | null> {
  const r = await db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [id]);
  return r.rows[0] ?? null;
}

export async function getMerchantByWallet(wallet: string): Promise<MerchantRow | null> {
  const r = await db<MerchantRow>(`SELECT * FROM merchants WHERE wallet = $1`, [wallet]);
  return r.rows[0] ?? null;
}

export async function getMerchantByEmail(email: string): Promise<MerchantRow | null> {
  const r = await db<MerchantRow>(`SELECT * FROM merchants WHERE lower(email) = lower($1)`, [email]);
  return r.rows[0] ?? null;
}

export async function createWalletMerchant(wallet: string, now = nowSecs()): Promise<MerchantRow> {
  const id = newId("mch");
  const res = await db<MerchantRow>(
    `INSERT INTO merchants (id, name, wallet, payout_wallet, fee_bps, created_at) VALUES ($1, '', $2, $2, 99, $3)
     ON CONFLICT (wallet) DO NOTHING RETURNING *`,
    [id, wallet, now],
  );
  if (res.rows[0]) return res.rows[0];
  const existing = await getMerchantByWallet(wallet);
  if (!existing) throw new Error("Could not create merchant");
  return existing;
}

export async function createEmailMerchant(input: { email: string; passwordHash: string; name: string; now?: number }): Promise<MerchantRow> {
  const now = input.now ?? nowSecs();
  const id = newId("mch");
  const res = await db<MerchantRow>(
    `INSERT INTO merchants (id, name, email, password_hash, fee_bps, created_at) VALUES ($1,$2,$3,$4,99,$5) RETURNING *`,
    [id, input.name, input.email.toLowerCase(), input.passwordHash, now],
  );
  return res.rows[0];
}

export async function updateMerchant(
  id: string,
  patch: { name?: string; email?: string | null; payoutWallet?: string | null; notifyEmail?: boolean; wallet?: string | null },
): Promise<MerchantRow | null> {
  const cur = await getMerchantById(id);
  if (!cur) return null;
  const name = patch.name !== undefined ? patch.name.trim().slice(0, 100) : cur.name;
  const email = patch.email !== undefined ? (patch.email ? patch.email.trim().toLowerCase() : null) : cur.email;
  const payoutWallet = patch.payoutWallet !== undefined ? patch.payoutWallet : cur.payout_wallet;
  const notifyEmail = patch.notifyEmail !== undefined ? Boolean(patch.notifyEmail) : cur.notify_email;
  const wallet = patch.wallet !== undefined ? patch.wallet : cur.wallet;
  await db(`UPDATE merchants SET name = $2, email = $3, payout_wallet = $4, notify_email = $5, wallet = $6 WHERE id = $1`, [
    id,
    name,
    email,
    payoutWallet,
    notifyEmail,
    wallet,
  ]);
  return getMerchantById(id);
}

export { nowSecs };
