import bs58 from "bs58";
import { nowSecs } from "@recurla/shared";
import { db, num, tx } from "@/lib/db";
import { newId } from "@/lib/ids";
import { getRpc } from "@/lib/solana/relayer";
import { withRpcRetry } from "@/lib/solana/retry";
import { PROGRAM_ID, subscriptionPdaOf } from "@/lib/solana/core";
import { dispatchEvent } from "@/lib/webhooks";
import { serializeMerchant, serializePayment, serializePlan, serializeSubscription } from "@/lib/serialize";
import type { MerchantRow, PaymentRow, PlanRow, SubscriptionRow } from "@/lib/types";

/** 8-byte little-endian event tag emitted by the Subscriptions program (EVENT_IX_TAG_LE). */
const EVENT_TAG = Uint8Array.from([0xe4, 0x45, 0xa5, 0x2e, 0x51, 0xcb, 0x9a, 0x1d]);

export type ChainEventKind = "subscription_created" | "subscription_canceled" | "subscription_transfer" | "subscription_resumed" | "plan_updated" | "unknown";

export interface ParsedChainEvent {
  kind: ChainEventKind;
  index: number;
  subscriptionPda?: string;
  planPda?: string;
  delegator?: string;
  mint?: string;
  amount?: string;
  periodStart?: number;
  periodEnd?: number;
  receiver?: string;
  expiresAtTs?: number;
  createdTs?: number;
  raw: string;
}

function b58(bytes: Uint8Array): string {
  return bs58.encode(bytes);
}

function readPubkey(data: Uint8Array, offset: number): string {
  return b58(data.slice(offset, offset + 32));
}

function readU64(data: Uint8Array, offset: number): bigint {
  return Buffer.from(data.slice(offset, offset + 8)).readBigUInt64LE(0);
}

function readI64(data: Uint8Array, offset: number): number {
  return Number(Buffer.from(data.slice(offset, offset + 8)).readBigInt64LE(0));
}

/** Decodes a Subscriptions program event instruction payload. Returns null if not an event. */
export function decodeEventData(data: Uint8Array, index: number): ParsedChainEvent | null {
  if (data.length < 9) return null;
  for (let i = 0; i < 8; i++) if (data[i] !== EVENT_TAG[i]) return null;
  const disc = data[8];
  const body = data.slice(9);
  const base = { index, raw: Buffer.from(data).toString("hex") };
  switch (disc) {
    case 0: {
      if (body.length < 136) return null;
      return {
        ...base,
        kind: "subscription_created",
        planPda: readPubkey(body, 0),
        delegator: readPubkey(body, 32),
        mint: readPubkey(body, 64),
        createdTs: readI64(body, 96),
      };
    }
    case 1: {
      if (body.length < 72) return null;
      return {
        ...base,
        kind: "subscription_canceled",
        planPda: readPubkey(body, 0),
        delegator: readPubkey(body, 32),
        expiresAtTs: readI64(body, 64),
      };
    }
    case 2: {
      if (body.length < 256) return null;
      return {
        ...base,
        kind: "subscription_transfer",
        subscriptionPda: readPubkey(body, 0),
        planPda: readPubkey(body, 32),
        delegator: readPubkey(body, 64),
        mint: readPubkey(body, 96),
        amount: readU64(body, 128).toString(),
        periodStart: readI64(body, 136),
        periodEnd: readI64(body, 144),
        receiver: readPubkey(body, 160),
      };
    }
    case 5:
      return { ...base, kind: "subscription_resumed" };
    case 6:
      return { ...base, kind: "plan_updated" };
    default:
      return { ...base, kind: "unknown" };
  }
}

interface JsonIx {
  programId?: string;
  program?: string;
  data?: string;
}
interface JsonTx {
  meta?: {
    err?: unknown;
    innerInstructions?: { index: number; instructions: JsonIx[] }[] | null;
    logMessages?: string[] | null;
  } | null;
}

