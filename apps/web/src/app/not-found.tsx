import Link from "next/link";
import { Logo } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <Logo />
      <div className="mono mt-10 text-[13px] font-semibold text-accent2">404</div>
      <h1 className="mt-2 text-[30px] font-bold tracking-[-0.5px] text-ink">This page doesn&apos;t exist</h1>
      <p className="mt-2 max-w-sm text-[14.5px] text-muted">The checkout link or page you followed may have been removed, or the address is mistyped.</p>
      <div className="mt-6 flex gap-3">
        <Link href="/" className="btn-primary">Back to home</Link>
        <Link href="/portal" className="btn-secondary">Subscriber portal</Link>
      </div>
    </div>
  );
}
