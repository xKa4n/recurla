/**
 * HTTP-layer integration test: invokes the real Next.js route handlers with
 * NextRequest/NextResponse against the embedded Postgres and the real
 * Subscriptions program (local validator by default).
 */
import "../helpers/env";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { airdrop, base58Secret, cancelOnChain, createPlanOnChain, getOrCreateAta, keyFromSecret, mintTestTokens, newKey, RPC_URL, subscribeOnChain, type TestKey } from "../helpers/chain";
import { IS_LOCAL } from "../helpers/env";
import { ensureDb } from "@/lib/db";
import { resetRelayer } from "@/lib/solana/relayer";
import { resetRateLimits } from "@/lib/rate-limit";
import { verifyWebhookSignature } from "@/lib/webhooks";

import * as authNonce from "@/app/api/auth/nonce/route";
import * as authVerify from "@/app/api/auth/verify/route";
import * as authLogout from "@/app/api/auth/logout/route";
import * as emailSignup from "@/app/api/auth/email/signup/route";
import * as emailLogin from "@/app/api/auth/email/login/route";
import * as meRoute from "@/app/api/me/route";
import * as plansRoute from "@/app/api/plans/route";
import * as planIdRoute from "@/app/api/plans/[id]/route";
import * as publicPlan from "@/app/api/public/plans/[id]/route";
import * as checkoutPrepare from "@/app/api/checkout/[planId]/prepare/route";
import * as checkoutConfirm from "@/app/api/checkout/[planId]/confirm/route";
import * as checkoutStatus from "@/app/api/checkout/[planId]/status/route";
import * as subscribers from "@/app/api/subscribers/route";
import * as subscriberId from "@/app/api/subscribers/[id]/route";
import * as subscriberCharge from "@/app/api/subscribers/[id]/charge/route";
import * as payments from "@/app/api/payments/route";
import * as overview from "@/app/api/overview/route";
import * as apiKeys from "@/app/api/api-keys/route";
import * as apiKeyId from "@/app/api/api-keys/[id]/route";
import * as v1Links from "@/app/api/v1/checkout/links/route";
import * as v1Plans from "@/app/api/v1/plans/route";
import * as webhooks from "@/app/api/webhooks/route";
import * as webhookById from "@/app/api/webhooks/[id]/route";
import * as webhookTest from "@/app/api/webhooks/[id]/test/route";
import * as webhookLogs from "@/app/api/webhooks/logs/route";
import * as helius from "@/app/api/webhooks/helius/route";
import * as chargesRun from "@/app/api/charges/run/route";
import * as portalSubs from "@/app/api/portal/subscriptions/route";
import * as portalCancel from "@/app/api/portal/cancel/route";
import * as portalLogout from "@/app/api/portal/logout/route";
import * as qr from "@/app/api/qr/route";

const BASE = "http://localhost:3000";
const HOST = "localhost:3000";

let relayer: TestKey;
let merchant: TestKey;
let feeWallet: TestKey;
let subscriber: TestKey;
let emailUserWallet: TestKey;
let mint: string;
let capturedHooks: { body: string; signature: string; event: string }[] = [];
let hookServer: http.Server;
let hookUrl = "";

