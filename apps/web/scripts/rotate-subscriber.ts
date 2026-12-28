/**
 * Rotates the demo subscriber wallet: creates a fresh key, funds it with a
 * little SOL from the relayer, mints 1000 test USDC to it (relayer is the mint
 * authority) and stores it as "subscriber" in .demo-keys.json (the previous
 * wallet is kept as "subscriberPrev").
 *
 * Useful on devnet after a canceled subscription: the program will not accept a
 * new subscription for the same plan + wallet until the old PDA is revoked.
 */
import "./_env";
import fs from "node:fs";
import path from "node:path";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";

const root = path.resolve(import.meta.dirname, "..");
const keysPath = path.join(root, ".demo-keys.json");
const keys = JSON.parse(fs.readFileSync(keysPath, "utf8")) as Record<string, { address: string; secretKey: string }>;
const RPC = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "http://127.0.0.1:8899";
const conn = new Connection(RPC, "confirmed");
const kp = (n: string) => Keypair.fromSecretKey(bs58.decode(keys[n].secretKey));

async function main() {
  const relayer = kp("relayer");
  const fresh = nacl.sign.keyPair();
  const wallet = Keypair.fromSecretKey(fresh.secretKey);

  // 1) SOL for rent/fees
  const sig = await conn.sendTransaction(
    new Transaction().add(SystemProgram.transfer({ fromPubkey: relayer.publicKey, toPubkey: wallet.publicKey, lamports: Math.round(0.2 * LAMPORTS_PER_SOL) })),
    [relayer],
  );
  const latest = await conn.getLatestBlockhash("confirmed");
  await conn.confirmTransaction({ signature: sig, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }, "confirmed");

  // 2) test USDC (mint authority = relayer)
  const mint = new PublicKey(keys.usdcMint.address);
  const ata = await getOrCreateAssociatedTokenAccount(conn, relayer, mint, wallet.publicKey);
  await mintTo(conn, relayer, mint, ata.address, relayer, 1_000_000_000n); // 1000 tokens

  if (keys.subscriberPrev) delete keys.subscriberPrev;
  keys.subscriberPrev = keys.subscriber;
  keys.subscriber = { address: wallet.publicKey.toBase58(), secretKey: bs58.encode(fresh.secretKey) };
  fs.writeFileSync(keysPath, JSON.stringify(keys, null, 2) + "\n", { mode: 0o600 });
  console.log(`new demo subscriber: ${keys.subscriber.address}`);
  console.log(`  SOL: ${(await conn.getBalance(wallet.publicKey)) / LAMPORTS_PER_SOL} · test USDC: ${(await conn.getTokenAccountBalance(ata.address)).value.uiAmountString}`);
  console.log(`  previous wallet kept as subscriberPrev: ${keys.subscriberPrev.address}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