/** Fetches a confirmed transaction and extracts all Subscriptions events from inner instructions. */
export async function fetchChainEvents(sig: string): Promise<{ found: boolean; failed: boolean; events: ParsedChainEvent[]; logs: string[] }> {
  const rpc = getRpc();
  let txRes: JsonTx | null;
  try {
    // Public RPCs throttle: retry transient errors before concluding the tx is unknown.
    txRes = await withRpcRetry(
      async () =>
        (await rpc
          .getTransaction(sig as never, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" })
          .send()) as unknown as JsonTx | null,
      4,
      1500,
    );
  } catch {
    return { found: false, failed: false, events: [], logs: [] };
  }
  if (!txRes) return { found: false, failed: false, events: [], logs: [] };
  const logs = txRes.meta?.logMessages ?? [];
  if (txRes.meta?.err) return { found: true, failed: true, events: [], logs };
  const events: ParsedChainEvent[] = [];
  let idx = 0;
  for (const group of txRes.meta?.innerInstructions ?? []) {
    for (const ix of group.instructions) {
      const program = ix.programId ?? ix.program;
      if (program !== String(PROGRAM_ID) || !ix.data) continue;
      let bytes: Uint8Array;
      try {
        bytes = bs58.decode(ix.data);
      } catch {
        continue;
      }
      const ev = decodeEventData(bytes, idx++);
      if (ev) events.push(ev);
    }
  }
  return { found: true, failed: false, events, logs };
}

async function insertChainEvents(sig: string, events: ParsedChainEvent[], now: number): Promise<void> {
  for (const ev of events) {
    const dedupe = `${sig}:${ev.index}`;
    await db(
      `INSERT INTO chain_events (id, dedupe_key, event, tx_sig, subscription_pda, plan_pda, delegator, receiver, amount, payload, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        newId("cev"),
        dedupe,
        ev.kind,
        sig,
        ev.subscriptionPda ?? null,
        ev.planPda ?? null,
        ev.delegator ?? null,
        ev.receiver ?? null,
        ev.amount ?? null,
        JSON.stringify(ev),
        now,
      ],
    ).catch(() => {});
  }
}

export interface ReconcileResult {
  found: boolean;
  failed: boolean;
  events: number;
  applied: "payment_succeeded" | "subscription_created" | "subscription_canceled" | "none";
}

/**
 * Reconciles one confirmed transaction with the database. Used by the Helius
 * webhook and callable manually (admin/reconcile). Idempotent: every state
 * transition is guarded by the current row status / unique dedupe keys.
 */
export async function reconcileSignature(sig: string, opts: { now?: number; fetchImpl?: typeof fetch } = {}): Promise<ReconcileResult> {
  const now = opts.now ?? nowSecs();
  const chain = await fetchChainEvents(sig);
  const out: ReconcileResult = { found: chain.found, failed: chain.failed, events: chain.events.length, applied: "none" };
  if (!chain.found) return out;
  await insertChainEvents(sig, chain.events, now);
  if (chain.failed) {
    // A pending payment whose tx failed on-chain → mark failed and retry soon.
    const p = await db<PaymentRow>(`SELECT * FROM payments WHERE tx_sig = $1 AND status = 'pending' LIMIT 1`, [sig]);
    if (p.rows[0]) {
      await db(`UPDATE payments SET status = 'failed', failure_reason = 'onchain_tx_failed', updated_at = $2 WHERE id = $1`, [p.rows[0].id, now]);
      await db(`UPDATE subscriptions SET next_charge_ts = LEAST(next_charge_ts, $2+60), lease_until = NULL, updated_at = $2 WHERE id = $1 AND status <> 'canceled'`, [
        p.rows[0].subscription_id,
        now,
      ]);
    }
    return out;
  }

  // 1) Pending payment confirmed on-chain → promote to success.
  const pending = await db<PaymentRow & { plan_name: string; subscriber_wallet: string; mint: string; interval_secs: number }>(
    `SELECT p.*, pl.name AS plan_name, pl.mint, pl.interval_secs, s.subscriber_wallet
     FROM payments p JOIN plans pl ON pl.id = p.plan_id JOIN subscriptions s ON s.id = p.subscription_id
     WHERE p.tx_sig = $1 AND p.status = 'pending' LIMIT 1`,
    [sig],
  );
  if (pending.rows[0]) {
    const pay = pending.rows[0];
    const transfers = chain.events.filter((e) => e.kind === "subscription_transfer" && e.subscriptionPda === (pay as PaymentRow & { onchain_pubkey?: string }).onchain_pubkey);
    const anyTransfer = transfers[0] ?? chain.events.find((e) => e.kind === "subscription_transfer");
    if (anyTransfer?.periodStart !== undefined) {
      const periodStart = anyTransfer.periodStart;
      const periodEnd = anyTransfer.periodEnd ?? periodStart + Number(pay.interval_secs);
      const next = periodStart + Number(pay.interval_secs);
      const applied = await tx(async (q) => {
        const upd = await q<PaymentRow>(
          `UPDATE payments SET status = 'success', period_start = $2, period_end = $3, failure_reason = NULL, updated_at = $4
           WHERE id = $1 AND status = 'pending' RETURNING *`,
          [pay.id, periodStart, periodEnd, now],
        );
        if (!upd.rows[0]) return false;
        await q(
          `UPDATE subscriptions SET status = 'active', total_paid = total_paid + $2, dunning_attempts = 0, next_charge_ts = $3,
                  lease_until = NULL, activated_at = COALESCE(activated_at, $4), updated_at = $4
           WHERE id = $1 AND status <> 'canceled'`,
          [pay.subscription_id, pay.amount, next, now],
        );
        return true;
      });
      if (applied) {
        out.applied = "payment_succeeded";
        const subRes = await db<SubscriptionRow & { plan_name: string; merchant_name: string; mint: string }>(
          `SELECT s.*, pl.name AS plan_name, pl.mint, pl.amount, pl.interval_secs, m.name AS merchant_name
           FROM subscriptions s JOIN plans pl ON pl.id = s.plan_id JOIN merchants m ON m.id = s.merchant_id WHERE s.id = $1`,
          [pay.subscription_id],
        );
        const sub = subRes.rows[0];
        const planRes = await db<PlanRow>(`SELECT * FROM plans WHERE id = $1`, [pay.plan_id]);
        const merchantRes = await db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [pay.merchant_id]);
        if (sub && planRes.rows[0] && merchantRes.rows[0]) {
          await dispatchEvent(
            pay.merchant_id,
            "payment.succeeded",
            {
              subscription: serializeSubscription(sub),
              plan: serializePlan(planRes.rows[0]),
              merchant: serializeMerchant(merchantRes.rows[0]),
              payment: serializePayment({ ...pay, status: "success" }),
            },
            { now, fetchImpl: opts.fetchImpl },
          ).catch(() => {});
        }
      }
    }
  }

  // 2) Subscription created directly on-chain (outside Recurla checkout) → register it.
  for (const ev of chain.events) {
    if (ev.kind !== "subscription_created" || !ev.planPda || !ev.delegator) continue;
    const planRes = await db<PlanRow>(`SELECT * FROM plans WHERE onchain_pubkey = $1`, [ev.planPda]);
    const plan = planRes.rows[0];
    if (!plan || !plan.active) continue;
    const pda = String(await subscriptionPdaOf(ev.planPda, ev.delegator));
    const trialSecs = Number(plan.trial_secs);
    const createdTs = ev.createdTs ?? now;
    const status = trialSecs > 0 ? "trialing" : "active";
    const ins = await db(
      `INSERT INTO subscriptions (id, plan_id, merchant_id, subscriber_wallet, onchain_pubkey, status, next_charge_ts, total_paid, dunning_attempts, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,0,0,$8,$8) ON CONFLICT (onchain_pubkey) DO NOTHING RETURNING id`,
      [newId("sub"), plan.id, plan.merchant_id, ev.delegator, pda, status, createdTs + trialSecs, now],
    );
    if (ins.rows.length > 0) out.applied = "subscription_created";
  }

  // 3) Subscription canceled directly on-chain → mirror in DB.
  for (const ev of chain.events) {
    if (ev.kind !== "subscription_canceled" || !ev.planPda || !ev.delegator) continue;
    const pda = String(await subscriptionPdaOf(ev.planPda, ev.delegator));
    const upd = await db<SubscriptionRow & { plan_name: string; mint: string }>(
      `UPDATE subscriptions s SET status = 'canceled', canceled_at = COALESCE(s.canceled_at, $2), lease_until = NULL, next_charge_ts = COALESCE($3, next_charge_ts), updated_at = $2
       FROM plans pl WHERE s.id = (SELECT id FROM subscriptions WHERE onchain_pubkey = $1) AND pl.id = s.plan_id AND s.status <> 'canceled'
       RETURNING s.*, pl.name AS plan_name, pl.mint, pl.amount, pl.interval_secs`,
      [pda, now, ev.expiresAtTs ?? null],
    );
    const sub = upd.rows[0];
    if (sub) {
      out.applied = "subscription_canceled";
      const plan = (await db<PlanRow>(`SELECT * FROM plans WHERE id = $1`, [sub.plan_id])).rows[0];
      const merchant = (await db<MerchantRow>(`SELECT * FROM merchants WHERE id = $1`, [sub.merchant_id])).rows[0];
      if (plan && merchant) {
        await dispatchEvent(
          sub.merchant_id,
          "subscription.canceled",
          {
            subscription: serializeSubscription({ ...sub, merchant_name: merchant.name }),
            plan: serializePlan(plan),
            merchant: serializeMerchant(merchant),
          },
          { now, fetchImpl: opts.fetchImpl },
        ).catch(() => {});
      }
    }
  }
  void num;
  return out;
}

/**
 * Worker-side reconciliation (no Helius required): picks up `pending` payments
 * that carry a transaction signature (e.g. a charge whose confirmation timed
 * out, or a worker crash right after broadcast) and resolves them against the
 * chain. Transactions that never land after `dropAfterSecs` are failed and the
 * subscription is scheduled for a retry. Safe to run every worker tick.
 */
export async function reconcilePendingPayments(
  opts: { now?: number; limit?: number; minAgeSecs?: number; dropAfterSecs?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ checked: number; applied: number; dropped: number }> {
  const now = opts.now ?? nowSecs();
  const minAge = opts.minAgeSecs ?? 15;
  const dropAfter = opts.dropAfterSecs ?? 600;
  const res = await db<{ id: string; tx_sig: string; created_at: unknown; subscription_id: string }>(
    `SELECT id, tx_sig, created_at, subscription_id FROM payments
     WHERE status = 'pending' AND tx_sig IS NOT NULL AND created_at <= $1
     ORDER BY created_at ASC LIMIT $2`,
    [now - minAge, opts.limit ?? 10],
  );
  let applied = 0;
  let dropped = 0;
  for (const row of res.rows) {
    try {
      const r = await reconcileSignature(row.tx_sig, { now, fetchImpl: opts.fetchImpl });
      if (r.applied === "payment_succeeded") {
        applied += 1;
      } else if (!r.found && r.events === 0 && now - num(row.created_at) >= dropAfter) {
        // The broadcast transaction never landed (dropped / expired blockhash).
        const upd = await db<{ id: string }>(
          `UPDATE payments SET status = 'failed', failure_reason = 'tx_not_found', updated_at = $2 WHERE id = $1 AND status = 'pending' RETURNING id`,
          [row.id, now],
        );
        if (upd.rows[0]) {
          dropped += 1;
          // Treat it like a normal failed attempt: the next worker tick applies dunning.
          await db(
            `UPDATE subscriptions SET next_charge_ts = LEAST(next_charge_ts, $2), lease_until = NULL, updated_at = $2 WHERE id = $1 AND status <> 'canceled'`,
            [row.subscription_id, now],
          );
        }
      }
    } catch {
      // transient RPC error — retry on the next tick
    }
  }
  return { checked: res.rows.length, applied, dropped };
}

/** Extracts transaction signatures from a Helius webhook payload (array, {transactions}, or single). */
export function extractHeliusSignatures(body: unknown): string[] {
  const sigs = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(v)) sigs.add(v);
  };
  const visit = (item: unknown) => {
    if (!item || typeof item !== "object") return;
    const o = item as Record<string, unknown>;
    add(o.signature);
    add(o.transactionSignature);
    const tx = o.transaction as Record<string, unknown> | undefined;
    if (tx) {
      add(tx.signature);
      const sigsArr = tx.signatures;
      if (Array.isArray(sigsArr)) add(sigsArr[0]);
    }
  };
  if (Array.isArray(body)) body.forEach(visit);
  else if (body && typeof body === "object") {
    const o = body as Record<string, unknown>;
    if (Array.isArray(o.transactions)) o.transactions.forEach(visit);
    if (Array.isArray(o.events)) o.events.forEach(visit);
    visit(body);
  }
  return [...sigs];
}
