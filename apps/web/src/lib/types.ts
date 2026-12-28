
export interface MerchantRow {
  id: string;
  name: string;
  email: string | null;
  password_hash?: string | null;
  wallet: string | null;
  payout_wallet: string | null;
  fee_bps: number;
  notify_email: boolean;
  created_at: unknown;
  [k: string]: unknown;
}

export interface PlanRow {
  id: string;
  merchant_id: string;
  name: string;
  description: string;
  mint: string;
  amount: string;
  interval_secs: number;
  period_hours: number;
  trial_secs: number;
  active: boolean;
  onchain_plan_id: string;
  onchain_pubkey: string;
  onchain_created_at: string;
  owner_wallet: string;
  payout_wallet: string;
  fee_wallet: string;
  metadata_uri: string;
  created_at: string;
  updated_at: string;
  [k: string]: unknown;
}

export interface SubscriptionRow {
  id: string;
  plan_id: string;
  merchant_id: string;
  subscriber_wallet: string;
  onchain_pubkey: string;
  status: "active" | "trialing" | "past_due" | "canceled";
  next_charge_ts: string;
  total_paid: string;
  dunning_attempts: number;
  lease_until: string | null;
  created_at: string;
  updated_at: string;
  activated_at: string | null;
  canceled_at: string | null;
  past_due_at: string | null;
  [k: string]: unknown;
}

export interface PaymentRow {
  id: string;
  subscription_id: string;
  merchant_id: string;
  plan_id: string;
  amount: string;
  fee: string;
  merchant_amount: string;
  status: "pending" | "success" | "failed";
  tx_sig: string | null;
  failure_reason: string | null;
  source: string;
  attempt: number;
  period_start: string | null;
  period_end: string | null;
  created_at: string;
  updated_at: string;
  [k: string]: unknown;
}

export interface WebhookRow {
  id: string;
  merchant_id: string;
  url: string;
  secret: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ApiKeyRow {
  id: string;
  merchant_id: string;
  name: string;
  key_hash: string;
  prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}
