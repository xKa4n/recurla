/**
 * Browser end-to-end test (Playwright + a WebCrypto "Phantom" mock wallet):
 *   wallet sign-up/login → dashboard → create a plan on-chain (real program)
 *   → subscriber checkout → first payment → portal cancel → dashboard reflects it.
 *
 * Requires: dev server on BASE_URL (default http://localhost:3005) and the demo
 * seed (scripts/seed.ts). Run: npx tsx scripts/browser-e2e.ts
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import bs58 from "bs58";

const root = path.resolve(import.meta.dirname, "..");
const keys = JSON.parse(fs.readFileSync(path.join(root, ".demo-keys.json"), "utf8")) as Record<string, { address: string; secretKey: string }>;
const BASE = process.env.BASE_URL || "http://localhost:3005";
const SHOTS = process.env.SHOTS_DIR || path.join(process.env.XDG_CACHE_HOME || path.join(process.env.HOME || "", ".cache"), "recurla", "shots");
const CHROME = process.env.CHROME_PATH || path.join(process.env.HOME || "", ".cache/ms-playwright/chromium-1234/chrome-linux64/chrome");
fs.mkdirSync(SHOTS, { recursive: true });

/** Plain-string init script (esbuild helpers like __name are not available in the page). */
function mockWalletScript(address: string, secretKey: number[]): string {
  return `(() => {
  const address = ${JSON.stringify(address)};
  const secretKey = ${JSON.stringify(secretKey)};
  const b58chars = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  function b58encode(bytes) {
    let n = 0n;
    for (const b of bytes) n = (n << 8n) + BigInt(b);
    let out = "";
    while (n > 0n) { out = b58chars[Number(n % 58n)] + out; n /= 58n; }
    for (const b of bytes) { if (b === 0) out = "1" + out; else break; }
    return out;
  }
  const pubkey = new Uint8Array(32);
  pubkey.set(secretKey.slice(32, 64));
  const seed = secretKey.slice(0, 32);
  const pkcs8 = new Uint8Array([48, 46, 2, 1, 0, 48, 5, 6, 3, 43, 101, 112, 4, 34, 4, 32, ...seed]);
  let keyPromise = null;
  async function signBytes(msg) {
    if (!keyPromise) keyPromise = crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, false, ["sign"]);
    const key = await keyPromise;
    return new Uint8Array(await crypto.subtle.sign("Ed25519", key, msg));
  }
  const listeners = {};
  const publicKey = {
    toBase58: () => address,
    toString: () => address,
    toBytes: () => pubkey,
    toBuffer: () => pubkey,
    equals: (other) => (typeof other === "string" ? other === address : other && other.toBase58 && other.toBase58() === address),
  };
  const solana = {
    isPhantom: true,
    publicKey,
    isConnected: false,
    async connect() { solana.isConnected = true; return { publicKey }; },
    async disconnect() {},
    async signMessage(msg) { return { signature: await signBytes(msg), publicKey }; },
    async signTransaction(tx) {
      const msg = tx.serializeMessage();
      const sig = await signBytes(new Uint8Array(msg));
      tx.addSignature(tx.feePayer || publicKey, sig);
      return tx;
    },
    async signAllTransactions(txs) { return txs; },
    on(event, cb) { (listeners[event] = listeners[event] || []).push(cb); },
    off(event, cb) { listeners[event] = (listeners[event] || []).filter((x) => x !== cb); },
    removeListener(event, cb) { solana.off(event, cb); },
    emit(event, ...args) { (listeners[event] || []).forEach((cb) => cb(...args)); },
    async request() { return null; },
  };
  window.isPhantomInstalled = true;
  window.phantom = { solana };
  window.solana = solana;
})();`;
}

async function newPage(context: BrowserContext, name: string, label: string): Promise<Page> {
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  await page.addInitScript({ content: mockWalletScript(name, Array.from(bs58.decode(label))) });
  page.on("pageerror", (e) => console.log(`  [${name.slice(0, 4)} pageerror] ${e.message.slice(0, 200)}`));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(`  [${name.slice(0, 4)} console.error] ${m.text().slice(0, 220)}`);
  });
  return page;
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  console.log(`  📸 ${name}.png`);
}

