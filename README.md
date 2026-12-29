# Recurla — Solana crypto subscription infrastructure

Non-custodial recurring payments in **USDC / USDT** on Solana, with a merchant dashboard, a hosted checkout, a subscriber portal, webhooks, an API and a TypeScript SDK. Built on Solana's **native Subscriptions Delegation Program** — no custom program is deployed.

 > **0.99% per successful charge.** No monthly fee, no setup fee. 99.01% of every charge goes straight from the subscriber's wallet to the merchant's wallet; 0.99% goes to the platform fee wallet. Recurla never holds funds.
>
> **Design:** Frutiger Aero — frosted glass panels, sky-and-meadow light, aqua gel buttons and glossy bubbles.

| | |
|---|---|
| Program (devnet + mainnet) | `De1egAFMkMWZSN5rYXRj9CAdheBamobVNubTsi9avR44` |
| Libraries | `@solana/subscriptions` 0.5.0, `@solana/kit` 7.1.1, `@solana-program/token` 0.15.0 |
| Stack | Next.js 16 (App Router) + Tailwind 4, Postgres (`pg` or embedded PGlite), TypeScript SDK |
| Wallets | Phantom, Solflare, Backpack, MetaMask (Solana) + any Wallet Standard wallet |
| Repo / releases | <https://github.com/xKa4n/recurla> · <https://github.com/xKa4n/recurla/releases> |

![Landing page](docs/screenshots/01-landing.png)

---

## What is in the box

| Area | Where |
|---|---|
| Landing, docs, terms, privacy | `/`, `/docs`, `/terms`, `/privacy` |
| Wallet sign-up / login (SIWS) + e-mail fallback | `/signup`, `/login` → `/api/auth/*` |
| Merchant dashboard: MRR, active subscribers, failed payments, today's collections, 30-day chart, recent payments | `/app` |
| Plans: create (wallet signs `create_plan` on-chain), edit display info, pause/resume, checkout link + QR | `/app/plans` |
| Subscribers: filters, search, detail drawer, payment history, retry charge, cancel | `/app/subscribers` |
| Payments: filters (status, plan, date), fee split, Solscan tx links, CSV export | `/app/payments` |
| Integration: checkout links + QR, SDK snippets, API keys, webhooks + HMAC secret + test button + delivery log | `/app/integration` |
| Settings: business profile, payout wallet, notification e-mail, wallet linking, account deletion | `/app/settings` |
| Public checkout: wallet connect → permission screen → one signature → first payment → success | `/pay/[planId]` |
| Subscriber portal: SIWS sign-in, subscriptions, payment history, cancel on-chain, revoke & reclaim rent | `/portal` |
| Billing engine: due charges, atomic 99.01/0.99 split, dunning (24h → 72h → past due), webhooks, e-mails | `apps/web/src/lib/charges.ts`, `apps/web/scripts/worker.ts` |
| Indexer: worker-side pending reconciliation (no Helius needed) + Helius webhook → event decoding → payment/state reconciliation | `apps/web/src/lib/indexer.ts`, `/api/webhooks/helius` |
| SDK: `@recurla/sdk` (`Recurla` client, `verifyWebhookSignature`) + `<RecurlaButton>` | `packages/sdk` |
| Shared logic: fee math, intervals, SIWS message, formatting | `packages/shared` |

### Screenshots

| Dashboard | Plans |
|---|---|
| ![Dashboard](docs/screenshots/14-dashboard.png) | ![Plans](docs/screenshots/04-plans-after-create.png) |
| **Checkout — permission screen** | **Checkout — success** |
| ![Consent](docs/screenshots/07-checkout-consent.png) | ![Success](docs/screenshots/08-checkout-success.png) |
| **Subscriber portal (after cancel)** | **Subscriber drawer** |
| ![Portal](docs/screenshots/10-portal-canceled.png) | ![Drawer](docs/screenshots/12-subscriber-drawer.png) |
| **Integration** | **Payments** |
| ![Integration](docs/screenshots/05-integration.png) | ![Payments](docs/screenshots/13-payments.png) |

---

## How the money moves (and why it is non-custodial)

