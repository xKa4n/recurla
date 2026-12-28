/**
 * Canonical database schema, inlined as a string so the bundle never touches
 * the filesystem at runtime. `migrations/001_init.sql` is a byte-identical copy
 * for DBAs / Supabase SQL editor (enforced by a unit test).
 */
export const SCHEMA_SQL = String.raw`-- Recurla initial schema (Postgres). All timestamps are unix seconds (bigint).
-- Amounts are token base units (6 decimals for USDC/USDT) stored as numeric(20,0).

CREATE TABLE IF NOT EXISTS merchants (
  id              text PRIMARY KEY,
  name            text NOT NULL DEFAULT '',
  email           text UNIQUE,
  password_hash   text,
  wallet          text UNIQUE,              -- auth wallet (SIWS / linked wallet)
  payout_wallet   text,                     -- where subscriptions are collected (defaults to wallet)
  fee_bps         integer NOT NULL DEFAULT 99,
  notify_email    boolean NOT NULL DEFAULT true,
  created_at      bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id          text PRIMARY KEY,             -- sha256(token)
  merchant_id text NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  expires_at  bigint NOT NULL,
  created_at  bigint NOT NULL
);

-- One-time nonces + exact SIWS messages (merchant login, wallet linking, subscriber portal).
CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce      text PRIMARY KEY,
  purpose    text NOT NULL,                 -- login | link | portal
  wallet     text NOT NULL,
  merchant_id text,
  message    text NOT NULL,
  domain     text NOT NULL,
  expires_at bigint NOT NULL,
  used_at    bigint,
  created_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS portal_sessions (
  id         text PRIMARY KEY,              -- sha256(token)
  wallet     text NOT NULL,
  expires_at bigint NOT NULL,
  created_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  id              text PRIMARY KEY,         -- public checkout id (e.g. pl_xxx)
  merchant_id     text NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  name            text NOT NULL,
  description     text NOT NULL DEFAULT '',
  mint            text NOT NULL,
  amount          numeric(20,0) NOT NULL CHECK (amount > 0),
  interval_secs   integer NOT NULL,
  period_hours    integer NOT NULL,         -- on-chain period (hours)
  trial_secs      integer NOT NULL DEFAULT 0,
  active          boolean NOT NULL DEFAULT true,
  onchain_plan_id bigint NOT NULL,
  onchain_pubkey  text NOT NULL UNIQUE,     -- plan PDA
  onchain_created_at bigint NOT NULL DEFAULT 0, -- plan.terms.created_at (binds subscriptions to terms)
  owner_wallet    text NOT NULL,            -- merchant wallet that owns the plan PDA
  payout_wallet   text NOT NULL,            -- destinations[0] on-chain
  fee_wallet      text NOT NULL,            -- destinations[1] on-chain
  metadata_uri    text NOT NULL DEFAULT '',
  created_at      bigint NOT NULL,
  updated_at      bigint NOT NULL,
  UNIQUE (merchant_id, onchain_plan_id)
);
CREATE INDEX IF NOT EXISTS plans_merchant_idx ON plans (merchant_id);

CREATE TABLE IF NOT EXISTS subscriptions (
  id                text PRIMARY KEY,
  plan_id           text NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  merchant_id       text NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  subscriber_wallet text NOT NULL,
  onchain_pubkey    text NOT NULL UNIQUE,   -- subscription delegation PDA
  status            text NOT NULL CHECK (status IN ('active','trialing','past_due','canceled')),
  next_charge_ts    bigint NOT NULL,
  total_paid        numeric(20,0) NOT NULL DEFAULT 0,
  dunning_attempts  integer NOT NULL DEFAULT 0,
  lease_until       bigint,                 -- worker claim / idempotency lease
  created_at        bigint NOT NULL,
  updated_at        bigint NOT NULL,
  activated_at      bigint,                 -- first successful payment
  canceled_at       bigint,
  past_due_at       bigint,
  UNIQUE (plan_id, subscriber_wallet)
);
CREATE INDEX IF NOT EXISTS subscriptions_due_idx ON subscriptions (next_charge_ts) WHERE status IN ('active','trialing','past_due');
CREATE INDEX IF NOT EXISTS subscriptions_wallet_idx ON subscriptions (subscriber_wallet);
CREATE INDEX IF NOT EXISTS subscriptions_merchant_idx ON subscriptions (merchant_id);

CREATE TABLE IF NOT EXISTS payments (
  id              text PRIMARY KEY,
  subscription_id text NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  merchant_id     text NOT NULL,
  plan_id         text NOT NULL,
  amount          numeric(20,0) NOT NULL,
  fee             numeric(20,0) NOT NULL,
  merchant_amount numeric(20,0) NOT NULL,
  status          text NOT NULL CHECK (status IN ('pending','success','failed')),
  tx_sig          text,
  failure_reason  text,
  source          text NOT NULL DEFAULT 'recurring',  -- initial | recurring | dunning
  attempt         integer NOT NULL DEFAULT 1,
  period_start    bigint,
  period_end      bigint,
  created_at      bigint NOT NULL,
  updated_at      bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_merchant_idx ON payments (merchant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_subscription_idx ON payments (subscription_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_tx_idx ON payments (tx_sig);
-- Hard idempotency: at most one successful charge per (subscription, on-chain period).
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_success_per_period
  ON payments (subscription_id, period_start) WHERE status = 'success' AND period_start IS NOT NULL;

CREATE TABLE IF NOT EXISTS webhooks (
  id          text PRIMARY KEY,
  merchant_id text NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  url         text NOT NULL,
  secret      text NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  bigint NOT NULL,
  updated_at  bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS webhooks_merchant_idx ON webhooks (merchant_id);

CREATE TABLE IF NOT EXISTS webhook_logs (
  id            text PRIMARY KEY,
  merchant_id   text NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  webhook_id    text,
  event         text NOT NULL,
  payload       jsonb NOT NULL,
  response_code integer,
  ok            boolean NOT NULL DEFAULT false,
  error         text,
  created_at    bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS webhook_logs_merchant_idx ON webhook_logs (merchant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS api_keys (
  id           text PRIMARY KEY,
  merchant_id  text NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  name         text NOT NULL DEFAULT '',
  key_hash     text NOT NULL UNIQUE,        -- sha256(key)
  prefix       text NOT NULL,               -- first chars for display
  last_used_at bigint,
  revoked_at   bigint,
  created_at   bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS email_logs (
  id          text PRIMARY KEY,
  merchant_id text,
  to_email    text NOT NULL,
  subject     text NOT NULL,
  body        text NOT NULL,
  provider    text NOT NULL DEFAULT 'log',
  status      text NOT NULL,
  created_at  bigint NOT NULL
);

-- On-chain events observed through the Helius webhook (audit / reconciliation trail).
CREATE TABLE IF NOT EXISTS chain_events (
  id              text PRIMARY KEY,
  dedupe_key      text NOT NULL UNIQUE,
  event           text NOT NULL,
  tx_sig          text NOT NULL,
  subscription_pda text,
  plan_pda        text,
  delegator       text,
  receiver        text,
  amount          numeric(20,0),
  payload         jsonb NOT NULL,
  created_at      bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS chain_events_sig_idx ON chain_events (tx_sig);
`;