async function connectPhantom(page: Page) {
  // Connected state: the connect button is replaced by an address pill (no "Connect wallet" button left).
  const connectBtn = page.getByRole("button", { name: /^connect wallet$/i }).first();
  if ((await page.getByRole("button", { name: /^connect wallet$/i }).count()) === 0) return;
  await connectBtn.click();
  const phantom = page.locator("button", { hasText: "Phantom" }).first();
  await phantom.waitFor({ state: "visible" });
  await phantom.click();
  // The modal closes and the pill replaces the button once connected.
  await page.waitForFunction(() => !Array.from(document.querySelectorAll("button")).some((b) => /^connect wallet$/i.test((b.textContent || "").trim())), null, { timeout: 20_000 });
  await page.waitForTimeout(400);
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
  const demoPlanId = keys.demoPlanId?.address;
  if (!demoPlanId) throw new Error("demoPlanId missing in .demo-keys.json — run scripts/seed.ts first");

  /* ---------------- 1. Landing ---------------- */
  console.log("1) Landing page");
  const merchantCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const m = await newPage(merchantCtx, keys.merchant.address, keys.merchant.secretKey);
  await m.goto(BASE, { waitUntil: "networkidle" });
  await m.locator("h1", { hasText: "Recurring payments on Solana, in one link." }).waitFor();
  const demoHref = await m.locator("a", { hasText: "View demo checkout" }).getAttribute("href");
  if (demoHref !== `/pay/${demoPlanId}`) throw new Error(`demo checkout link mismatch: ${demoHref}`);
  await shot(m, "01-landing");

  /* ---------------- 2. Wallet sign-up / login (SIWS) ---------------- */
  console.log("2) Wallet sign-up (SIWS)");
  await m.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
  await connectPhantom(m);
  await m.getByRole("button", { name: /sign up with solana/i }).click();
  await m.waitForURL("**/app", { timeout: 30_000 });
  await m.locator("h1", { hasText: "Welcome back, Acme" }).waitFor();
  await shot(m, "02-dashboard-empty");

  /* ---------------- 3. Plans: list + create on-chain ---------------- */
  console.log("3) Plans page + create plan (wallet-signed on-chain tx)");
  await m.getByRole("link", { name: "Plans" }).first().click();
  await m.waitForURL("**/app/plans");
  await m.locator("h3", { hasText: "Pro Membership" }).waitFor();
  await shot(m, "03-plans");
  await m.getByRole("button", { name: /new plan/i }).click();
  await m.locator("#plan-name").fill("Browser Test Plan");
  await m.locator("#plan-desc").fill("Created by the browser e2e run.");
  await m.locator("#plan-amount").fill("5");
  await m.locator("#plan-interval").selectOption("monthly");
  await m.getByRole("button", { name: /sign & publish plan/i }).click();
  await m.locator("text=Plan is live").first().waitFor({ timeout: 60_000 });
  await m.locator("h3", { hasText: "Browser Test Plan" }).first().waitFor();
  await shot(m, "04-plans-after-create");

  /* ---------------- 4. Integration: link + API key ---------------- */
  console.log("4) Integration page");
  await m.getByRole("link", { name: "Integration" }).first().click();
  await m.waitForURL("**/app/integration");
  await m.locator("h2", { hasText: "Checkout links & QR" }).waitFor();
  await m.locator("img[alt='Checkout QR code']").waitFor();
  await m.locator("input[placeholder^='Key name']").fill("Browser E2E key");
  await m.getByRole("button", { name: /create api key/i }).click();
  await m.locator("text=Copy your new API key now").waitFor();
  await shot(m, "05-integration");

  /* ---------------- 5. Subscriber checkout ---------------- */
  console.log("5) Subscriber checkout");
  const subCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const s = await newPage(subCtx, keys.subscriber.address, keys.subscriber.secretKey);
  await s.goto(`${BASE}/pay/${demoPlanId}`, { waitUntil: "networkidle" });
  await s.locator("text=Acme Game Studio").first().waitFor();
  await s.locator("h1", { hasText: "Pro Membership" }).waitFor();
  await shot(s, "06-checkout");
  await connectPhantom(s);
  await s.getByRole("button", { name: /subscribe with usdc/i }).click();
  await s.locator("text=Permission request").waitFor({ timeout: 15_000 });
  await shot(s, "07-checkout-consent");
  await s.getByRole("button", { name: /allow & subscribe/i }).click();
  await s.locator("h1", { hasText: "You're subscribed!" }).waitFor({ timeout: 90_000 });
  await s.locator("text=Paid").first().waitFor({ timeout: 30_000 });
  await shot(s, "08-checkout-success");

  /* ---------------- 6. Subscriber portal ---------------- */
  console.log("6) Subscriber portal: sign in, history, cancel on-chain");
  await s.goto(`${BASE}/portal`, { waitUntil: "networkidle" });
  await s.getByRole("button", { name: /sign in with solana/i }).click();
  await s.locator("h1", { hasText: "Your subscriptions" }).waitFor({ timeout: 30_000 });
  await s.locator("h2", { hasText: "Pro Membership" }).waitFor();
  await shot(s, "09-portal");
  await s.getByRole("button", { name: /payment history/i }).first().click();
  await s.locator("text=to merchant").first().waitFor();
  await s.getByRole("button", { name: /cancel subscription/i }).first().click();
  await s.getByRole("button", { name: /sign & cancel/i }).click();
  await s.locator("text=You will not be charged again").first().waitFor({ timeout: 30_000 });
  await s.locator("text=No further charges will be made").first().waitFor();
  await shot(s, "10-portal-canceled");

  /* ---------------- 7. Merchant sees it ---------------- */
  console.log("7) Merchant dashboard reflects the payment & cancellation");
  await m.getByRole("link", { name: "Subscribers" }).first().click();
  await m.waitForURL("**/app/subscribers");
  const subShort = `${keys.subscriber.address.slice(0, 4)}…${keys.subscriber.address.slice(-4)}`;
  await m.locator("td", { hasText: subShort }).first().waitFor();
  await shot(m, "11-subscribers");
  await m.locator("td", { hasText: "Pro Membership" }).first().click();
  await m.locator("h3", { hasText: "Payment history" }).waitFor();
  await m.locator("span.badge", { hasText: "Canceled" }).first().waitFor();
  await shot(m, "12-subscriber-drawer");
  await m.keyboard.press("Escape");
  await m.getByRole("link", { name: "Payments" }).first().click();
  await m.waitForURL("**/app/payments");
  await m.locator("td", { hasText: subShort }).first().waitFor();
  await m.locator("span.badge", { hasText: "Succeeded" }).first().waitFor();
  await shot(m, "13-payments");
  await m.getByRole("link", { name: "Overview" }).first().click();
  await m.waitForURL(/\/app$/);
  await m.locator("text=Recent payments").waitFor();
  await shot(m, "14-dashboard");
  await m.getByRole("link", { name: "Settings" }).first().click();
  await m.waitForURL("**/app/settings");
  await m.locator("h2", { hasText: "Business profile" }).waitFor();
  await shot(m, "15-settings");

  /* ---------------- 8. Mobile landing + docs ---------------- */
  console.log("8) Docs + mobile landing");
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const mob = await mobileCtx.newPage();
  await mob.goto(BASE, { waitUntil: "networkidle" });
  await shot(mob, "16-landing-mobile");
  await m.goto(`${BASE}/docs`, { waitUntil: "networkidle" });
  await m.locator("h1", { hasText: "Recurla in ten minutes" }).waitFor();
  await shot(m, "17-docs");

  await browser.close();
  console.log(`\n✅ Browser E2E passed. Screenshots: ${SHOTS}`);
}

main().catch((e) => {
  console.error("\n❌ Browser E2E failed:", e?.message ?? e);
  process.exit(1);
});
