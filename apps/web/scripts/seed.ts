/**
 * Seeds the local (or devnet) demo:
 *   - funds the relayer / merchant / subscriber wallets (local validator only)
 *   - creates the demo USDC test mint (authority = relayer) and mints tokens to the subscriber
 *   - creates the "Acme Game Studio" demo merchant
 *   - publishes two demo plans on-chain through the real program and saves them in the DB
 *   - writes NEXT_PUBLIC_DEMO_PLAN_ID into .env.local
 *
 * Run after the validator is up:  npx tsx scripts/seed.ts
 * On real devnet the wallets must already hold SOL (and you skip mint creation or
 * set NEXT_PUBLIC_USDC_MINT to a mint you control).
 */
import "./_env";
import fs from "node:fs";
import path from "node:path";
import bs58 from "bs58";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import {
  address,
  appendTransactionMessageInstructions,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type KeyPairSigner,
} from "@solana/kit";
import { getCreatePlanOverlayInstructionAsync } from "@solana/subscriptions";
import { sleep } from "@recurla/shared";
import { withRpcRetry } from "../src/lib/solana/retry";

const root = path.resolve(import.meta.dirname, "..");
const keysPath = path.join(root, ".demo-keys.json");
if (!fs.existsSync(keysPath)) {
  console.error(".demo-keys.json not found — run `npx tsx scripts/gen-keys.ts` first.");
  process.exit(1);
}
const keys = JSON.parse(fs.readFileSync(keysPath, "utf8")) as Record<string, { address: string; secretKey: string }>;

const RPC = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "http://127.0.0.1:8899";
const LOCAL = !/devnet|mainnet/.test(RPC);
const conn = new Connection(RPC, "confirmed");
const rpc = createSolanaRpc(RPC);

function kp(name: string): Keypair {
  return Keypair.fromSecretKey(bs58.decode(keys[name].secretKey));
}
const relayerKp = kp("relayer");
const merchantKp = kp("merchant");
const subscriberKp = kp("subscriber");
const feeKp = kp("feeWallet");
const mintKp = kp("usdcMint");

