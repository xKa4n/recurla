/**
 * Distributes devnet SOL from the relayer wallet to the other demo wallets
 * (merchant, subscriber, fee wallet) so they can pay rent/fees.
 * Usage: npx tsx scripts/fund.ts   (reads .env.local + .demo-keys.json)
 */
import "./_env";
import fs from "node:fs";
import path from "node:path";
import bs58 from "bs58";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";

const root = path.resolve(import.meta.dirname, "..");
const keys = JSON.parse(fs.readFileSync(path.join(root, ".demo-keys.json"), "utf8")) as Record<string, { address: string; secretKey: string }>;
const RPC = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");
const kp = (n: string) => Keypair.fromSecretKey(bs58.decode(keys[n].secretKey));
const relayer = kp("relayer");

const targets: [string, number][] = [
  ["merchant", 0.5],
  ["subscriber", 0.5],
  ["feeWallet", 0.05],
];

async function main() {
  console.log(`RPC: ${RPC}`);
  const relayerBal = await conn.getBalance(relayer.publicKey);
  console.log(`relayer ${relayer.publicKey.toBase58()}: ${relayerBal / LAMPORTS_PER_SOL} SOL`);
  for (const [name, minSol] of targets) {
    const wallet = kp(name);
    const bal = await conn.getBalance(wallet.publicKey);
    if (bal >= minSol * LAMPORTS_PER_SOL) {
      console.log(`✓ ${name} already has ${bal / LAMPORTS_PER_SOL} SOL`);
      continue;
    }
    const amount = Math.round((minSol - bal / LAMPORTS_PER_SOL) * LAMPORTS_PER_SOL);
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: relayer.publicKey, toPubkey: wallet.publicKey, lamports: amount }),
    );
    const sig = await conn.sendTransaction(tx, [relayer]);
    const latest = await conn.getLatestBlockhash("confirmed");
    await conn.confirmTransaction({ signature: sig, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }, "confirmed");
    console.log(`→ sent ${amount / LAMPORTS_PER_SOL} SOL to ${name} ${wallet.publicKey.toBase58()} (tx ${sig.slice(0, 12)}…)`);
  }
  for (const name of ["relayer", "merchant", "subscriber", "feeWallet"]) {
    const bal = await conn.getBalance(kp(name).publicKey);
    console.log(`${name.padEnd(10)} ${(bal / LAMPORTS_PER_SOL).toFixed(4)} SOL  ${keys[name].address}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
