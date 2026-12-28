import Link from "next/link";
import { Logo } from "@/components/ui";
import { AuthPanel } from "@/components/auth-client";

export const metadata = { title: "Create your account" };

export default function SignupPage() {
  return (
    <div className="relative flex min-h-screen flex-col">
      <div aria-hidden className="pointer-events-none absolute -top-32 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-accent/15 blur-[120px]" />
      <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-6">
        <Logo />
        <Link href="/login" className="text-[13.5px] text-muted hover:text-ink">Already have an account? Sign in</Link>
      </header>
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <AuthPanel mode="signup" />
          <p className="mt-5 text-center text-[12px] leading-relaxed text-faint">
            By creating an account you agree to the <Link href="/terms" className="underline">Terms</Link> and{" "}
            <Link href="/privacy" className="underline">Privacy Policy</Link>. Recurla is software infrastructure, not a custodian of funds.
          </p>
        </div>
      </main>
    </div>
  );
}
