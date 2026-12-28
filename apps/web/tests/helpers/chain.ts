/**
 * Test helpers that drive the real Solana Subscriptions program on a validator
 * (local cloned validator in CI/dev, or devnet for the live e2e run).
 */
import nacl from "tweetnacl";
import bs58 from "bs58";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import {
  address,
  appendTransactionMessageInstructions,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  lamports,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";
import {
  fetchMaybePlan,
  fetchMaybeSubscriptionAuthority,
  fetchMaybeSubscriptionDelegation,
  findPlanPda,
  findSubscriptionAuthorityPda,
  findSubscriptionDelegationPda,
  getCancelSubscriptionOverlayInstructionAsync,
  getCreatePlanOverlayInstructionAsync,
  getInitSubscriptionAuthorityOverlayInstructionAsync,
  getRevokeSubscriptionOverlayInstruction,
  getSubscribeOverlayInstructionAsync,
  UNKNOWN_INIT_ID,
} from "@solana/subscriptions";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstructionAsync,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { withRpcRetry, sleep } from "@/lib/solana/retry";

export const RPC_URL = process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "http://127.0.0.1:8899";
export const rpc = createSolanaRpc(RPC_URL);
export const web3Conn = new Connection(RPC_URL, "confirmed");
const REMOTE_RPC = !/127\.0\.0\.1|localhost/.test(RPC_URL);

export interface TestKey {
  signer: KeyPairSigner;
  secretKey: Uint8Array;
  address: string;
  keypair: Keypair;
}

export async function newKey(): Promise<TestKey> {
  const kp = nacl.sign.keyPair();
  const signer = await createKeyPairSignerFromBytes(kp.secretKey);
  return { signer, secretKey: kp.secretKey, address: signer.address, keypair: Keypair.fromSecretKey(kp.secretKey) };
}

export function base58Secret(k: TestKey): string {
  return bs58.encode(k.secretKey);
}

/** Rebuilds a TestKey from a base58 64-byte secret (env-provided keys for the devnet run). */
export async function keyFromSecret(secretBase58: string): Promise<TestKey> {
  const bytes = bs58.decode(secretBase58.trim());
  if (bytes.length !== 64) throw new Error("secret key must be 64 bytes");
  const signer = await createKeyPairSignerFromBytes(bytes);
  return { signer, secretKey: bytes, address: signer.address, keypair: Keypair.fromSecretKey(bytes) };
}

export async function airdrop(addr: string, sol = 5): Promise<void> {
  if (RPC_URL.includes("devnet") || RPC_URL.includes("mainnet")) {
    throw new Error(`Refusing to airdrop on ${RPC_URL}; fund ${addr} manually`);
  }
  const sig = await rpc.requestAirdrop(address(addr), lamports(BigInt(sol) * 1_000_000_000n)).send();
  await confirmSig(String(sig));
}

export async function confirmSig(sig: string, timeoutMs = 60_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const res = await withRpcRetry(() => rpc.getSignatureStatuses([sig as never], { searchTransactionHistory: true }).send());
    const st = res.value[0];
    if (st?.err) throw new Error(`Transaction ${sig} failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return;
    await sleep(REMOTE_RPC ? 900 : 400);
  }
  throw new Error(`Confirmation timeout for ${sig}`);
}

export async function sendIxs(payer: KeyPairSigner, ixs: Instruction[]): Promise<string> {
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
  await confirmSig(sig);
  return sig;
}

/** Creates a 6-decimal SPL mint whose mint authority is `authority` (uses web3.js + spl-token). */
export async function createTestMint(authority: TestKey, payer: TestKey = authority): Promise<string> {
  const mintKp = Keypair.generate();
  const mint = await createMint(web3Conn, payer.keypair, authority.keypair.publicKey, null, 6, mintKp);
  return mint.toBase58();
}

/** Creates the owner's ATA if needed (paid by payer) and returns its address. */
export async function getOrCreateAta(payer: TestKey, owner: string, mint: string): Promise<string> {
  const acc = await getOrCreateAssociatedTokenAccount(
    web3Conn,
    payer.keypair,
    new PublicKey(mint),
    new PublicKey(owner),
  );
  return acc.address.toBase58();
}

export async function mintTestTokens(authority: TestKey, mint: string, owner: string, amount: bigint): Promise<string> {
  const ata = await getOrCreateAta(authority, owner, mint);
  await mintTo(web3Conn, authority.keypair, new PublicKey(mint), new PublicKey(ata), authority.keypair, amount);
  return ata;
}

export async function tokenBalance(ata: string): Promise<bigint> {
  const res = await withRpcRetry(() => rpc.getTokenAccountBalance(address(ata)).send());
  return BigInt(res.value.amount);
}

export interface CreatePlanArgs {
  merchant: TestKey;
  relayer: KeyPairSigner;
  feeWallet: string;
  mint: string;
  planId: bigint;
  amount: bigint;
  periodHours: bigint;
  metadataUri?: string;
}

export async function createPlanOnChain(args: CreatePlanArgs) {
  const { merchant, relayer, feeWallet, mint, planId, amount, periodHours } = args;
  const ix = await getCreatePlanOverlayInstructionAsync({
    owner: merchant.signer,
    mint: address(mint),
    planId,
    amount,
    periodHours,
    endTs: 0n,
    destinations: [address(merchant.address), address(feeWallet)],
    pullers: [relayer.address],
    metadataUri: args.metadataUri ?? "https://recurla.test/plan.json",
  });
  const sig = await sendIxs(merchant.signer, [ix]);
  const [planPda] = await findPlanPda({ owner: address(merchant.address), planId });
  return { planPda: String(planPda), sig };
}

export interface SubscribeArgs {
  subscriber: TestKey;
  payer: KeyPairSigner;
  planPda: string;
  merchantWallet: string;
  mint: string;
  planId: bigint;
  amount: bigint;
  periodHours: bigint;
  /** Initialize the SubscriptionAuthority in the same transaction (fresh wallet). */
  initAuthorityInSameTx?: boolean;
}

/** Mirrors the browser checkout flow: optional init authority + subscribe in one tx. */
export async function subscribeOnChain(args: SubscribeArgs) {
  const { subscriber, payer, planPda, merchantWallet, mint, planId } = args;
  const planAcc = await withRpcRetry(() => fetchMaybePlan(rpc, address(planPda)));
  if (!planAcc.exists) throw new Error("Plan account not found");
  const createdAt = BigInt(planAcc.data.data.terms.createdAt);
  const [userAta] = await findAssociatedTokenPda({
    owner: subscriber.signer.address,
    mint: address(mint),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  const [authPda] = await findSubscriptionAuthorityPda({ user: subscriber.signer.address, tokenMint: address(mint) });
  const ixs: Instruction[] = [];
  let initId: bigint;
  // Reuse an existing SubscriptionAuthority (devnet reruns); only initialise it
  // in the same transaction when it does not exist yet.
  const authAcc = await withRpcRetry(() => fetchMaybeSubscriptionAuthority(rpc, authPda));
  if (!authAcc.exists) {
    if (!args.initAuthorityInSameTx) throw new Error("Subscription authority not initialized — pass initAuthorityInSameTx");
    ixs.push(
      await getCreateAssociatedTokenIdempotentInstructionAsync({
        payer,
        ata: userAta,
        owner: subscriber.signer.address,
        mint: address(mint),
      }),
    );
    ixs.push(
      await getInitSubscriptionAuthorityOverlayInstructionAsync({
        owner: subscriber.signer,
        tokenMint: address(mint),
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
        userAta,
        payer,
      }),
    );
    initId = UNKNOWN_INIT_ID;
  } else {
    initId = BigInt(authAcc.data.initId);
  }
  ixs.push(
    await getSubscribeOverlayInstructionAsync({
      merchant: address(merchantWallet),
      planId,
      subscriber: subscriber.signer,
      tokenMint: address(mint),
      expectedAmount: args.amount,
      expectedPeriodHours: args.periodHours,
      expectedCreatedAt: createdAt,
      expectedSubscriptionAuthorityInitId: initId,
      payer,
    }),
  );
  const [subscriptionPda] = await findSubscriptionDelegationPda({
    planPda: address(planPda),
    subscriber: subscriber.signer.address,
  });
  const sig = await sendIxs(subscriber.signer, ixs);
  return { subscriptionPda: String(subscriptionPda), authPda: String(authPda), sig, userAta: String(userAta) };
}

export async function cancelOnChain(subscriber: KeyPairSigner, planPda: string): Promise<string> {
  const ix = await getCancelSubscriptionOverlayInstructionAsync({
    subscriber,
    planPda: address(planPda),
  });
  return sendIxs(subscriber, [ix]);
}

export async function revokeOnChain(subscriber: KeyPairSigner, planPda: string, subscriptionPda: string): Promise<string> {
  const ix = getRevokeSubscriptionOverlayInstruction({
    authority: subscriber,
    planPda: address(planPda),
    subscriptionPda: address(subscriptionPda),
  });
  return sendIxs(subscriber, [ix]);
}

export async function readSubscription(pda: string) {
  return withRpcRetry(() => fetchMaybeSubscriptionDelegation(rpc, address(pda)));
}