```
merchant wallet ──signs──▶ create_plan
    destinations = [merchant payout wallet, Recurla fee wallet]   ← receiver allowlist (max 4)
    pullers      = [Recurla relayer]                              ← wallets allowed to pull
    amount       = max tokens per period,  period_hours ∈ {24,168,720,8760}
    owner        = merchant wallet (plan PDA = ["plan", owner, plan_id])

subscriber wallet ──signs ONE tx──▶ [create ATA] + [init_subscription_authority] + [subscribe]
    ⇒ SubscriptionDelegation PDA = ["subscription", planPda, subscriber]

each period, Recurla relayer ──signs ONE atomic tx──▶ transfer_subscription(merchant share → merchant ATA)
                                                       transfer_subscription(fee          → fee wallet ATA)
```

* **Fee split.** The native program does not split a single transfer; `destinations` is an allowlist and the per-period limit is `amount_pulled_in_period ≤ plan.amount`. So a charge is **two `transfer_subscription` instructions in one transaction**: `fee = floor(amount × 99 / 10_000)`, `merchant = amount − fee`. For 10 USDC: 0.099 USDC fee, 9.901 USDC merchant. Rounding always favours the merchant. If either leg fails, the whole transaction reverts and nothing moves.
* **Why the relayer cannot steal.** It is only a `puller` on the plan. The program only lets it credit owners listed in `destinations`, never more than the plan amount per period. The merchant owns the plan and can pull directly too.
* **Cancellation.** The subscriber signs `cancel_subscription`; the program sets `expires_at_ts` to the end of the paid period and rejects every later pull. After expiry the subscriber can revoke the PDA and reclaim rent (`/portal`).
* **Idempotency.** `lease_until` claims + `FOR UPDATE SKIP LOCKED` + a unique partial index on successful payments per (subscription, on-chain period) + the program's own per-period limit. A second charge in the same period is impossible.
* **Dunning.** Failure #1 → retry in 24h; #2 → retry in 72h; #3 → `past_due` (webhook + e-mail) and retries every 72h; a successful charge restores `active` and resets counters.
* **Trials** are off-chain (the first charge is delayed); the program only knows whole-hour periods, so monthly = 720h (30 days) and yearly = 8760h (365 days).

---

## Repository layout

```
recurla/
├─ apps/web/                  Next.js app (UI + API routes) + worker + scripts
│  ├─ migrations/001_init.sql Postgres schema (reference copy; inlined in src/lib/schema.ts)
│  ├─ scripts/                gen-keys, seed, worker, browser-e2e, local-validator.sh
│  ├─ src/app/                pages (landing, login, signup, app/*, pay/[planId], portal, docs) + api/*
│  ├─ src/components/         UI kit, charts, wallet button, checkout, app shell, providers
│  ├─ src/lib/                db, auth (SIWS/sessions/API keys), plans, subscriptions, charges, webhooks,
│  │                          indexer, emails, payments, solana/{core,relayer,charge,client-tx}
│  └─ tests/                  unit + integration (route handlers, dunning, real-program chain tests)
├─ packages/shared/           fee math, intervals, tokens, SIWS message, formatting
├─ packages/sdk/              @recurla/sdk (+ /react RecurlaButton), built with tsup
├─ docs/                      MAINNET_PLAN.md, ACCEPTANCE.md, screenshots/
├─ scripts/reset-demo.sh      wipe DB + reseed + restart dev server
└─ .env.example
```

---

## Quickstart — local demo (no devnet SOL needed)

The demo runs against a **local Solana validator with the real Subscriptions / SPL Token / ATA programs cloned from devnet**. You get free SOL from the local faucet and a self-contained test "USDC" mint you control.

Prerequisites: Node 20+ and `solana-test-validator`. No Solana CLI? Run `./scripts/install-solana-cli.sh` once (downloads the Agave binaries into `~/.cache/recurla/agave`, no root needed) — `npm run local-validator` picks it up automatically. The demo ledger lives in `~/.cache/recurla/ledger`.