async function confirmSig(sig: string) {
  const latest = await conn.getLatestBlockhash("confirmed");
  const res = await conn.confirmTransaction({ signature: sig, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`tx ${sig} failed: ${JSON.stringify(res.value.err)}`);
}

async function ensureSol(k: Keypair, minSol: number, label: string) {
  const bal = await withRpcRetry(() => conn.getBalance(k.publicKey));
  if (bal >= minSol * LAMPORTS_PER_SOL) return;
  if (!LOCAL) {
    console.error(`✗ ${label} (${k.publicKey.toBase58()}) has ${bal / LAMPORTS_PER_SOL} SOL, needs ~${minSol}. Fund it via a devnet faucet, then re-run.`);
    process.exit(1);
  }
  console.log(`→ airdropping ${minSol} SOL to ${label} ${k.publicKey.toBase58()}`);
  const sig = await conn.requestAirdrop(k.publicKey, minSol * LAMPORTS_PER_SOL);
  await confirmSig(sig);
}

async function sendKitIxs(payer: KeyPairSigner, ixs: Awaited<ReturnType<typeof getCreatePlanOverlayInstructionAsync>>[]): Promise<string> {
  const { value: latestBlockhash } = await withRpcRetry(() => rpc.getLatestBlockhash({ commitment: "confirmed" }).send());
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  );
  const signed = await signTransactionMessageWithSigners(message);
  const sig = getSignatureFromTransaction(signed);
  const wire = getBase64EncodedWireTransaction(signed);
  await withRpcRetry(() => rpc.sendTransaction(wire, { encoding: "base64", skipPreflight: false }).send());
  for (let i = 0; i < 60; i++) {
    const st = (await withRpcRetry(() => rpc.getSignatureStatuses([sig as never], { searchTransactionHistory: true }).send())).value[0];
    if (st?.err) throw new Error(`send failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return sig;
    await sleep(500);
  }
  throw new Error("confirmation timeout");
}

async function main() {
  console.log(`RPC: ${RPC} (${LOCAL ? "local validator" : "remote cluster"})`);
  // Local validator: generous thresholds (free airdrop). Remote devnet: only what is really needed.
  await ensureSol(relayerKp, LOCAL ? 30 : 1, "relayer");
  await ensureSol(merchantKp, LOCAL ? 3 : 0.15, "merchant");
  await ensureSol(subscriberKp, LOCAL ? 3 : 0.15, "subscriber");
  await ensureSol(feeKp, LOCAL ? 0.2 : 0.02, "feeWallet");

  // 1) Demo mint
  const mintInfo = await withRpcRetry(() => conn.getAccountInfo(mintKp.publicKey));
  if (!mintInfo) {
    if (!LOCAL && process.env.SEED_CREATE_MINT !== "1") {
      console.error("✗ Demo mint does not exist on this cluster. Set SEED_CREATE_MINT=1 to create it (mint authority = relayer), or set NEXT_PUBLIC_USDC_MINT to an existing mint you control and re-run gen-keys.");
      process.exit(1);
    }
    console.log(`→ creating demo USDC mint ${mintKp.publicKey.toBase58()}`);
    await withRpcRetry(() => createMint(conn, relayerKp, relayerKp.publicKey, null, 6, mintKp));
  } else {
    console.log(`✓ demo mint exists: ${mintKp.publicKey.toBase58()}`);
  }

  // 2) Token accounts + subscriber balance
  const merchantAta = await withRpcRetry(() => getOrCreateAssociatedTokenAccount(conn, relayerKp, mintKp.publicKey, merchantKp.publicKey));
  const feeAta = await withRpcRetry(() => getOrCreateAssociatedTokenAccount(conn, relayerKp, mintKp.publicKey, feeKp.publicKey));
  const subscriberAta = await withRpcRetry(() => getOrCreateAssociatedTokenAccount(conn, relayerKp, mintKp.publicKey, subscriberKp.publicKey));
  const bal = Number((await conn.getTokenAccountBalance(subscriberAta.address)).value.amount);
  if (bal < 200_000_000) {
    const topUp = BigInt(1_000_000_000 - bal); // top up to 1000 tokens
    console.log(`→ minting ${Number(topUp) / 1e6} demo USDC to subscriber ${subscriberKp.publicKey.toBase58()}`);
    await withRpcRetry(() => mintTo(conn, relayerKp, mintKp.publicKey, subscriberAta.address, relayerKp, topUp));
  }
  console.log(`✓ balances: subscriber=${(await conn.getTokenAccountBalance(subscriberAta.address)).value.uiAmountString} merchant=${(await conn.getTokenAccountBalance(merchantAta.address)).value.uiAmountString} fee=${(await conn.getTokenAccountBalance(feeAta.address)).value.uiAmountString}`);

  // 3) DB: demo merchant
  const { createWalletMerchant, updateMerchant, getMerchantByWallet } = await import("../src/lib/merchants");
  const { preparePlanCreation, confirmPlanCreation, getPlanById, validatePlanInput } = await import("../src/lib/plans");
  const merchant = (await getMerchantByWallet(keys.merchant.address)) ?? (await createWalletMerchant(keys.merchant.address));
  const demoMerchant = await updateMerchant(merchant.id, { name: "Acme Game Studio", email: process.env.SEED_MERCHANT_EMAIL || "demo@recurla.test", payoutWallet: keys.merchant.address });
  if (!demoMerchant) throw new Error("Could not create demo merchant");
  console.log(`✓ merchant: ${demoMerchant.name} (${demoMerchant.id}) wallet=${demoMerchant.wallet}`);

  // 4) Demo plans (created on-chain with the merchant key, exactly like the dashboard does)
  const merchantSigner = await createKeyPairSignerFromBytes(bs58.decode(keys.merchant.secretKey));
  const planDefs = [
    { name: "Pro Membership", description: "VIP pass, member-only channels and monthly perks.", amount: "10000000", interval: "monthly", token: "USDC", trialDays: 0 },
    { name: "Founders Circle", description: "Yearly plan with early access to new features.", amount: "100000000", interval: "yearly", token: "USDC", trialDays: 0 },
  ] as const;
  let demoPlanId: string | null = null;
  for (const def of planDefs) {
    const existing = (await import("../src/lib/db")).db;
    const found = await existing<{ id: string }>(`SELECT id FROM plans WHERE merchant_id = $1 AND name = $2`, [demoMerchant.id, def.name]);
    if (found.rows[0]) {
      console.log(`✓ plan exists: ${def.name} (${found.rows[0].id})`);
      if (def.name === "Pro Membership") demoPlanId = found.rows[0].id;
      continue;
    }
    const validated = validatePlanInput({ ...def });
    if (!validated.ok) throw new Error(validated.message);
    const prep = await preparePlanCreation(demoMerchant, validated.value);
    const ix = await getCreatePlanOverlayInstructionAsync({
      owner: merchantSigner,
      mint: address(prep.mint),
      planId: BigInt(prep.onchainPlanId),
      amount: BigInt(prep.amount),
      periodHours: BigInt(prep.periodHours),
      endTs: 0n,
      destinations: prep.destinations.map((d) => address(d)),
      pullers: prep.pullers.map((p) => address(p)),
      metadataUri: prep.metadataUri,
    });
    const sig = await sendKitIxs(merchantSigner, [ix]);
    const plan = await confirmPlanCreation(demoMerchant, { ...validated.value, onchainPlanId: prep.onchainPlanId, txSig: sig });
    console.log(`✓ plan published: ${plan.name} → ${process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/pay/${plan.id} (tx ${sig.slice(0, 12)}…)`);
    if (def.name === "Pro Membership") demoPlanId = plan.id;
  }

  // 5) Persist demo ids for the landing page / e2e tests
  keys.demoPlanId = { address: demoPlanId ?? "", secretKey: "" };
  fs.writeFileSync(keysPath, JSON.stringify(keys, null, 2) + "\n", { mode: 0o600 });
  if (demoPlanId) {
    const envPath = path.join(root, ".env.local");
    let env = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
    for (const key of ["DEMO_PLAN_ID", "NEXT_PUBLIC_DEMO_PLAN_ID"]) {
      const re = new RegExp(`^${key}=.*$`, "m");
      if (re.test(env)) env = env.replace(re, `${key}=${demoPlanId}`);
      else env += `\n${key}=${demoPlanId}`;
    }
    if (!env.endsWith("\n")) env += "\n";
    fs.writeFileSync(envPath, env);
  }

  if (demoPlanId && (await getPlanById(demoPlanId))) {
    console.log("\nDemo ready:");
    console.log(`  Merchant login (devnet/local wallet): ${keys.merchant.address}`);
    console.log(`  Subscriber wallet:                    ${keys.subscriber.address}`);
    console.log(`  Checkout:                             ${process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/pay/${demoPlanId}`);
    console.log("  (Restart `npm run dev` if it was already running, so NEXT_PUBLIC_DEMO_PLAN_ID is picked up.)");
  }
}

main().catch((e) => {
  console.error("seed failed:", e);
  process.exit(1);
});
