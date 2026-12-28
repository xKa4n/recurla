"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { ArrowRight, Mail, ShieldCheck, Wallet } from "lucide-react";
import { ConnectWalletButton } from "@/components/wallet-button";
import { Spinner } from "@/components/ui";
import { useToast } from "@/components/toast";
import { apiFetch, errorMessage } from "@/lib/api";
import { signInWithSolana } from "@/lib/siws-client";

export function AuthPanel({ mode }: { mode: "login" | "signup" }) {
  const { publicKey, signMessage, connected } = useWallet();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<"wallet" | "email" | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function walletAuth() {
    if (!publicKey) {
      toast.info("Connect a wallet first", "Use the button above to connect Phantom, Solflare, Backpack or MetaMask.");
      return;
    }
    setBusy("wallet");
    try {
      const res = await signInWithSolana({ publicKey, signMessage }, "login");
      toast.success(mode === "signup" ? "Wallet verified — welcome!" : "Signed in", res.onboardingRequired ? "Let's set up your business profile." : undefined);
      router.replace("/app");
      router.refresh();
    } catch (e) {
      toast.error("Sign-in failed", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function emailAuth(e: FormEvent) {
    e.preventDefault();
    setBusy("email");
    try {
      if (mode === "signup") {
        await apiFetch("/api/auth/email/signup", { method: "POST", body: { name, email, password } });
        toast.success("Account created", "You're signed in.");
      } else {
        await apiFetch("/api/auth/email/login", { method: "POST", body: { email, password } });
        toast.success("Welcome back");
      }
      router.replace("/app");
      router.refresh();
    } catch (err) {
      toast.error(mode === "signup" ? "Could not create account" : "Could not sign in", errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card p-7 sm:p-8">
      <div className="flex items-center gap-2 text-[12.5px] font-semibold tracking-[0.2px] text-accent2 uppercase">
        <ShieldCheck size={16} /> Sign-In With Solana
      </div>
      <h2 className="mt-3 text-[22px] font-semibold tracking-[-0.3px] text-ink">
        {mode === "signup" ? "Create your merchant account" : "Welcome back"}
      </h2>
      <p className="mt-1.5 text-[14px] text-muted">
        {mode === "signup"
          ? "Connect a wallet and sign a message to prove it's yours. No password, no seed phrase ever leaves your wallet."
          : "Sign a one-time message with your wallet. We never ask for your private key or seed phrase."}
      </p>

      <div className="mt-6 flex flex-col gap-3">
        <ConnectWalletButton className="w-full !py-3" />
        <button type="button" onClick={() => void walletAuth()} disabled={!connected || busy !== null} className="btn-primary w-full !py-3">
          {busy === "wallet" ? <Spinner /> : <Wallet size={16} />}
          {mode === "signup" ? "Sign up with Solana" : "Sign in with Solana"}
          {busy !== "wallet" ? <ArrowRight size={15} /> : null}
        </button>
      </div>

      <div className="my-6 flex items-center gap-3 text-[12px] text-faint">
        <span className="h-px flex-1 bg-subtle" /> or continue with e-mail <span className="h-px flex-1 bg-subtle" />
      </div>

      <form onSubmit={emailAuth} className="flex flex-col gap-4">
        {mode === "signup" ? (
          <div>
            <label className="label" htmlFor="auth-name">Business name</label>
            <input id="auth-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Game Studio" autoComplete="organization" required maxLength={100} />
          </div>
        ) : null}
        <div>
          <label className="label" htmlFor="auth-email">E-mail</label>
          <input id="auth-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoComplete="email" required />
        </div>
        <div>
          <label className="label" htmlFor="auth-password">Password</label>
          <input id="auth-password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === "signup" ? "At least 8 characters" : "••••••••"} autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} required />
        </div>
        <button type="submit" className="btn-secondary w-full !py-3" disabled={busy !== null}>
          {busy === "email" ? <Spinner /> : <Mail size={15} />}
          {mode === "signup" ? "Create account with e-mail" : "Sign in with e-mail"}
        </button>
        {mode === "signup" ? (
          <p className="text-[12px] leading-relaxed text-faint">
            E-mail accounts can explore the dashboard and API immediately. To publish plans on-chain you&apos;ll link a wallet in Settings.
          </p>
        ) : null}
      </form>

      <p className="mt-6 text-center text-[13.5px] text-muted">
        {mode === "signup" ? (
          <>Already have an account? <Link href="/login" className="text-accent2 hover:underline">Sign in</Link></>
        ) : (
          <>New to Recurla? <Link href="/signup" className="text-accent2 hover:underline">Create an account</Link></>
        )}
      </p>
    </div>
  );
}
