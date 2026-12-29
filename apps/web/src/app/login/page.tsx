import Link from "next/link";
import { Logo } from "@/components/ui";
import { AuthPanel } from "@/components/auth-client";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <div className="relative flex min-h-screen flex-col">
      <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-6">
        <Logo tone="light" />
        <Link href="/signup" className="text-[13.5px] font-medium text-white/90 [text-shadow:0_1px_6px_rgba(4,56,128,0.35)] hover:text-white">Create an account →</Link>
      </header>
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <AuthPanel mode="login" />
        </div>
      </main>
    </div>
  );
}