```bash
# 1. dependencies
npm install

# 2. terminal A — validator with the real programs cloned from devnet
npm run local-validator            # or: SOLANA_BIN=/path/to/bin npm run local-validator

# 3. environment + demo wallets (relayer, fee wallet, merchant, subscriber, test mint)
cd apps/web && npx tsx scripts/gen-keys.ts && cd ../..
#    .env.local already points at http://127.0.0.1:8899 and the generated test mint.
#    If port 3000 is busy: set NEXT_PUBLIC_APP_URL=http://localhost:3005 in apps/web/.env.local and use PORT=3005

# 4. seed: airdrops local SOL, creates the test mint, publishes 2 demo plans on-chain
npm run seed

# 5. terminal B — web app (Next.js)
npm run dev                        # http://localhost:3000   (PORT=3005 npm run dev for another port)

# 6. terminal C — billing worker (charges due subscriptions every 30s)
npm run worker
```

Demo data: merchant **Acme Game Studio** with plans *Pro Membership* (10 USDC / month) and *Founders Circle* (100 USDC / year); the subscriber wallet holds 1000 test USDC. Wallet addresses and keys are in `apps/web/.demo-keys.json` (gitignored). Import the merchant or subscriber secret key into Phantom/Solflare (or use the browser E2E below) to click through the flow yourself.

### Automated browser E2E (real program, real UI)

```bash
# dev server running on :3005 (or set BASE_URL) and the validator + seed up to date
scripts/reset-demo.sh              # clean DB + seed + restart dev on :3005
npm run browser-e2e                # Playwright + WebCrypto "Phantom" mock wallet
```

It drives the full journey and saves screenshots to `~/.cache/recurla/shots`: wallet sign-up (SIWS) → dashboard → create a plan on-chain (wallet-signed) → integration page (QR, API key) → subscriber checkout (connect, consent, one signature, first payment) → portal (SIWS, payment history, cancel on-chain) → merchant dashboard/subscribers/payments/settings/docs/mobile.

---

## Running on real devnet

> **Status: verified on devnet.** The whole flow below was executed against `https://api.devnet.solana.com` with the native program: the UI E2E created a plan on devnet, a subscriber signed one transaction, the relayer pulled the first payment on devnet (on-chain balances: merchant `+9.901`, fee wallet `+0.099` test USDC, subscriber `−10`), and the subscriber canceled on-chain. `npm run test:chain` passed 12/12 against devnet.
>
> Note: the demo uses a **test USDC mint** whose mint authority is the relayer (so the subscriber can be funded), not Circle's devnet USDC. Everything else (program, fee split, cancellation) is identical. For production/mainnet set `NEXT_PUBLIC_USDC_MINT` to Circle's USDC.

