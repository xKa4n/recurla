import Link from "next/link";
import { Logo } from "@/components/ui";

export const metadata = { title: "Docs" };

function Code({ children }: { children: string }) {
  return <pre className="mono scrollbar-thin overflow-x-auto rounded-[12px] border border-subtle bg-[#0e1117] p-4 text-[12.5px] leading-relaxed text-ink">{children}</pre>;
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-[22px] font-semibold tracking-[-0.3px] text-ink">{title}</h2>
      <div className="mt-3 space-y-3 text-[14.5px] leading-relaxed text-muted">{children}</div>
    </section>
  );
}

const TOC = [
  ["quickstart", "Quickstart"],
  ["how-it-works", "How it works"],
  ["checkout", "Checkout links"],
  ["sdk", "SDK & React"],
  ["api", "REST API"],
  ["webhooks", "Webhooks"],
  ["plans", "Plans & the on-chain program"],
  ["self-host", "Self-hosting"],
  ["faq", "FAQ"],
];

export default function DocsPage() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-subtle/70 bg-canvas/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Logo />
          <div className="flex items-center gap-2">
            <Link href="/login" className="btn-ghost btn-sm">Sign in</Link>
            <Link href="/signup" className="btn-primary btn-sm">Get started</Link>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-12 lg:grid-cols-[200px_1fr]">
        <aside className="hidden lg:block">
          <div className="sticky top-24">
            <div className="mb-3 text-[11.5px] font-semibold tracking-wide text-faint uppercase">Documentation</div>
            <nav className="flex flex-col gap-1.5 text-[13.5px]">
              {TOC.map(([id, label]) => (
                <a key={id} href={`#${id}`} className="text-muted transition-colors hover:text-ink">{label}</a>
              ))}
            </nav>
          </div>
        </aside>

        <main className="min-w-0 max-w-3xl space-y-12">
          <div>
            <div className="text-[12.5px] font-semibold tracking-[0.2px] text-accent2 uppercase">Documentation</div>
            <h1 className="mt-2 text-[34px] leading-tight font-bold tracking-[-0.7px] text-ink">Recurla in ten minutes</h1>
            <p className="mt-3 text-[15.5px] leading-relaxed text-muted">
              Recurla is a non-custodial subscription layer on Solana. You publish a plan, share a checkout link, and a subscriber signs once. Every billing period Recurla pulls the payment straight from the subscriber&apos;s wallet: 99.01% to you, 0.99% platform fee. Funds never touch Recurla.
            </p>
          </div>

          <Section id="quickstart" title="Quickstart">
            <ol className="list-decimal space-y-2 pl-5">
              <li><strong className="text-ink">Sign up with a wallet</strong> (SIWS) at <Link className="underline" href="/signup">/signup</Link> — or with e-mail and link a wallet later in Settings.</li>
              <li>Complete onboarding: business name and <strong className="text-ink">payout wallet</strong> (where your 99.01% is sent).</li>
              <li>Open <strong className="text-ink">Plans → New plan</strong>. Choose price, token (USDC/USDT), billing period and optional trial. Your wallet signs one <code className="mono text-[12.5px]">create_plan</code> transaction.</li>
              <li>Copy the checkout link <code className="mono text-[12.5px]">/pay/pl_…</code> and share it. A QR code is available too.</li>
              <li>The subscriber connects a wallet, signs the approval + subscribe transaction in one go, and the first payment is pulled immediately (or after the trial).</li>
            </ol>
            <p>Every charge attempt shows up under <strong className="text-ink">Payments</strong> with its transaction on Solscan. Configure webhooks under <strong className="text-ink">Integration</strong> to react in your own app.</p>
          </Section>

          <Section id="how-it-works" title="How it works (non-custodial, on-chain)">
            <p>Recurla uses Solana&apos;s native <strong className="text-ink">Subscriptions Delegation Program</strong> — no custom program is deployed:</p>
            <Code>{`Program ID: De1egAFMkMWZSN5rYXRj9CAdheBamobVNubTsi9avR44

merchant wallet ──signs──▶ create_plan
   destinations = [merchant payout wallet, Recurla fee wallet]   (receiver allowlist)
   pullers      = [Recurla relayer]                              (who may pull)
   amount       = max tokens per period      period_hours = 24 | 168 | 720 | 8760

subscriber wallet ──signs──▶ init_subscription_authority (once per token) + subscribe
   ⇒ SubscriptionDelegation PDA = ["subscription", planPda, subscriber]

every period, Recurla relayer ──signs──▶ transfer_subscription (merchant share → merchant ATA)
                                         transfer_subscription (fee → platform fee ATA)
   both instructions are in ONE atomic transaction`}</Code>
            <ul className="list-disc space-y-2 pl-5">
              <li><strong className="text-ink">Fee split:</strong> the program allows multiple pulls per period up to the plan amount, so each charge is two <code className="mono text-[12.5px]">transfer_subscription</code> calls: merchant share = <code className="mono text-[12.5px]">amount − fee</code>, fee = <code className="mono text-[12.5px]">floor(amount × 99 / 10000)</code>. Rounding always favors the merchant. If one leg fails, the whole transaction reverts.</li>
              <li><strong className="text-ink">Why it is safe:</strong> the relayer can only credit wallets in the plan&apos;s on-chain <code className="mono text-[12.5px]">destinations</code>, and never more than the plan amount per period. The program enforces this — Recurla&apos;s backend cannot redirect or overcharge.</li>
              <li><strong className="text-ink">Cancelling:</strong> the subscriber signs <code className="mono text-[12.5px]">cancel_subscription</code>; the program sets <code className="mono text-[12.5px]">expires_at_ts</code> to the end of the current paid period and rejects every later pull. After expiry the subscriber can revoke the PDA and reclaim rent.</li>
              <li><strong className="text-ink">Trials</strong> are off-chain: the backend simply delays the first charge. On-chain billing periods are whole hours, so &quot;monthly&quot; = 30 days (720h) and &quot;yearly&quot; = 365 days (8760h).</li>
            </ul>
          </Section>

          <Section id="checkout" title="Checkout links">
            <p>Every plan has a public page at <code className="mono text-[12.5px]">/pay/[planId]</code>. No code is required: share the URL or the QR code.</p>
            <p>If you want to build your own UI, use the same three backend calls the hosted checkout uses:</p>
            <Code>{`POST /api/checkout/:planId/prepare  { wallet }   → plan terms + authority state
   (client signs: [create ATA] + [init SubscriptionAuthority] + subscribe)
POST /api/checkout/:planId/confirm  { wallet }   → verifies the PDA on-chain,
                                                   registers the subscriber, charges now
GET  /api/checkout/:planId/status?wallet=…       → poll subscription + latest payment`}</Code>
          </Section>

          <Section id="sdk" title="SDK & React button">
            <Code>{`npm i @recurla/sdk`}</Code>
            <Code>{`import { Recurla } from "@recurla/sdk";

const recurla = new Recurla({ apiKey: process.env.RECURLA_KEY! });
const link = await recurla.checkout.createLink({ planId: "pl_abc" });
console.log(link.url); // https://recurla.com/pay/pl_abc

const plans = await recurla.plans.list();
const subs = await recurla.subscriptions.list({ status: "active" });
const payments = await recurla.payments.list({ status: "success" });`}</Code>
            <Code>{`import { RecurlaButton } from "@recurla/sdk/react";

<RecurlaButton planId="pl_abc" baseUrl="https://recurla.com" />`}</Code>
            <p>Create API keys under <strong className="text-ink">Integration → API keys</strong>. Keys start with <code className="mono text-[12.5px]">rk_test_</code> on devnet and <code className="mono text-[12.5px]">rk_live_</code> on mainnet, are stored only as SHA-256 hashes and can be revoked at any time.</p>
          </Section>

          <Section id="api" title="REST API">
            <p><strong className="text-ink">Dashboard session</strong> (cookie) or <strong className="text-ink">API key</strong> (<code className="mono text-[12.5px]">Authorization: Bearer rk_…</code>) for merchant endpoints. <code className="mono text-[12.5px]">/api/v1/*</code> accepts API keys only.</p>
            <div className="overflow-x-auto rounded-[12px] border border-subtle">
              <table className="table-base min-w-[640px]">
                <thead><tr><th>Method</th><th>Path</th><th>Description</th></tr></thead>
                <tbody className="text-[13px]">
                  {[
                    ["POST", "/api/auth/nonce", "Create a one-time SIWS message (purpose: login | link | portal)"],
                    ["POST", "/api/auth/verify", "Verify the signature, open a session"],
                    ["POST", "/api/auth/email/signup", "E-mail + password sign-up"],
                    ["POST", "/api/auth/email/login", "E-mail + password login"],
                    ["POST", "/api/auth/logout", "End the dashboard session"],
                    ["GET/PATCH/DELETE", "/api/me", "Merchant profile / payout wallet / delete account"],
                    ["POST", "/api/plans", 'intent:"prepare" → tx data; intent:"confirm" → verify & save'],
                    ["GET", "/api/plans", "List plans with active subscribers, MRR, collected"],
                    ["GET/PATCH", "/api/plans/:id", "Plan detail / edit name, description, pause-resume"],
                    ["GET", "/api/overview", "Dashboard stats + 30-day series + recent payments"],
                    ["GET", "/api/subscribers", "List subscribers (status, planId, search)"],
                    ["GET", "/api/subscribers/:id", "Subscription detail + payment history"],
                    ["POST", "/api/subscribers/:id/charge", "Retry the due charge now"],
                    ["POST", "/api/subscribers/:id/cancel", "Stop future charges (merchant side)"],
                    ["GET", "/api/payments", "List payments (status, planId, from, to, format=csv)"],
                    ["GET/POST", "/api/webhooks", "List / add webhook endpoints"],
                    ["PATCH/DELETE", "/api/webhooks/:id", "Edit URL, toggle, rotate secret / delete"],
                    ["POST", "/api/webhooks/:id/test", "Send a signed webhook.test event"],
                    ["GET", "/api/webhooks/logs", "Recent delivery attempts"],
                    ["GET/POST", "/api/api-keys", "List / create API keys"],
                    ["DELETE", "/api/api-keys/:id", "Revoke an API key"],
                    ["POST", "/api/charges/run", "Cron: charge every due subscription (CRON_SECRET)"],
                    ["POST", "/api/webhooks/helius", "Indexer webhook: reconcile transactions"],
                    ["POST", "/api/checkout/:planId/prepare|confirm", "Hosted checkout helpers"],
                    ["GET", "/api/checkout/:planId/status", "Poll subscription + latest payment"],
                    ["POST", "/api/portal/session", "Portal: open a subscriber session from a portal nonce + signature"],
                    ["GET", "/api/portal/subscriptions", "Portal: the signed-in wallet's subscriptions"],
                    ["POST", "/api/portal/cancel", "Portal: confirm the on-chain cancellation"],
                    ["POST", "/api/v1/checkout/links", "SDK: create a checkout link for a plan"],
                    ["GET", "/api/v1/plans · subscriptions · payments", "SDK: read resources (API key)"],
                  ].map(([m, p, d]) => (
                    <tr key={p + m}>
                      <td className="mono text-[12px] whitespace-nowrap text-accent2">{m}</td>
                      <td className="mono text-[12px] text-ink">{p}</td>
                      <td className="text-muted">{d}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>Errors always have the shape <code className="mono text-[12.5px]">{`{ "error": { "code": "…", "message": "…" } }`}</code> with an appropriate HTTP status. API keys are rate limited (120 requests/minute per key).</p>
          </Section>

          <Section id="webhooks" title="Webhooks">
            <p>Recurla POSTs a JSON envelope to every active endpoint you register:</p>
            <Code>{`POST https://your-app.com/webhooks/recurla
X-Recurla-Signature: t=1766940000,v1=<hex hmac_sha256(secret, t + "." + rawBody)>
X-Recurla-Event: payment.succeeded
X-Recurla-Delivery: evt_…

{ "id": "evt_…", "event": "payment.succeeded", "createdAt": 1766940000,
  "data": { "subscription": {…}, "plan": {…}, "merchant": {…}, "payment": {…} } }`}</Code>
            <ul className="list-disc space-y-1.5 pl-5">
              <li><code className="mono text-[12.5px]">subscription.created</code> — a subscriber registered (checkout or on-chain).</li>
              <li><code className="mono text-[12.5px]">payment.succeeded</code> — charge confirmed; includes tx signature and the exact fee split.</li>
              <li><code className="mono text-[12.5px]">payment.failed</code> — charge attempt failed (e.g. insufficient balance); no funds moved.</li>
              <li><code className="mono text-[12.5px]">subscription.past_due</code> — 3 consecutive failures; retries continue every 72 hours.</li>
              <li><code className="mono text-[12.5px]">subscription.canceled</code> — canceled by the subscriber or the merchant.</li>
              <li><code className="mono text-[12.5px]">webhook.test</code> — sent by the Test button in Integration.</li>
            </ul>
            <Code>{`import { verifyWebhookSignature } from "@recurla/sdk";

const ok = verifyWebhookSignature(secret, rawBody, req.header("X-Recurla-Signature")!);
// HMAC-SHA256 over "<t>.<rawBody>", constant-time compare, 5 minute tolerance`}</Code>
            <p>Deliveries time out after 8 seconds; every attempt (status code or error) is visible in <strong className="text-ink">Integration → Recent deliveries</strong>.</p>
          </Section>

          <Section id="plans" title="Plans & the on-chain program">
            <p>Plan creation is two steps so that only the merchant&apos;s wallet can authorise a plan:</p>
            <Code>{`1) POST /api/plans { intent: "prepare", name, amount, interval, token, trialDays }
   → { onchainPlanId, planPda, mint, periodHours, destinations, pullers, metadataUri }

2) wallet signs create_plan({ owner: merchant, planId, mint, amount, periodHours,
                              endTs: 0, destinations, pullers, metadataUri })

3) POST /api/plans { intent: "confirm", …same fields, onchainPlanId, txSig }
   → backend re-reads the plan PDA, checks owner/mint/amount/period/destinations/pullers, saves it`}</Code>
            <ul className="list-disc space-y-2 pl-5">
              <li><strong className="text-ink">Immutable on-chain:</strong> amount, token, period, destinations and pullers. Recurla lets you edit the display name/description and pause/resume (which stops new checkouts and automated charges).</li>
              <li><strong className="text-ink">Periods:</strong> daily = 24h, weekly = 168h, monthly = 720h (30 days), yearly = 8760h (365 days). The program accepts whole hours only, max 365 days.</li>
              <li><strong className="text-ink">Minimum amount:</strong> 0.001 token (1000 base units). USDC/USDT use 6 decimals.</li>
              <li><strong className="text-ink">Devnet testing mints:</strong> configure <code className="mono text-[12.5px]">NEXT_PUBLIC_USDC_MINT</code> / <code className="mono text-[12.5px]">NEXT_PUBLIC_USDT_MINT</code>. Defaults are the well-known devnet test mints; the seed script mints demo USDC to test wallets.</li>
            </ul>
          </Section>

          <Section id="self-host" title="Self-hosting">
            <p>The repository is an npm workspace: <code className="mono text-[12.5px]">apps/web</code> (Next.js app + API + worker), <code className="mono text-[12.5px]">packages/sdk</code> and <code className="mono text-[12.5px]">packages/shared</code>.</p>
            <Code>{`npm install
cp .env.example apps/web/.env.local     # fill in values
npm run dev                              # http://localhost:3000

npm run worker                           # cron loop: charges due subscriptions every 30s
curl -X POST localhost:3000/api/charges/run -H "Authorization: Bearer $CRON_SECRET"

npm run test:unit                        # fee math, SIWS, webhooks, DB flows
npm run test:chain                       # real-program end-to-end (local validator or SOLANA_RPC_URL)`}</Code>
            <p>Database: set <code className="mono text-[12.5px]">DATABASE_URL</code> for any Postgres (Supabase, Neon, RDS, local). Without it the app runs on an embedded Postgres (PGlite) stored in <code className="mono text-[12.5px]">apps/web/.pglite</code> — zero setup for local development.</p>
            <p>Required environment variables:</p>
            <Code>{`NEXT_PUBLIC_APP_URL            https://recurla.com
NEXT_PUBLIC_SOLANA_CLUSTER     devnet | mainnet-beta
NEXT_PUBLIC_SOLANA_RPC_URL     browser RPC (Helius/QuickNode recommended)
SOLANA_RPC_URL                 server RPC (optional, falls back to the above)
NEXT_PUBLIC_USDC_MINT / NEXT_PUBLIC_USDT_MINT
NEXT_PUBLIC_FEE_WALLET         platform fee wallet (cold wallet on mainnet)
RELAYER_SECRET_KEY             base58 or JSON 64-byte secret of the puller wallet
DATABASE_URL                   postgres://…   (or PGLITE_DIR for embedded)
CRON_SECRET                    protects /api/charges/run
HELIUS_WEBHOOK_SECRET          protects /api/webhooks/helius
RESEND_API_KEY                 optional, for past-due e-mails (logged otherwise)`}</Code>
            <p><strong className="text-ink">Indexer (optional):</strong> the worker and <code className="mono text-[12.5px]">/api/charges/run</code> already reconcile pending charges straight from the chain on every tick, so a separate indexer is not required. For real-time reconciliation add a Helius webhook for program <code className="mono text-[12.5px]">De1eg…avR44</code> pointing to <code className="mono text-[12.5px]">/api/webhooks/helius</code> with <code className="mono text-[12.5px]">Authorization: Bearer &lt;HELIUS_WEBHOOK_SECRET&gt;</code>: each transaction is decoded (SubscriptionCreated / Cancelled / Transfer events), stored in <code className="mono text-[12.5px]">chain_events</code> and reconciled with pending payments.</p>
          </Section>

          <Section id="faq" title="FAQ">
            <p><strong className="text-ink">What happens if a subscriber has no balance?</strong> The atomic charge transaction fails, nothing moves, a <code className="mono text-[12.5px]">payment.failed</code> event is sent. Dunning retries after 24h, then 72h; after the third failure the subscription becomes <code className="mono text-[12.5px]">past_due</code> (event + optional e-mail) and keeps retrying every 72h. A later successful charge restores <code className="mono text-[12.5px]">active</code>.</p>
            <p><strong className="text-ink">Can a charge happen twice for the same period?</strong> No. The database claims each subscription with a lease and has a unique index on successful payments per (subscription, period); the on-chain program independently rejects pulls beyond the plan amount per period.</p>
            <p><strong className="text-ink">Do you hold funds?</strong> Never. The merchant share goes from the subscriber&apos;s token account to the merchant&apos;s token account in the same transaction. The relayer only pays transaction fees and tiny rent for missing destination token accounts.</p>
            <p><strong className="text-ink">Do you issue a token?</strong> No. Recurla only moves existing SPL stablecoins (USDC/USDT).</p>
            <p><strong className="text-ink">Devnet SOL?</strong> The public RPC faucet is closed. Use a web faucet for devnet SOL, or run a local validator with the program cloned (<code className="mono text-[12.5px]">solana-test-validator --clone De1eg… --clone … --url https://api.devnet.solana.com</code>) for development.</p>
          </Section>

          <div className="border-t border-subtle pt-6 text-[13px] text-faint">
            Need help? <a className="underline hover:text-muted" href="https://github.com/xKa4n/recurla" target="_blank" rel="noreferrer">Open an issue on GitHub</a>.
          </div>
        </main>
      </div>
    </div>
  );
}
