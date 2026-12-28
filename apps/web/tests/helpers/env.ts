/**
 * Test environment bootstrap. Import this FIRST in integration tests.
 * Each test file gets its own isolated embedded Postgres directory.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const base = path.join(os.tmpdir(), "opencode-recurla-tests");
fs.mkdirSync(base, { recursive: true });
const dir = fs.mkdtempSync(path.join(base, "db-"));
process.env.PGLITE_DIR = dir;
delete process.env.DATABASE_URL;

process.env.SOLANA_RPC_URL = process.env.SOLANA_RPC_URL || "http://127.0.0.1:8899";
process.env.NEXT_PUBLIC_SOLANA_RPC_URL = process.env.SOLANA_RPC_URL;
process.env.NEXT_PUBLIC_SOLANA_CLUSTER = process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "devnet";
process.env.NEXT_PUBLIC_APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
(process.env as Record<string, string>).NODE_ENV = "test";

export const TEST_DB_DIR = dir;
export const TEST_RPC_URL = process.env.SOLANA_RPC_URL;
export const IS_LOCAL = !/devnet|mainnet/.test(TEST_RPC_URL);