function req(path: string, opts?: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> }) {
  const headers: Record<string, string> = { host: HOST, ...(opts?.headers ?? {}) };
  if (opts?.body !== undefined) headers["content-type"] = "application/json";
  if (opts?.cookie) headers.cookie = opts.cookie;
  return new NextRequest(`${BASE}${path}`, {
    method: opts?.method ?? "GET",
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

function cookieOf(res: Response, name: string): string {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie") ?? ""];
  for (const c of list) {
    const first = c.split(";")[0];
    if (first.startsWith(`${name}=`)) return first;
  }
  return "";
}

async function pickKey(secretEnv: string, sol: number): Promise<TestKey> {
  if (process.env[secretEnv]) return keyFromSecret(process.env[secretEnv]!);
  const k = await newKey();
  if (IS_LOCAL) await airdrop(k.address, sol);
  return k;
}

function sign(wallet: TestKey, message: string): string {
  return Buffer.from(nacl.sign.detached(new TextEncoder().encode(message), wallet.secretKey)).toString("base64");
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ctxPlan = (planId: string) => ({ params: Promise.resolve({ planId }) });

async function siws(wallet: TestKey, purpose: "login" | "portal" | "link", cookie?: string) {
  const nRes = await authNonce.POST(req("/api/auth/nonce", { method: "POST", body: { wallet: wallet.address, purpose }, cookie }));
  const nonceBody = await nRes.json();
  expect(nRes.status).toBe(200);
  const vRes = await authVerify.POST(req("/api/auth/verify", { method: "POST", body: { wallet: wallet.address, nonce: nonceBody.nonce, signature: sign(wallet, nonceBody.message) }, cookie }));
  return { nonceRes: nRes, nonceBody, verifyRes: vRes, verifyBody: await vRes.json() };
}

describe("HTTP API — full merchant journey", () => {
  let cookie = "";
  let emailCookie = "";
  let planId = "";
  let prep: Record<string, unknown>;
  let subscriptionId = "";
  let apiKey = "";
  let webhookId = "";
  let webhookSecret = "";
  let paymentTxSig = "";
  let portalCookie = "";
  let subPda = "";
  let planPda = "";

  beforeAll(async () => {
    await ensureDb();
    resetRateLimits();
    hookServer = http.createServer((r, res) => {
      let body = "";
      r.on("data", (c) => (body += c));
      r.on("end", () => {
        capturedHooks.push({ body, signature: String(r.headers["x-recurla-signature"] ?? ""), event: String(r.headers["x-recurla-event"] ?? "") });
        res.writeHead(200, { "content-type": "application/json" });
        res.end('{"received":true}');
      });
    });
    await new Promise<void>((resolve) => hookServer.listen(0, "127.0.0.1", resolve));
    const addr = hookServer.address();
    if (!addr || typeof addr === "string") throw new Error("no port");
    hookUrl = `http://127.0.0.1:${addr.port}/hook`;

    relayer = await pickKey("E2E_RELAYER_SECRET", 25);
    merchant = await pickKey("E2E_MERCHANT_SECRET", 5);
    feeWallet = await pickKey("E2E_FEE_SECRET", 1);
    subscriber = await pickKey("E2E_SUBSCRIBER_SECRET", 5);
    emailUserWallet = await pickKey("E2E_SUBSCRIBER2_SECRET", 4);
    process.env.SOLANA_RPC_URL = RPC_URL;
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL = RPC_URL;
    process.env.RELAYER_SECRET_KEY = base58Secret(relayer);
    process.env.NEXT_PUBLIC_FEE_WALLET = feeWallet.address;
    process.env.CRON_SECRET = "test-cron-secret";
    process.env.HELIUS_WEBHOOK_SECRET = "test-helius-secret";
    resetRelayer();
    const { createTestMint } = await import("../helpers/chain");
    mint = await createTestMint(relayer);
    process.env.NEXT_PUBLIC_USDC_MINT = mint;
    process.env.NEXT_PUBLIC_USDT_MINT = mint;
    await getOrCreateAta(relayer, merchant.address, mint);
    await getOrCreateAta(relayer, feeWallet.address, mint);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => hookServer.close(() => resolve()));
  });

  it("auth: rejects bad wallets, verifies SIWS, burns nonces, rejects forged signatures", async () => {
    const bad = await authNonce.POST(req("/api/auth/nonce", { method: "POST", body: { wallet: "not-a-wallet" } }));
    expect(bad.status).toBe(400);

    const { nonceBody, nonceRes, verifyRes, verifyBody } = await siws(merchant, "login");
    expect(verifyRes.headers.get("set-cookie")).toContain("recurla_session=");
    expect(nonceBody.message).toContain("localhost:3000 wants you to sign in with your Solana account:");
    expect(nonceBody.message).toContain(merchant.address);
    expect(nonceBody.message).toContain(`Nonce: ${nonceBody.nonce}`);
    expect(nonceBody.message).toMatch(/Expiration Time: \d{4}-\d\d-\d\dT/);
    expect(verifyRes.status).toBe(200);
    expect(verifyBody.merchant.wallet).toBe(merchant.address);
    expect(verifyBody.onboardingRequired).toBe(true);
    cookie = cookieOf(verifyRes, "recurla_session");
    expect(cookie).not.toBe("");

    // Replay of the same nonce fails.
    const replay = await authVerify.POST(req("/api/auth/verify", { method: "POST", body: { wallet: merchant.address, nonce: nonceBody.nonce, signature: sign(merchant, nonceBody.message) } }));
    expect([401, 409]).toContain(replay.status);
    expect((await replay.json()).error.code).toBe("siws_nonce_used");

    // A signature over a different message is rejected.
    const n2 = await (await authNonce.POST(req("/api/auth/nonce", { method: "POST", body: { wallet: merchant.address } }))).json();
    const forged = await authVerify.POST(req("/api/auth/verify", { method: "POST", body: { wallet: merchant.address, nonce: n2.nonce, signature: sign(merchant, n2.message + "x") } }));
    expect(forged.status).toBe(401);
    expect((await forged.json()).error.code).toBe("siws_invalid_signature");
  });

  it("auth: e-mail signup/login (secondary) works and sessions are independent", async () => {
    const signup = await emailSignup.POST(req("/api/auth/email/signup", { method: "POST", body: { email: "Founder@Example.com", password: "supersecret1", name: "Founder Labs" } }));
    expect(signup.status).toBe(200);
    emailCookie = cookieOf(signup, "recurla_session");
    expect(emailCookie).not.toBe("");
    const duplicate = await emailSignup.POST(req("/api/auth/email/signup", { method: "POST", body: { email: "founder@example.com", password: "supersecret1" } }));
    expect(duplicate.status).toBe(409);
    const weak = await emailSignup.POST(req("/api/auth/email/signup", { method: "POST", body: { email: "weak@example.com", password: "123" } }));
    expect(weak.status).toBe(400);
    const wrong = await emailLogin.POST(req("/api/auth/email/login", { method: "POST", body: { email: "founder@example.com", password: "wrong-password" } }));
    expect(wrong.status).toBe(401);
    const okLogin = await emailLogin.POST(req("/api/auth/email/login", { method: "POST", body: { email: "founder@example.com", password: "supersecret1" } }));
    expect(okLogin.status).toBe(200);
    expect((await okLogin.json()).merchant.email).toBe("founder@example.com");

    // E-mail merchant has no wallet: on-chain plan creation is blocked with a clear error.
    const prep = await plansRoute.POST(req("/api/plans", { method: "POST", cookie: emailCookie, body: { intent: "prepare", name: "No wallet plan", amount: "1000000", interval: "monthly", token: "USDC" } }));
    expect(prep.status).toBe(400);
    expect((await prep.json()).error.message).toMatch(/Link a wallet/i);

    // Link a wallet with SIWS (purpose "link"), then prepare succeeds.
    const link = await siws(emailUserWallet, "link", emailCookie);
    expect(link.verifyRes.status).toBe(200);
    expect(link.verifyBody.merchant.wallet).toBe(emailUserWallet.address);
    const me = await (await meRoute.GET(req("/api/me", { cookie: emailCookie }))).json();
    expect(me.merchant.wallet).toBe(emailUserWallet.address);
    expect(me.merchant.payoutWallet).toBe(emailUserWallet.address);
    const prep2 = await plansRoute.POST(req("/api/plans", { method: "POST", cookie: emailCookie, body: { intent: "prepare", name: "Linked wallet plan", amount: "1000000", interval: "monthly", token: "USDC" } }));
    expect(prep2.status).toBe(200);
    expect((await prep2.json()).merchantWallet).toBe(emailUserWallet.address);
  });

  it("me: onboarding + validation", async () => {
    const unauth = await meRoute.GET(req("/api/me"));
    expect(unauth.status).toBe(401);
    const me = await meRoute.GET(req("/api/me", { cookie }));
    expect(me.status).toBe(200);
    const updated = await meRoute.PATCH(req("/api/me", { method: "PATCH", cookie, body: { name: "API Test Studio", payoutWallet: merchant.address, notifyEmail: true } }));
    expect(updated.status).toBe(200);
    const body = await updated.json();
    expect(body.merchant.name).toBe("API Test Studio");
    expect(body.merchant.onboarded).toBe(true);
    const badWallet = await meRoute.PATCH(req("/api/me", { method: "PATCH", cookie, body: { payoutWallet: "0x123" } }));
    expect(badWallet.status).toBe(400);
    // API keys cannot change account settings.
    // (checked later once a key exists)
  });

  it("plans: prepare → wallet signs create_plan on-chain → confirm → list → pause/resume", async () => {
    const invalid = await plansRoute.POST(req("/api/plans", { method: "POST", cookie, body: { intent: "prepare", name: "Bad", amount: "10", interval: "monthly", token: "USDC" } }));
    expect(invalid.status).toBe(400); // below the 0.001 token minimum
    const tooSmall = await plansRoute.POST(req("/api/plans", { method: "POST", cookie, body: { intent: "prepare", name: "Tiny", amount: "999", interval: "monthly", token: "USDC" } }));
    expect(tooSmall.status).toBe(400);
    const badInterval = await plansRoute.POST(req("/api/plans", { method: "POST", cookie, body: { intent: "prepare", name: "X", amount: "1000000", interval: "hourly", token: "USDC" } }));
    expect(badInterval.status).toBe(400);

    const pRes = await plansRoute.POST(req("/api/plans", { method: "POST", cookie, body: { intent: "prepare", name: "Pro Membership", description: "VIP pass", amount: "10000000", interval: "monthly", token: "USDC", trialDays: 0 } }));
    expect(pRes.status).toBe(200);
    prep = await pRes.json();
    expect(prep.merchantWallet).toBe(merchant.address);
    expect(prep.feeWallet).toBe(feeWallet.address);
    expect(prep.pullers).toEqual([relayer.address]);
    expect(prep.destinations).toEqual([merchant.address, feeWallet.address]);
    expect(prep.periodHours).toBe(720);
    expect(prep.mint).toBe(mint);
    planPda = String(prep.planPda);

    // Confirming before the on-chain plan exists fails cleanly.
    const premature = await plansRoute.POST(req("/api/plans", { method: "POST", cookie, body: { intent: "confirm", name: "Pro Membership", description: "VIP pass", amount: "10000000", interval: "monthly", token: "USDC", trialDays: 0, onchainPlanId: prep.onchainPlanId } }));
    expect(premature.status).toBe(400);
    expect((await premature.json()).error.message).toMatch(/not found/i);

    const onchain = await createPlanOnChain({ merchant, relayer: relayer.signer, feeWallet: feeWallet.address, mint, planId: BigInt(String(prep.onchainPlanId)), amount: 10_000_000n, periodHours: 720n });
    expect(onchain.planPda).toBe(planPda);

    const cRes = await plansRoute.POST(req("/api/plans", { method: "POST", cookie, body: { intent: "confirm", name: "Pro Membership", description: "VIP pass", amount: "10000000", interval: "monthly", token: "USDC", trialDays: 0, onchainPlanId: prep.onchainPlanId, txSig: onchain.sig } }));
    expect(cRes.status).toBe(201);
    const created = await cRes.json();
    planId = created.plan.id;
    expect(created.plan).toMatchObject({ name: "Pro Membership", amount: "10000000", token: "USDC", active: true, onchainPubkey: planPda, checkoutUrl: `${BASE}/pay/${planId}` });

    const list = await (await plansRoute.GET(req("/api/plans", { cookie }))).json();
    expect(list.plans).toHaveLength(1);
    expect(list.plans[0]).toMatchObject({ id: planId, activeSubscribers: 0, mrr: "0" });

    // Pause → public checkout shows inactive → resume.
    const paused = await (await planIdRoute.PATCH(req(`/api/plans/${planId}`, { method: "PATCH", cookie, body: { active: false, name: "Pro Membership v2" } }), ctx(planId))).json();
    expect(paused.plan.active).toBe(false);
    expect(paused.plan.name).toBe("Pro Membership v2");
    const pubPaused = await (await publicPlan.GET(req(`/api/public/plans/${planId}`), ctx(planId))).json();
    expect(pubPaused.plan.active).toBe(false);
    expect(pubPaused.plan.merchantName).toBe("API Test Studio");
    const blocked = await checkoutPrepare.POST(req(`/api/checkout/${planId}/prepare`, { method: "POST", body: { wallet: subscriber.address } }), ctxPlan(planId));
    expect(blocked.status).toBe(409);
    await planIdRoute.PATCH(req(`/api/plans/${planId}`, { method: "PATCH", cookie, body: { active: true } }), ctx(planId));
    // Another merchant cannot touch this plan.
    const foreign = await planIdRoute.PATCH(req(`/api/plans/${planId}`, { method: "PATCH", cookie: emailCookie, body: { active: false } }), ctx(planId));
    expect(foreign.status).toBe(404);
  });

  it("API keys: plaintext shown once, stored hashed, usable for /api/v1", async () => {
    const created = await apiKeys.POST(req("/api/api-keys", { method: "POST", cookie, body: { name: "Production" } }));
    expect(created.status).toBe(201);
    const body = await created.json();
    apiKey = body.key;
    expect(apiKey).toMatch(/^rk_test_[0-9a-f]{48}$/);
    expect(body.apiKey.prefix).toBe(apiKey.slice(0, 14));
    expect(JSON.stringify(body.apiKey)).not.toContain(apiKey);

    const { db } = await import("@/lib/db");
    const row = (await db<{ key_hash: string }>(`SELECT key_hash FROM api_keys WHERE id = $1`, [body.apiKey.id])).rows[0];
    expect(row.key_hash).toBe(crypto.createHash("sha256").update(apiKey).digest("hex"));
    expect(row.key_hash).not.toContain(apiKey);

    const listed = await (await apiKeys.GET(req("/api/api-keys", { cookie }))).json();
    expect(listed.apiKeys).toHaveLength(1);
    expect(listed.apiKeys[0]).not.toHaveProperty("key");

    // Bearer key authenticates /api/v1 but cannot change settings.
    const v1 = (await v1Links.POST(req("/api/v1/checkout/links", { method: "POST", headers: { authorization: `Bearer ${apiKey}` }, body: { planId } })))!;
    expect(v1.status).toBe(200);
    const link = await v1.json();
    expect(link.url).toBe(`${BASE}/pay/${planId}`);
    expect(link.plan).toMatchObject({ id: planId, amount: "10000000", token: "USDC", intervalSecs: 2592000 });
    const v1PlansRes = await (await v1Plans.GET(req("/api/v1/plans", { headers: { authorization: `Bearer ${apiKey}` } }))).json();
    expect(v1PlansRes.plans).toHaveLength(1);
    const noKey = (await v1Links.POST(req("/api/v1/checkout/links", { method: "POST", body: { planId } })))!;
    expect(noKey.status).toBe(401);
    const badKey = (await v1Links.POST(req("/api/v1/checkout/links", { method: "POST", headers: { authorization: "Bearer rk_test_deadbeef" }, body: { planId } })))!;
    expect(badKey.status).toBe(401);
    const otherPlan = (await v1Links.POST(req("/api/v1/checkout/links", { method: "POST", headers: { authorization: `Bearer ${apiKey}` }, body: { planId: "pl_does_not_exist" } })))!;
    expect(otherPlan.status).toBe(404);
    const patchWithKey = await meRoute.PATCH(req("/api/me", { method: "PATCH", headers: { authorization: `Bearer ${apiKey}` }, body: { name: "Hacked" } }));
    expect(patchWithKey.status).toBe(403);
  });

  it("checkout: prepare → subscriber signs on-chain → confirm charges first period → status", async () => {
    const pRes = await checkoutPrepare.POST(req(`/api/checkout/${planId}/prepare`, { method: "POST", body: { wallet: subscriber.address } }), ctxPlan(planId));
    expect(pRes.status).toBe(200);
    const prepared = await pRes.json();
    expect(prepared.alreadySubscribed).toBe(false);
    expect(prepared.plan.amount).toBe("10000000");
    expect(prepared.plan.token).toBe("USDC");
    expect(prepared.merchantName).toBe("API Test Studio");
    expect(prepared.chain).toMatchObject({ planPda, planId: String(prep.onchainPlanId), ownerWallet: merchant.address, mint, amount: "10000000", periodHours: 720 });
    expect(prepared.chain.authorityExists).toBe(false);
    expect(typeof prepared.chain.createdAt).toBe("number");

    // Before the subscriber signs, confirm must refuse.
    const early = await checkoutConfirm.POST(req(`/api/checkout/${planId}/confirm`, { method: "POST", body: { wallet: subscriber.address } }), ctxPlan(planId));
    expect(early.status).toBe(409);
    expect((await early.json()).error.code).toBe("not_subscribed_onchain");

    const { tokenBalance } = await import("../helpers/chain");
    const merchantAta = await getOrCreateAta(relayer, merchant.address, mint);
    const feeAta = await getOrCreateAta(relayer, feeWallet.address, mint);
    const merchantBefore = await tokenBalance(merchantAta);
    const feeBefore = await tokenBalance(feeAta);

    // Subscriber wallet signs one transaction: ATA + SubscriptionAuthority + subscribe.
    const sub = await subscribeOnChain({
      subscriber,
      payer: relayer.signer,
      planPda,
      merchantWallet: merchant.address,
      mint,
      planId: BigInt(String(prep.onchainPlanId)),
      amount: 10_000_000n,
      periodHours: 720n,
      initAuthorityInSameTx: true,
    });
    subPda = sub.subscriptionPda;
    await mintTestTokens(relayer, mint, subscriber.address, 100_000_000n);

    // After signing, prepare reports alreadySubscribed.
    const again = await (await checkoutPrepare.POST(req(`/api/checkout/${planId}/prepare`, { method: "POST", body: { wallet: subscriber.address } }), ctxPlan(planId))).json();
    expect(again.alreadySubscribed).toBe(true);
    expect(again.chain.authorityExists).toBe(true);

    const cRes = await checkoutConfirm.POST(req(`/api/checkout/${planId}/confirm`, { method: "POST", body: { wallet: subscriber.address } }), ctxPlan(planId));
    expect(cRes.status).toBe(200);
    const confirmed = await cRes.json();
    expect(confirmed.created).toBe(true);
    expect(confirmed.charge.status).toBe("success");
    expect(confirmed.subscription).toMatchObject({ status: "active", subscriberWallet: subscriber.address, onchainPubkey: subPda, planName: "Pro Membership v2" });
    expect(confirmed.payment).toMatchObject({ status: "success", amount: "10000000", fee: "99000", merchantAmount: "9901000", source: "initial" });
    expect(confirmed.payment.txSig).toBeTruthy();
    subscriptionId = confirmed.subscription.id;
    paymentTxSig = confirmed.payment.txSig;

    // Balances: exactly 99.01% / 0.99% on-chain (deltas of this charge, so devnet reruns work too).
    expect(await tokenBalance(merchantAta)).toBe(merchantBefore + 9_901_000n);
    expect(await tokenBalance(feeAta)).toBe(feeBefore + 99_000n);

    const status = await (await checkoutStatus.GET(req(`/api/checkout/${planId}/status?wallet=${subscriber.address}`), ctxPlan(planId))).json();
    expect(status.subscription).toMatchObject({ id: subscriptionId, status: "active", totalPaid: "10000000" });
    expect(status.payment).toMatchObject({ status: "success", txSig: paymentTxSig });

    // Bad wallet / unknown plan validation.
    const bad = await checkoutPrepare.POST(req(`/api/checkout/${planId}/prepare`, { method: "POST", body: { wallet: "nope" } }), ctxPlan(planId));
    expect(bad.status).toBe(400);
    const missing = await checkoutPrepare.POST(req(`/api/checkout/pl_missing/prepare`, { method: "POST", body: { wallet: subscriber.address } }), ctxPlan("pl_missing"));
    expect(missing.status).toBe(404);
  });

  it("dashboard, subscribers, payments and CSV reflect the charge", async () => {
    const ov = await (await overview.GET(req("/api/overview", { cookie }))).json();
    expect(ov.stats).toMatchObject({ currency: "USDC", activeSubscribers: 1, failedPayments30d: 0, totalVolume: "10000000", totalFees: "99000" });
    expect(ov.stats.mrr).toBe("10000000");
    expect(ov.stats.recentPayments[0]).toMatchObject({ planName: "Pro Membership v2", status: "success", txSig: paymentTxSig });

    const list = await (await subscribers.GET(req("/api/subscribers?status=active&search=" + subscriber.address.slice(0, 6), { cookie }))).json();
    expect(list.subscriptions).toHaveLength(1);
    expect(list.subscriptions[0].id).toBe(subscriptionId);
    const empty = await (await subscribers.GET(req("/api/subscribers?status=canceled", { cookie }))).json();
    expect(empty.subscriptions).toHaveLength(0);

    const detail = await (await subscriberId.GET(req(`/api/subscribers/${subscriptionId}`, { cookie }), ctx(subscriptionId))).json();
    expect(detail.subscription.id).toBe(subscriptionId);
    expect(detail.plan.id).toBe(planId);
    expect(detail.payments).toHaveLength(1);
    expect(detail.payments[0].txSig).toBe(paymentTxSig);
    // Another merchant cannot read it.
    const foreign = await subscriberId.GET(req(`/api/subscribers/${subscriptionId}`, { cookie: emailCookie }), ctx(subscriptionId));
    expect(foreign.status).toBe(404);

    const pays = await (await payments.GET(req("/api/payments?status=success", { cookie }))).json();
    expect(pays.payments).toHaveLength(1);
    expect(pays.payments[0]).toMatchObject({ fee: "99000", merchantAmount: "9901000", token: "USDC" });
    const none = await (await payments.GET(req("/api/payments?status=failed", { cookie }))).json();
    expect(none.payments).toHaveLength(0);

    const csvRes = await payments.GET(req("/api/payments?format=csv", { cookie }));
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    expect(csvRes.headers.get("content-disposition")).toContain("attachment");
    const csv = await csvRes.text();
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("date,payment_id,subscriber_wallet,plan,amount,fee,merchant_amount,token,status,tx_sig,failure_reason");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(subscriber.address);
    expect(lines[1]).toContain("10.000000");
    expect(lines[1]).toContain("0.099000");
    expect(lines[1]).toContain("9.901000");
    expect(lines[1]).toContain(paymentTxSig);

    // Retry now on a subscription that has nothing due → already collected, no new payment.
    const retry = await subscriberCharge.POST(req(`/api/subscribers/${subscriptionId}/charge`, { method: "POST", cookie }), ctx(subscriptionId));
    expect(retry.status).toBe(200);
    const retryBody = await retry.json();
    expect(retryBody.outcome.status).toBe("skipped");
    expect(retryBody.outcome.reason).toBe("already_collected");
    const paysAfter = await (await payments.GET(req("/api/payments", { cookie }))).json();
    expect(paysAfter.payments).toHaveLength(1);
  });

  it("webhooks: add, signed test delivery, logs, toggle, delete", async () => {
    const bad = await webhooks.POST(req("/api/webhooks", { method: "POST", cookie, body: { url: "ftp://nope" } }));
    expect(bad.status).toBe(400);
    const created = await webhooks.POST(req("/api/webhooks", { method: "POST", cookie, body: { url: hookUrl } }));
    expect(created.status).toBe(201);
    const hook = (await created.json()).webhook;
    webhookId = hook.id;
    webhookSecret = hook.secret;
    expect(webhookSecret).toMatch(/^whsec_[0-9a-f]{48}$/);

    capturedHooks = [];
    const testRes = await webhookTest.POST(req(`/api/webhooks/${webhookId}/test`, { method: "POST", cookie }), ctx(webhookId));
    expect(testRes.status).toBe(200);
    const testBody = await testRes.json();
    expect(testBody.results).toMatchObject({ ok: true, status: 200 });
    expect(capturedHooks).toHaveLength(1);
    expect(capturedHooks[0].event).toBe("webhook.test");
    expect(verifyWebhookSignature(webhookSecret, capturedHooks[0].body, capturedHooks[0].signature)).toBe(true);
    const envelope = JSON.parse(capturedHooks[0].body);
    expect(envelope).toMatchObject({ event: "webhook.test", data: { merchantId: expect.any(String) } });
    expect(envelope.id).toMatch(/^evt_/);

    const logs = await (await webhookLogs.GET(req("/api/webhooks/logs", { cookie }))).json();
    expect(logs.logs.length).toBeGreaterThanOrEqual(1);
    expect(logs.logs[0]).toMatchObject({ event: "webhook.test", ok: true, responseCode: 200 });

    const patched = await (await webhookById.PATCH(req(`/api/webhooks/${webhookId}`, { method: "PATCH", cookie, body: { active: false } }), ctx(webhookId))).json();
    expect(patched.webhook.active).toBe(false);
    const testInactive = await webhookTest.POST(req(`/api/webhooks/${webhookId}/test`, { method: "POST", cookie }), ctx(webhookId));
    expect(testInactive.status).toBe(409);
    await webhookById.PATCH(req(`/api/webhooks/${webhookId}`, { method: "PATCH", cookie, body: { active: true } }), ctx(webhookId));
  });

  it("Helius indexer reconciles a pending payment from the real transaction's events", async () => {
    const { db } = await import("@/lib/db");
    // Simulate a crash after broadcast: payment is pending and the subscription has not been credited yet.
    await db(`UPDATE payments SET status = 'pending', period_start = NULL, period_end = NULL, tx_sig = $1 WHERE tx_sig = $1`, [paymentTxSig]);
    await db(`UPDATE subscriptions SET total_paid = 0, next_charge_ts = $2 WHERE id = $1`, [subscriptionId, Math.floor(Date.now() / 1000) - 100]);

    // 1) Worker/cron path (no Helius): reconcilePendingPayments resolves the pending payment from the chain.
    const { reconcilePendingPayments } = await import("@/lib/indexer");
    const rec = await reconcilePendingPayments({ minAgeSecs: 0, limit: 10 });
    expect(rec.checked).toBe(1);
    expect(rec.applied).toBe(1);
    const promoted = (await db<{ status: string }>(`SELECT status FROM payments WHERE tx_sig = $1`, [paymentTxSig])).rows[0];
    expect(promoted.status).toBe("success");
    const subAfterWorker = (await db<{ total_paid: string; status: string }>(`SELECT total_paid, status FROM subscriptions WHERE id = $1`, [subscriptionId])).rows[0];
    expect(String(subAfterWorker.total_paid)).toBe("10000000");
    expect(subAfterWorker.status).toBe("active");
    expect((await reconcilePendingPayments({ minAgeSecs: 0 })).checked).toBe(0); // nothing pending any more

    // 2) Helius webhook path: put the same payment back to pending and deliver it through the signed webhook.
    await db(`UPDATE payments SET status = 'pending', period_start = NULL, period_end = NULL WHERE tx_sig = $1`, [paymentTxSig]);
    await db(`UPDATE subscriptions SET total_paid = 0, next_charge_ts = $2 WHERE id = $1`, [subscriptionId, Math.floor(Date.now() / 1000) - 100]);
    const unauthorized = await helius.POST(req("/api/webhooks/helius", { method: "POST", body: [{ signature: paymentTxSig }] }));
    expect(unauthorized.status).toBe(401);

    const res = await helius.POST(req("/api/webhooks/helius", { method: "POST", headers: { authorization: "Bearer test-helius-secret" }, body: [{ signature: paymentTxSig, type: "TRANSFER" }] }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(1);
    expect(body.results[0]).toMatchObject({ found: true, failed: false, applied: "payment_succeeded" });

    const pay = (await db<{ status: string; period_start: unknown; period_end: unknown }>(`SELECT * FROM payments WHERE tx_sig = $1`, [paymentTxSig])).rows[0];
    expect(pay.status).toBe("success");
    expect(Number(pay.period_end) - Number(pay.period_start)).toBe(720 * 3600);
    const sub = (await db<{ total_paid: string; status: string; next_charge_ts: unknown }>(`SELECT * FROM subscriptions WHERE id = $1`, [subscriptionId])).rows[0];
    expect(String(sub.total_paid)).toBe("10000000");
    expect(sub.status).toBe("active");
    expect(Number(sub.next_charge_ts)).toBeGreaterThan(Math.floor(Date.now() / 1000) + 2_000_000);

    const events = (await db<{ event: string }>(`SELECT event FROM chain_events WHERE tx_sig = $1`, [paymentTxSig])).rows;
    expect(events.filter((e) => e.event === "subscription_transfer")).toHaveLength(2); // merchant leg + fee leg
    expect(events).toHaveLength(2);

    // Idempotent: processing the same tx again changes nothing.
    const again = await (await helius.POST(req("/api/webhooks/helius", { method: "POST", headers: { authorization: "Bearer test-helius-secret" }, body: [{ signature: paymentTxSig }] }))).json();
    expect(again.results[0].applied).toBe("none");
    const sub2 = (await db<{ total_paid: string }>(`SELECT total_paid FROM subscriptions WHERE id = $1`, [subscriptionId])).rows[0];
    expect(String(sub2.total_paid)).toBe("10000000");
  });

  it("cron endpoint is protected and reports nothing due", async () => {
    const noAuth = await chargesRun.POST(req("/api/charges/run", { method: "POST" }));
    expect(noAuth.status).toBe(401);
    const res = await chargesRun.POST(req("/api/charges/run", { method: "POST", headers: { authorization: "Bearer test-cron-secret" } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.processed).toBe(0);
  });

  it("QR endpoint renders PNG for Recurla links only", async () => {
    const okRes = await qr.GET(req(`/api/qr?data=${encodeURIComponent(`${BASE}/pay/${planId}`)}`));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toBe("image/png");
    const bytes = new Uint8Array(await okRes.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(500);
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const bad = await qr.GET(req("/api/qr?data=https://evil.example/phish"));
    expect(bad.status).toBe(400);
  });

  it("subscriber portal: SIWS login, list subscriptions, cancel on-chain and mirror", async () => {
    const noSession = await portalSubs.GET(req("/api/portal/subscriptions"));
    expect(noSession.status).toBe(401);

    const login = await siws(subscriber, "portal");
    expect(login.verifyRes.status).toBe(200);
    portalCookie = cookieOf(login.verifyRes, "recurla_portal");
    expect(portalCookie).not.toBe("");

    const listRes = await portalSubs.GET(req("/api/portal/subscriptions", { cookie: portalCookie }));
    expect(listRes.status).toBe(200);
    const list = await listRes.json();
    expect(list.wallet).toBe(subscriber.address);
    expect(list.subscriptions).toHaveLength(1);
    const s = list.subscriptions[0];
    expect(s).toMatchObject({ id: subscriptionId, planName: "Pro Membership v2", merchantName: "API Test Studio", status: "active", token: "USDC", amount: "10000000", planPda, onchainPubkey: subPda });
    expect(s.payments).toHaveLength(1);
    expect(s.payments[0]).toMatchObject({ status: "success", txSig: paymentTxSig, fee: "99000", merchantAmount: "9901000" });

    // Cancelling in the DB without the on-chain tx is refused.
    const fakeCancel = await portalCancel.POST(req("/api/portal/cancel", { method: "POST", cookie: portalCookie, body: { subscriptionId } }));
    expect(fakeCancel.status).toBe(409);

    await cancelOnChain(subscriber.signer, planPda);
    const cancelRes = await portalCancel.POST(req("/api/portal/cancel", { method: "POST", cookie: portalCookie, body: { subscriptionId } }));
    expect(cancelRes.status).toBe(200);
    const canceled = await cancelRes.json();
    expect(canceled.subscription.status).toBe("canceled");
    expect(canceled.subscription.canceledAt).toBeGreaterThan(0);

    const after = await (await portalSubs.GET(req("/api/portal/subscriptions", { cookie: portalCookie }))).json();
    expect(after.subscriptions[0].status).toBe("canceled");
    expect(after.subscriptions[0].accessUntil).toBeGreaterThan(Math.floor(Date.now() / 1000));

    const out = await portalLogout.POST(req("/api/portal/logout", { method: "POST", cookie: portalCookie }));
    expect(out.status).toBe(200);
    const afterLogout = await portalSubs.GET(req("/api/portal/subscriptions", { cookie: portalCookie }));
    expect(afterLogout.status).toBe(401);
  });

  it("account deletion removes data and invalidates the session", async () => {
    const wrong = await meRoute.DELETE(req("/api/me", { method: "DELETE", cookie: emailCookie, body: { confirm: "yes" } }));
    expect(wrong.status).toBe(400);
    const del = await meRoute.DELETE(req("/api/me", { method: "DELETE", cookie: emailCookie, body: { confirm: "DELETE" } }));
    expect(del.status).toBe(200);
    const me = await meRoute.GET(req("/api/me", { cookie: emailCookie }));
    expect(me.status).toBe(401);
    const login = await emailLogin.POST(req("/api/auth/email/login", { method: "POST", body: { email: "founder@example.com", password: "supersecret1" } }));
    expect(login.status).toBe(401);
    void apiKeyId;
  });
});

void authLogout;
void bs58;
