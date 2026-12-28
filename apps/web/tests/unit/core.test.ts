import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  BPS_DENOMINATOR,
  DUNNING_MAX_ATTEMPTS,
  FEE_BPS,
  INTERVALS,
  buildSiwsMessage,
  computeFeeSplit,
  computeSplitForPull,
  formatTokenAmount,
  intervalFromPeriodHours,
  parseTokenAmount,
  shortAddress,
} from "@recurla/shared";
import { SCHEMA_SQL } from "@/lib/schema";
import { signWebhookPayload, verifyWebhookSignature } from "@/lib/webhooks";
import { classifyChargeError } from "@/lib/solana/charge";

describe("fee model (%0.99)", () => {
  it("splits 10 USDC into 9.901 merchant / 0.099 platform", () => {
    const { fee, merchantAmount } = computeFeeSplit(10_000_000n);
    expect(fee).toBe(99_000n);
    expect(merchantAmount).toBe(9_901_000n);
    expect(fee + merchantAmount).toBe(10_000_000n);
    // 99.01% / 0.99%
    expect(Number(merchantAmount) / 10_000_000).toBeCloseTo(0.9901, 10);
    expect(Number(fee) / 10_000_000).toBeCloseTo(0.0099, 10);
  });

  it("floors the fee so rounding always favors the merchant", () => {
    expect(computeFeeSplit(10_000n)).toEqual({ fee: 99n, merchantAmount: 9_901n });
    expect(computeFeeSplit(1_000n)).toEqual({ fee: 9n, merchantAmount: 991n });
    expect(computeFeeSplit(500n)).toEqual({ fee: 4n, merchantAmount: 496n });
    expect(computeFeeSplit(100n)).toEqual({ fee: 0n, merchantAmount: 100n });
    expect(computeFeeSplit(1n)).toEqual({ fee: 0n, merchantAmount: 1n });
    expect(computeFeeSplit(1_009_999n)).toEqual({ fee: 9_998n, merchantAmount: 1_000_001n }); // floor(9998.9901)
  });

  it("parts always add up to the gross amount", () => {
    for (const amount of [0n, 1n, 99n, 100n, 9999n, 10_000n, 12_345_678n, 999_999_999_999n]) {
      const { fee, merchantAmount } = computeFeeSplit(amount);
      expect(fee + merchantAmount).toBe(amount);
      expect(fee * BPS_DENOMINATOR).toBeLessThanOrEqual(amount * BigInt(FEE_BPS));
    }
    expect(FEE_BPS).toBe(99);
    expect(BPS_DENOMINATOR).toBe(10_000n);
  });

  it("handles partial pulls (part of the period already collected outside Recurla)", () => {
    // Fresh period: full split
    expect(computeSplitForPull(10_000_000n, 0n)).toEqual({ pullAmount: 10_000_000n, fee: 99_000n, merchantAmount: 9_901_000n });
    // Merchant already pulled their 9.901 → only the fee is left
    expect(computeSplitForPull(10_000_000n, 9_901_000n)).toEqual({ pullAmount: 99_000n, fee: 99_000n, merchantAmount: 0n });
    // 3 USDC already pulled (attributed to merchant first) → merchant remainder + full fee
    expect(computeSplitForPull(10_000_000n, 3_000_000n)).toEqual({ pullAmount: 7_000_000n, fee: 99_000n, merchantAmount: 6_901_000n });
    // Everything pulled → nothing left
    expect(computeSplitForPull(10_000_000n, 10_000_000n)).toEqual({ pullAmount: 0n, fee: 0n, merchantAmount: 0n });
    // Almost fully pulled: 9901 merchant + 97 fee → only 2 units of fee remain
    expect(computeSplitForPull(10_000n, 9_998n)).toEqual({ pullAmount: 2n, fee: 2n, merchantAmount: 0n });
    // Pulls never exceed what is left in the period
    for (const pulled of [0n, 1n, 4_999_999n, 9_900_999n, 9_901_000n, 9_999_999n, 10_000_000n]) {
      const r = computeSplitForPull(10_000_000n, pulled);
      expect(r.pullAmount).toBe(10_000_000n - pulled);
      expect(r.fee + r.merchantAmount).toBe(r.pullAmount);
    }
  });
});

