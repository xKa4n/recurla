/**
 * Postgres access layer.
 *  - DATABASE_URL set  -> node-postgres Pool (Supabase / Neon / any Postgres)
 *  - otherwise         -> embedded PGlite (real Postgres in WASM, file or memory)
 * Both drivers expose the same tiny query interface.
 */
import fs from "node:fs";
import path from "node:path";
import { SCHEMA_SQL } from "@/lib/schema";

export type Params = unknown[];
export type QueryResult<T> = { rows: T[]; rowCount: number };
export type QueryFn = <T = Record<string, unknown>>(text: string, params?: Params) => Promise<QueryResult<T>>;

type Driver = {
  kind: "pg" | "pglite";
  query: QueryFn;
  exec: (sql: string) => Promise<void>;
  transaction: <T>(fn: (q: QueryFn) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
};

type GlobalState = { driver?: Promise<Driver>; migrated?: Promise<void> };

const g = globalThis as unknown as { __recurlaDb?: GlobalState };
const state: GlobalState = (g.__recurlaDb ??= {});

async function createDriver(): Promise<Driver> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX ?? 5) });
    const query: QueryFn = async (text, params) => {
      const res = await pool.query(text, params as never[]);
      return { rows: res.rows as never, rowCount: res.rowCount ?? 0 };
    };
    return {
      kind: "pg",
      query,
      exec: async (sql) => {
        await pool.query(sql);
      },
      transaction: async (fn) => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const q: QueryFn = async (text, params) => {
            const res = await client.query(text, params as never[]);
            return { rows: res.rows as never, rowCount: res.rowCount ?? 0 };
          };
          const out = await fn(q);
          await client.query("COMMIT");
          return out;
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR || path.join(process.cwd(), ".pglite");
  if (dir !== "memory://" && !dir.startsWith("memory")) fs.mkdirSync(dir, { recursive: true });
  const pg = new PGlite(dir);
  const query: QueryFn = async (text, params) => {
    const res = await pg.query(text, params as never[]);
    return { rows: res.rows as never, rowCount: res.affectedRows ?? res.rows.length };
  };
  return {
    kind: "pglite",
    query,
    exec: async (sql) => {
      await pg.exec(sql);
    },
    transaction: async (fn) => {
      return pg.transaction(async (tx) => {
        const q: QueryFn = async (text, params) => {
          const res = await tx.query(text, params as never[]);
          return { rows: res.rows as never, rowCount: res.affectedRows ?? res.rows.length };
        };
        return fn(q);
      }) as Promise<never>;
    },
    close: () => pg.close(),
  };
}

async function getDriver(): Promise<Driver> {
  state.driver ??= createDriver();
  return state.driver;
}

/** Ensures the schema exists (idempotent, once per process). */
export async function ensureDb(): Promise<void> {
  if (!state.migrated) {
    state.migrated = (async () => {
      const d = await getDriver();
      await d.exec(SCHEMA_SQL);
    })().catch((e) => {
      state.migrated = undefined;
      throw e;
    });
  }
  await state.migrated;
}

export const db: QueryFn = async (text, params) => {
  await ensureDb();
  const d = await getDriver();
  return d.query(text, params);
};

export async function tx<T>(fn: (q: QueryFn) => Promise<T>): Promise<T> {
  await ensureDb();
  const d = await getDriver();
  return d.transaction(fn);
}

export async function dbKind(): Promise<"pg" | "pglite"> {
  return (await getDriver()).kind;
}

/** Test helper: wipe all data (keeps schema). */
export async function truncateAll(): Promise<void> {
  await ensureDb();
  await db(
    `TRUNCATE merchants, sessions, auth_nonces, portal_sessions, plans, subscriptions, payments,
              webhooks, webhook_logs, api_keys, email_logs, chain_events RESTART IDENTITY CASCADE`,
  );
}

/** Test helper: drop cached driver so the next call re-reads env (e.g. new PGLITE_DIR). */
export async function resetDbConnection(): Promise<void> {
  if (state.driver) {
    const d = await state.driver.catch(() => null);
    if (d) await d.close().catch(() => {});
  }
  state.driver = undefined;
  state.migrated = undefined;
}

/* ------------------------- row helpers ------------------------- */

export function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  return Number(String(v));
}

export function nullableNum(v: unknown): number | null {
  return v === null || v === undefined ? null : num(v);
}

export function big(v: unknown): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(v);
  return BigInt(String(v ?? "0"));
}
