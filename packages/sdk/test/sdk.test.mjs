// SDK tests against the built package (run `npm run build` in packages/sdk first).
// node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { Recurla, RecurlaError, verifyWebhookSignature, signWebhookPayload } from "../dist/index.js";

function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    const { status = 200, body = {} } = await handler(String(url), init);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fn, calls };
}

test("requires an API key", () => {
  assert.throws(() => new Recurla({}), /apiKey is required/);
});

test("checkout.createLink posts the planId with the bearer key and returns the link", async () => {
  const { fn, calls } = mockFetch(() => ({
    body: { planId: "pl_abc", url: "https://recurla.com/pay/pl_abc", checkoutUrl: "https://recurla.com/pay/pl_abc", plan: { id: "pl_abc", name: "Pro", amount: "10000000", token: "USDC", intervalSecs: 2592000, active: true } },
  }));
  const recurla = new Recurla({ apiKey: "rk_test_123", baseUrl: "https://recurla.com/", fetch: fn });
  const link = await recurla.checkout.createLink({ planId: "pl_abc" });
  assert.equal(link.url, "https://recurla.com/pay/pl_abc");
  assert.equal(link.plan.token, "USDC");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://recurla.com/api/v1/checkout/links");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, "Bearer rk_test_123");
  assert.equal(calls[0].init.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(calls[0].init.body), { planId: "pl_abc" });
});

test("linkUrl builds the hosted checkout URL locally without a request", () => {
  const recurla = new Recurla({ apiKey: "rk_test_123", baseUrl: "https://recurla.com/" });
  assert.equal(recurla.checkout.linkUrl({ planId: "pl_abc" }), "https://recurla.com/pay/pl_abc");
  assert.equal(recurla.checkout.linkUrl({ planId: "a b" }), "https://recurla.com/pay/a%20b");
});

test("encodes list filters as a query string and skips empty values", async () => {
  const { fn, calls } = mockFetch(() => ({ body: { subscriptions: [] } }));
  const recurla = new Recurla({ apiKey: "rk_test_123", baseUrl: "https://api.example", fetch: fn });
  await recurla.subscriptions.list({ status: "past_due", planId: "pl_1", limit: 5, search: "" });
  await recurla.payments.list();
  await recurla.plans.list();
  assert.equal(calls[0].url, "https://api.example/api/v1/subscriptions?status=past_due&planId=pl_1&limit=5");
  assert.equal(calls[1].url, "https://api.example/api/v1/payments");
  assert.equal(calls[2].url, "https://api.example/api/v1/plans");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.body, undefined);
});

test("maps API errors to RecurlaError with status and code", async () => {
  const { fn } = mockFetch(() => ({ status: 404, body: { error: { code: "plan_not_found", message: "Plan not found for this API key" } } }));
  const recurla = new Recurla({ apiKey: "rk_test_123", baseUrl: "https://recurla.com", fetch: fn });
  await assert.rejects(
    () => recurla.checkout.createLink({ planId: "pl_missing" }),
    (err) => err instanceof RecurlaError && err.status === 404 && err.code === "plan_not_found" && /Plan not found/.test(err.message),
  );
});

test("webhook signatures: valid, tampered, wrong secret, stale, malformed", () => {
  const secret = "whsec_test";
  const body = JSON.stringify({ id: "evt_1", event: "payment.succeeded", data: { amount: "10000000" } });
  const now = 1_767_000_000;
  const header = signWebhookPayload(secret, body, now);
  assert.match(header, /^t=1767000000,v1=[0-9a-f]{64}$/);
  assert.equal(verifyWebhookSignature(secret, body, header, 300, now), true);
  assert.equal(verifyWebhookSignature(secret, body, header, 300, now + 300), true);
  assert.equal(verifyWebhookSignature(secret, body.replace("10000000", "99000000"), header, 300, now), false);
  assert.equal(verifyWebhookSignature("whsec_other", body, header, 300, now), false);
  assert.equal(verifyWebhookSignature(secret, body, header, 300, now + 301), false);
  assert.equal(verifyWebhookSignature(secret, body, "garbage", 300, now), false);
  assert.equal(verifyWebhookSignature(secret, body, "", 300, now), false);
});

test("React entry renders an anchor to the hosted checkout", async () => {
  let mod;
  try {
    mod = await import("../dist/react.js");
  } catch (e) {
    // React is an optional peer dependency: skip when it is not installed.
    if (e && e.code === "ERR_MODULE_NOT_FOUND") return;
    throw e;
  }
  const el = mod.RecurlaButton({ planId: "pl_abc", baseUrl: "https://recurla.com/" });
  assert.equal(el.type, "a");
  assert.equal(el.props.href, "https://recurla.com/pay/pl_abc");
  assert.equal(el.props.target, "_blank");
  assert.equal(el.props.children, "Subscribe");
  const custom = mod.RecurlaButton({ planId: "pl_abc", target: "_self", children: "Join now" });
  assert.equal(custom.props.href, "https://recurla.com/pay/pl_abc");
  assert.equal(custom.props.target, "_self");
  assert.equal(custom.props.children, "Join now");
});