describe("intervals, tokens and formatting", () => {
  it("maps billing intervals to whole hours accepted by the program", () => {
    expect(INTERVALS.daily.periodHours).toBe(24);
    expect(INTERVALS.weekly.periodHours).toBe(168);
    expect(INTERVALS.monthly.periodHours).toBe(720);
    expect(INTERVALS.yearly.periodHours).toBe(8760);
    for (const def of Object.values(INTERVALS)) {
      expect(def.periodHours * 3600).toBe(def.seconds);
      expect(def.periodHours).toBeLessThanOrEqual(8760); // program MAX_PLAN_PERIOD_HOURS
      expect(intervalFromPeriodHours(def.periodHours)?.key).toBe(def.key);
    }
  });

  it("parses and formats 6-decimal token amounts", () => {
    expect(parseTokenAmount("10")).toBe(10_000_000n);
    expect(parseTokenAmount("9.99")).toBe(9_990_000n);
    expect(parseTokenAmount("0.000001")).toBe(1n);
    expect(() => parseTokenAmount("1.1234567")).toThrow();
    expect(() => parseTokenAmount("abc")).toThrow();
    expect(formatTokenAmount(9_901_000n)).toBe("9.901000");
    expect(formatTokenAmount(9_901_000n, 6, { trim: true })).toBe("9.901");
    expect(formatTokenAmount(0n)).toBe("0.000000");
    expect(shortAddress("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU")).toBe("7xKX…gAsU");
  });
});

describe("SIWS message", () => {
  it("contains all required fields in order", () => {
    const msg = buildSiwsMessage({
      domain: "recurla.com",
      address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
      statement: "Sign in to your Recurla merchant dashboard.",
      uri: "https://recurla.com",
      chainId: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
      nonce: "abc123",
      issuedAt: "2026-01-01T00:00:00.000Z",
      expirationTime: "2026-01-01T00:10:00.000Z",
    });
    expect(msg).toBe(
      [
        "recurla.com wants you to sign in with your Solana account:",
        "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
        "",
        "Sign in to your Recurla merchant dashboard.",
        "",
        "URI: https://recurla.com",
        "Version: 1",
        "Chain ID: solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
        "Nonce: abc123",
        "Issued At: 2026-01-01T00:00:00.000Z",
        "Expiration Time: 2026-01-01T00:10:00.000Z",
      ].join("\n"),
    );
  });
});

describe("webhook signatures", () => {
  const secret = "whsec_test_secret";
  const body = JSON.stringify({ id: "evt_1", event: "payment.succeeded", data: { amount: "10000000" } });
  const now = 1_767_000_000;

  it("verifies a valid signature", () => {
    const header = signWebhookPayload(secret, body, now);
    expect(header).toMatch(/^t=1767000000,v1=[0-9a-f]{64}$/);
    expect(verifyWebhookSignature(secret, body, header, 300, now)).toBe(true);
    expect(verifyWebhookSignature(secret, body, header, 300, now + 299)).toBe(true);
  });

  it("rejects tampered bodies, wrong secrets and stale timestamps", () => {
    const header = signWebhookPayload(secret, body, now);
    expect(verifyWebhookSignature(secret, body.replace("10000000", "20000000"), header, 300, now)).toBe(false);
    expect(verifyWebhookSignature("whsec_other", body, header, 300, now)).toBe(false);
    expect(verifyWebhookSignature(secret, body, header, 300, now + 301)).toBe(false);
    expect(verifyWebhookSignature(secret, body, "t=abc,v1=zz", 300, now)).toBe(false);
    expect(verifyWebhookSignature(secret, body, "", 300, now)).toBe(false);
  });
});

describe("charge error classification", () => {
  it("recognises insufficient funds and missing token accounts", () => {
    expect(classifyChargeError(new Error("Transaction simulation failed: Error processing Instruction 2: custom program error: 0x1 ... Error: insufficient funds")).kind).toBe("insufficient_funds");
    expect(classifyChargeError({ message: "simulation failed", context: { logs: ["Program Tokenkeg... failed: insufficient funds"] } }).kind).toBe("insufficient_funds");
    expect(classifyChargeError(new Error("AccountNotInitialized")).kind).toBe("no_token_account");
    expect(classifyChargeError(new Error("rpc timeout")).kind).toBe("send_failed");
  });
});

describe("database schema", () => {
  it("inlined schema matches migrations/001_init.sql byte-for-byte", () => {
    const sqlFile = fs.readFileSync(path.resolve(__dirname, "../../migrations/001_init.sql"), "utf8");
    expect(SCHEMA_SQL).toBe(sqlFile);
  });

  it("contains every table from the brief (6.5) plus auth/session tables", () => {
    for (const table of ["merchants", "plans", "subscriptions", "payments", "webhooks", "webhook_logs", "api_keys", "sessions", "auth_nonces", "portal_sessions", "email_logs", "chain_events"]) {
      expect(SCHEMA_SQL).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
  });
});

describe("dunning constants", () => {
  it("marks past due on the third failure", () => {
    expect(DUNNING_MAX_ATTEMPTS).toBe(3);
  });
});
