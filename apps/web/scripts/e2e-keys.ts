/**
 * Creates (once) and funds dedicated wallets for the devnet test run
 * (program.test.ts + checkout.test.ts) and prints the env vars they need.
 * Uses relayer SOL only for small top-ups (0.15 / 0.02 SOL).
 */
import "./_env";
import fs from "node:fs";
import path from "node:path";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { Connection, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction } from "@solana/web3.js";

const root = path.resolve(import.meta.dirname, "..");
const keysPath = path.join(root, ".demo-keys.json");
const keys = JSON.parse(fs.readFileSync(keysPath, "utf8")) as Record<string, { address: string; secretKey: string }>;
const RPC = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");
const kp = (n: string) => Keypair.fromSecretKey(bs58.decode(keys[n].secretKey));

const defs: [string, number][] = [
  ["e2eMerchant", 0.15],
  ["e2eFee", 0.02],
  ["e2eSubscriber", 0.15],
  ["e2eSubscriber2", 0.15],
];

async function main() {
  let changed = false;
  for (const [name] of defs) {
    if (!keys[name]) {
      const kpNew = nacl.sign.keyPair();
      keys[name] = { address: bs58.encode(kpNew.publicKey), secretKey: bs58.encode(kpNew.secretKey) };
      changed = true;
    }
  }
  if (changed) fs.writeFileSync(keysPath, JSON.stringify(keys, null, 2) + "\n", { mode: 0o600 });

  const relayer = kp("relayer");
  for (const [name, minSol] of defs) {
    const wallet = kp(name);
    const bal = await conn.getBalance(wallet.publicKey);
    if (bal >= minSol * LAMPORTS_PER_SOL) continue;
    const amount = Math.round(minSol * LAMPORTS_PER_SOL) - bal;
    const sig = await conn.sendTransaction(
      new Transaction().add(SystemProgram.transfer({ fromPubkey: relayer.publicKey, toPubkey: wallet.publicKey, lamports: amount })),
      [relayer],
    );
    const latest = await conn.getLatestBlockhash("confirmed");
    await conn.confirmTransaction({ signature: sig, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }, "confirmed");
    console.log(`funded ${name} with ${(amount / LAMPORTS_PER_SOL).toFixed(3)} SOL`);
  }
  console.log("\nDevnet test env:\n");
  console.log(`export SOLANA_RPC_URL=${RPC}`);
  console.log(`export E2E_RELAYER_SECRET=${keys.relayer.secretKey}`);
  console.log(`export E2E_MERCHANT_SECRET=${keys.e2eMerchant.secretKey}`);
  console.log(`export E2E_FEE_SECRET=${keys.e2eFee.secretKey}`);
  console.log(`export E2E_SUBSCRIBER_SECRET=${keys.e2eSubscriber.secretKey}`);
  console.log(`export E2E_SUBSCRIBER2_SECRET=${keys.e2eSubscriber2.secretKey}`);
  console.log(`export E2E_MINT=${keys.usdcMint.address}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