The public devnet RPC faucet is closed; you get devnet SOL from the web faucet (<https://faucet.solana.com>, GitHub sign-in required, 5 SOL per request — **one address is enough**).

```bash
cd apps/web
npx tsx scripts/gen-keys.ts                 # demo wallets + test mint key + .env.local (local-validator defaults)

# point .env.local at devnet (the mint address is already in the file)
sed -i 's#http://127.0.0.1:8899#https://api.devnet.solana.com#g' .env.local

# 1) faucet: request 5 SOL for the relayer address printed by gen-keys.ts (api.devnet.solana.com)
# 2) spread a little SOL to the other demo wallets (merchant 0.5, subscriber 0.5, fee 0.05)
npx tsx scripts/fund.ts

# 3) create the test mint on devnet, mint 1000 test USDC to the subscriber, publish both plans on-chain
SEED_CREATE_MINT=1 npx tsx scripts/seed.ts

# 4) run the app (PORT=3005 if 3000 is busy — set NEXT_PUBLIC_APP_URL accordingly) and the worker
PORT=3005 npm run dev
npm run worker
```

The seed creates the mint `usdcMint.address` from `.demo-keys.json`, mints test tokens and publishes the plans **on devnet through the native program**. Put that mint address into `NEXT_PUBLIC_USDC_MINT` / `NEXT_PUBLIC_USDT_MINT` (already written by `gen-keys.ts`).

Prefer real Circle devnet USDC instead of a test mint? Leave `NEXT_PUBLIC_USDC_MINT` at the default (`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`), fund the subscriber wallet with devnet USDC from a faucet, and create plans in the dashboard (no `SEED_CREATE_MINT`).

Public devnet RPC throttles bursts (HTTP 429). The relayer (`lib/solana/retry.ts`), browser transactions (`lib/wallet-tx.ts`, HTTP polling) and the test helpers retry with backoff, so it works — but use a dedicated Helius/QuickNode devnet RPC for anything heavier.

### Real devnet test run

```bash
cd apps/web
# creates (once) e2eMerchant / e2eFee / e2eSubscriber / e2eSubscriber2 wallets, funds them from the relayer
# and prints the env vars for the devnet run (SOLANA_RPC_URL, E2E_*_SECRET, E2E_MINT)
npx tsx scripts/e2e-keys.ts > /tmp/recurla-devnet-env.sh
set -a && . /tmp/recurla-devnet-env.sh >/dev/null 2>&1; set +a
npx vitest run tests/chain tests/integration/checkout.test.ts --testTimeout=300000      # 12 tests on devnet
BASE_URL=http://localhost:3005 npx tsx scripts/browser-e2e.ts                          # UI flow on devnet
```

Without the `E2E_*` env vars the same tests generate fresh wallets, airdrop local SOL and run against the local validator instead. Local validator = the real program binaries cloned from devnet (`De1eg…avR44`, SPL Token, Token-2022, ATA); `scripts/local-validator.sh` handles it.

## Tests

```bash
npm run local-validator     # required for chain/integration tests (or set SOLANA_RPC_URL)
npm test                    # 53 tests: unit + real-program chain + dunning + API routes
npm run test:unit           # 13 pure unit tests (no validator / DB needed)
npm run test:chain          # real-program chain + checkout tests only
npm run test:sdk            # 7 SDK tests against the built package (packages/sdk/dist)
```

**All 53 tests also pass against real devnet** (`SOLANA_RPC_URL=https://api.devnet.solana.com` + the `E2E_*` env from `scripts/e2e-keys.ts`), and the browser E2E passes on devnet.

| File | What it proves |
|---|---|
| `tests/unit/core.test.ts` | fee split (10 USDC → 9.901 / 0.099, floor rounding, parts sum to gross), partial pulls, intervals, amount parsing/formatting, SIWS message, webhook HMAC (valid/tampered/stale), error classification, schema copy matches `.sql` |
| `tests/chain/program.test.ts` | real program: `create_plan` → `init_subscription_authority` + `subscribe` in one tx → Recurla split charge → on-chain balances exactly 9.901 / 0.099, second charge in the same period rejected by the program, insufficient balance fails cleanly with no funds moved, `cancel_subscription` sets expiry to period end |
| `tests/integration/checkout.test.ts` | backend libraries end-to-end on the real program (**local validator or devnet**) + embedded Postgres: merchant, plan prepare/confirm (terms verified on-chain), checkout confirm → first payment → DB + balances, idempotent confirm, insufficient balance → `payment.failed` + 24h retry, webhooks delivered to a real HTTP listener and signature verified, portal cancel on-chain + mirror, merchant cancel, dashboard numbers |
| `tests/integration/dunning.test.ts` | billing engine with time travel (chain boundary mocked): failure #1 → 24h, #2 → 72h, #3 → `past_due` (+ webhook + e-mail), further retries, success after past due → `active`, already-collected skip, partial pull split, leases against concurrent workers, paused plan, on-chain cancel mirror, confirmation timeout → pending + retry, pending-charge reconciliation (dropped tx → failed + retry queued), multiple due subscriptions |
| `tests/integration/api.test.ts` | every route handler via `NextRequest`: SIWS nonce/verify/replay/forgery, e-mail signup/login, wallet linking, me/onboarding, plan prepare/confirm/pause + validations, API keys hashed + `/api/v1`, checkout prepare/confirm/status, subscribers/payments/CSV, webhooks add/test/logs/toggle, worker-side and Helius reconciliation of a real tx's events (2 transfer events), cron auth, QR, portal session/list/cancel, account deletion |

`tests/helpers/chain.ts` builds the same transactions the browser builds (kit signers instead of a wallet) and is reused by the tests and the seed script.

---

## Environment variables

Copy `.env.example` to `apps/web/.env.local`.

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | yes | Public URL; used for checkout links, QR, SIWS `URI` |
| `NEXT_PUBLIC_SOLANA_CLUSTER` | yes | `devnet` (default) or `mainnet-beta` — controls explorer links and SIWS chain id |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | yes | Browser RPC (use a dedicated Helius/QuickNode endpoint in production) |
| `SOLANA_RPC_URL` | no | Server RPC override (worker, API, checkout confirm) |
| `NEXT_PUBLIC_USDC_MINT`, `NEXT_PUBLIC_USDT_MINT` | yes | Devnet defaults are Circle devnet USDC / devnet USDT; local demo uses the generated test mint |
| `NEXT_PUBLIC_FEE_WALLET` | yes | Platform fee wallet (public key). Receives 0.99%. Must differ from any merchant payout wallet |
| `RELAYER_SECRET_KEY` | yes | Relayer/puller secret (base58 or solana-keygen JSON array). Hot wallet that only pays fees; keep minimal SOL |
| `DATABASE_URL` | prod | Postgres connection string. If unset → embedded PGlite at `PGLITE_DIR` |
| `PGLITE_DIR` | no | Default `.pglite` (in `apps/web`) |
| `CRON_SECRET` | prod | Bearer secret for `POST /api/charges/run` |
| `HELIUS_WEBHOOK_SECRET` | prod | Bearer secret for `POST /api/webhooks/helius` |
| `RESEND_API_KEY`, `EMAIL_FROM` | no | Past-due e-mails; without a key they are logged to `email_logs` |
| `DUNNING_RETRY_1_SECS` / `_2_SECS` / `DUNNING_PAST_DUE_RETRY_SECS` | no | Defaults 86400 / 259200 / 259200 |
| `ALLOW_PRIVATE_WEBHOOKS` | dev | `1` allows localhost webhook URLs in production mode |
| `DEMO_PLAN_ID` / `NEXT_PUBLIC_DEMO_PLAN_ID` | no | Plan linked from "View demo checkout" on the landing page (read server-side at request time; written by the seed) |
| `NEXT_PUBLIC_GITHUB_URL` | no | GitHub link in the landing/docs (default `https://github.com/xKa4n/recurla`) |

---

## API overview

Dashboard endpoints accept the `recurla_session` cookie or `Authorization: Bearer rk_…`; `/api/v1/*` accepts API keys only (120 req/min per key). Full table with descriptions is on `/docs`.

```
POST /api/auth/nonce · /api/auth/verify · /api/auth/email/signup · /api/auth/email/login · /api/auth/logout
GET|PATCH|DELETE /api/me
POST /api/plans { intent: "prepare" | "confirm", ... }      GET /api/plans      GET|PATCH /api/plans/:id
GET /api/public/plans/:id
POST /api/checkout/:planId/prepare · /confirm              GET /api/checkout/:planId/status
GET /api/overview
GET /api/subscribers · GET /api/subscribers/:id · POST /api/subscribers/:id/charge · /cancel
GET /api/payments?status=&planId=&from=&to=&format=csv
GET|POST /api/webhooks · PATCH|DELETE /api/webhooks/:id · POST /api/webhooks/:id/test · GET /api/webhooks/logs
GET|POST /api/api-keys · DELETE /api/api-keys/:id
POST /api/charges/run                    (cron, CRON_SECRET)
POST /api/webhooks/helius                (indexer, HELIUS_WEBHOOK_SECRET)
POST /api/portal/session · GET /api/portal/subscriptions · POST /api/portal/cancel · POST /api/portal/logout
POST /api/v1/checkout/links · GET /api/v1/plans · /api/v1/subscriptions · /api/v1/payments   (API key)
```

### Webhooks

`X-Recurla-Signature: t=<unix>,v1=<hex hmac_sha256(secret, "<t>.<rawBody>")>`, events `subscription.created`, `payment.succeeded`, `payment.failed`, `subscription.past_due`, `subscription.canceled`, `webhook.test`. Verify with `verifyWebhookSignature` from `@recurla/sdk` (constant-time compare, 5-minute tolerance). Deliveries time out after 8 s and every attempt is logged.

### SDK

```ts
import { Recurla } from "@recurla/sdk";

const recurla = new Recurla({ apiKey: process.env.RECURLA_KEY!, baseUrl: "https://recurla.com" });
const link = await recurla.checkout.createLink({ planId: "pl_abc" });
// link.url → https://recurla.com/pay/pl_abc
```

```tsx
import { RecurlaButton } from "@recurla/sdk/react";

<RecurlaButton planId="pl_abc" baseUrl="https://recurla.com" />
```

---

## Production deployment (cheapest: one small VPS)

**~€4–5/month all-in**: one Ubuntu 24.04 VPS (Hetzner CX22 or similar) runs the Next.js app, the billing worker, PostgreSQL and Caddy (automatic HTTPS). Database, RPC/indexer and e-mail all start on free tiers.

```bash
git clone --depth 1 https://github.com/xKa4n/recurla.git /opt/recurla/app
cd /opt/recurla/app
cp deploy/env.production.example apps/web/.env.local     # fill fee wallet, relayer key, secrets
DOMAIN=recurla.com bash deploy/setup.sh                  # installs Node/Postgres/Caddy + systemd services + builds
```

Step-by-step (in Turkish, written for a first deployment): **[docs/DEPLOY_VPS.md](docs/DEPLOY_VPS.md)**. Mainnet checklist, security and monitoring: **[docs/MAINNET_PLAN.md](docs/MAINNET_PLAN.md)**.

* **Worker:** `recurla-worker.service` runs `scripts/worker.ts` (30 s loop: resolves pending charges from the chain, charges due subscriptions, dunning). No separate cron or indexer is required; Vercel Cron → `POST /api/charges/run` with `CRON_SECRET` is an alternative.
* **Helius webhook (optional):** `/api/webhooks/helius?secret=…` adds real-time reconciliation.
* **Secrets:** `RELAYER_SECRET_KEY` only on the server; give the relayer ~0.3 SOL; the fee wallet is a separate cold wallet.

## Known limitations / decisions (MVP)

* Amount, interval, token and destination wallets are immutable on-chain. "Edit" only changes the display name/description; "Pause" stops new checkouts and automated charges (the on-chain plan is not sunset — the merchant can still pull directly). To change the price, create a new plan.
* Changing the payout wallet in Settings affects **new plans only** (existing plans keep their on-chain `destinations`).
* Trials are tracked off-chain (the first charge is delayed by the trial length; the on-chain billing period still starts at subscribe time, so the first paid period ends `trial` earlier than a full period after the trial).
* A canceled subscription keeps its on-chain account until the paid period ends. Until it is closed in the portal ("Close & reclaim rent"), the program rejects a new subscription to the same plan for that wallet — the checkout explains this.
* Terms of Service and Privacy Policy are complete templates written for this product, not legal advice; have counsel review them before a commercial launch.
* "Remind / retry" in the subscriber drawer immediately retries the due charge (Recurla does not store subscriber e-mails, so reminders to subscribers are delivered through the merchant's own channels via `payment.failed` / `subscription.past_due` webhooks). Merchant past-due e-mails are supported via Resend.
* Pausing/canceling from the merchant dashboard updates Recurla's database; it does not send an on-chain transaction (only the subscriber's wallet can cancel/revoke their delegation, which is exactly what `/portal` does).
* Webhooks are delivered synchronously (one attempt, 8 s timeout) with full logging — no automatic re-delivery queue yet.
* The SDK is not on npm yet (needs the owner's `npm login`); install it from the [v0.1.0 release tarball](https://github.com/xKa4n/recurla/releases/download/v0.1.0/recurla-sdk-0.1.0.tgz) instead. The X link (`x.com/recurla`) is a placeholder.
* CI workflow is provided as `docs/ci-workflow.yml` (copy it to `.github/workflows/ci.yml` via the GitHub UI; the CLI token used to create the repo lacked the `workflow` scope).
* Monthly = 30 days and yearly = 365 days because the program counts periods in whole hours, max 365 days.

## Definition of Done

See [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md) for the item-by-item checklist with evidence. Mainnet plan: [docs/MAINNET_PLAN.md](docs/MAINNET_PLAN.md).
