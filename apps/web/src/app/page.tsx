import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { Logo } from "@/components/ui";

export const dynamic = "force-dynamic";

// Read at request time (server-side) so operators can point the landing page at
// any demo plan without rebuilding. NEXT_PUBLIC_DEMO_PLAN_ID is the legacy fallback.
const DEMO_PLAN_ID = process.env.DEMO_PLAN_ID || process.env.NEXT_PUBLIC_DEMO_PLAN_ID || "";
const GITHUB_URL = process.env.NEXT_PUBLIC_GITHUB_URL || "https://github.com/xKa4n/recurla";

const steps = [
  {
    n: "01",
    title: "Create a plan",
    text: "Price it in USDC or USDT, pick a billing period. Your wallet signs one transaction to publish it on Solana.",
  },
  {
    n: "02",
    title: "Share the link",
    text: "Every plan gets a checkout page and a QR code. Paste it in your app, your Discord or a DM. No code required.",
  },
  {
    n: "03",
    title: "Get paid every period",
    text: "The subscriber approves once. Each period the payment is pulled straight to your wallet. 99.01% you, 0.99% us.",
  },
];

const facts = [
  ["Program", "De1eg…avR44", "Solana's native Subscriptions program. Nothing custom deployed."],
  ["Settlement", "2 transfers · 1 tx", "Merchant share and fee settle atomically, or the charge reverts."],
  ["Fee", "0.99%", "Only on successful charges. No monthly or setup fee."],
  ["Custody", "None", "Funds move wallet to wallet. Recurla never holds them."],
];

const features: [string, string][] = [
  ["Automatic billing", "Due charges run in a worker every 30 seconds, guarded by leases and the program's per-period limit against double pulls."],
  ["Non-custodial by construction", "The relayer can only credit the payout wallet and fee wallet written into the plan, up to the plan amount per period."],
  ["USDC and USDT", "Existing SPL stablecoins with 6 decimals. Recurla does not issue a token."],
  ["Webhooks and API", "HMAC-signed events for each payment, a REST API, CSV export and a TypeScript SDK with a React button."],
  ["Dunning", "A failed charge is retried after 24 and 72 hours, then marked past due with an e-mail to you. It keeps retrying until it succeeds or the subscriber cancels."],
  ["Subscriber portal", "Subscribers see every charge and cancel in one click. Access runs to the end of the period they already paid for."],
];

const sdkSnippet = `import { Recurla } from "@recurla/sdk";

const recurla = new Recurla({ apiKey: process.env.RECURLA_KEY! });
const link = await recurla.checkout.createLink({ planId: "pl_abc" });`;

/** Floating glossy bubbles — the Frutiger Aero signature. Purely decorative. */
const BUBBLES: { size: number; top: string; left: string; delay: string; slow?: boolean; opacity?: number }[] = [
  { size: 96, top: "58%", left: "3%", delay: "0s", opacity: 0.9 },
  { size: 42, top: "14%", left: "40%", delay: "1.2s", slow: true, opacity: 0.85 },
  { size: 64, top: "9%", left: "93%", delay: "0.6s", opacity: 0.9 },
  { size: 120, top: "68%", left: "88%", delay: "2.1s", slow: true, opacity: 0.8 },
  { size: 28, top: "34%", left: "56%", delay: "0.3s", opacity: 0.8 },
  { size: 34, top: "72%", left: "42%", delay: "1.7s", slow: true, opacity: 0.75 },
  { size: 22, top: "22%", left: "47%", delay: "2.6s", opacity: 0.8 },
];

function Bubbles() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-0 hidden overflow-hidden sm:block">
      {BUBBLES.map((b, i) => (
        <span
          key={i}
          className={b.slow ? "bubble animate-float-slow" : "bubble animate-float"}
          style={{ width: b.size, height: b.size, top: b.top, left: b.left, animationDelay: b.delay, opacity: b.opacity }}
        />
      ))}
    </div>
  );
}

function Clouds() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      <div className="aero-cloud h-[150px] w-[420px] opacity-90" style={{ top: "6%", left: "-6%" }} />
      <div className="aero-cloud h-[130px] w-[360px] opacity-80" style={{ top: "18%", right: "-4%" }} />
      <div className="aero-cloud h-[150px] w-[460px] opacity-45" style={{ top: "58%", left: "26%" }} />
      <div className="aero-cloud h-[120px] w-[300px] opacity-75" style={{ top: "52%", left: "-3%" }} />
      <div className="aero-cloud h-[140px] w-[380px] opacity-80" style={{ top: "56%", right: "12%" }} />
    </div>
  );
}

/** Glossy green hills along the bottom of the hero, like a meadow horizon. */
function Hills() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-[-1px] z-0 h-[110px] sm:h-[150px]">
      <svg viewBox="0 0 1440 160" preserveAspectRatio="none" className="h-full w-full">
        <defs>
          <linearGradient id="hill-back" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#9fe98a" />
            <stop offset="1" stopColor="#57c965" />
          </linearGradient>
          <linearGradient id="hill-front" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#5fd06a" />
            <stop offset="1" stopColor="#2ea457" />
          </linearGradient>
        </defs>
        <path d="M0,92 C180,40 360,34 560,74 C760,114 920,58 1120,52 C1260,48 1360,72 1440,86 L1440,160 L0,160 Z" fill="url(#hill-back)" />
        <path d="M0,92 C180,40 360,34 560,74 C760,114 920,58 1120,52 C1260,48 1360,72 1440,86" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="2" />
        <path d="M0,128 C220,96 420,118 640,112 C900,104 1080,92 1260,104 C1350,110 1410,120 1440,126 L1440,160 L0,160 Z" fill="url(#hill-front)" />
        <path d="M0,128 C220,96 420,118 640,112 C900,104 1080,92 1260,104 C1350,110 1410,120 1440,126" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="2" />
      </svg>
    </div>
  );
}

function Footer() {
  return (
    <footer className="border-t border-white/60 bg-white/25 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-6 py-9 sm:flex-row sm:items-center sm:justify-between">
        <Logo />
        <nav className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-muted">
          <Link className="transition-colors hover:text-ink" href="/docs">Docs</Link>
          <a className="transition-colors hover:text-ink" href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub</a>
          <a className="transition-colors hover:text-ink" href="https://x.com/recurla" target="_blank" rel="noreferrer">X</a>
          <Link className="transition-colors hover:text-ink" href="/terms">Terms</Link>
          <Link className="transition-colors hover:text-ink" href="/privacy">Privacy</Link>
        </nav>
        <p className="text-[12px] text-faint">Software infrastructure, not a custodian.</p>
      </div>
    </footer>
  );
}

export default function LandingPage() {
  const demoHref = DEMO_PLAN_ID ? `/pay/${DEMO_PLAN_ID}` : "#how-it-works";
  return (
    <div className="relative">
      {/* NAV — tinted glass over the sky */}
      <header className="sticky top-0 z-40 border-b border-white/70 bg-white/60 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Logo />
          <nav className="hidden items-center gap-1 text-[13.5px] font-medium md:flex">
            <a href="#how-it-works" className="rounded-full px-3 py-1.5 text-muted transition-colors hover:bg-white/75 hover:text-ink">How it works</a>
            <a href="#features" className="rounded-full px-3 py-1.5 text-muted transition-colors hover:bg-white/75 hover:text-ink">Features</a>
            <a href="#pricing" className="rounded-full px-3 py-1.5 text-muted transition-colors hover:bg-white/75 hover:text-ink">Pricing</a>
            <Link href="/docs" className="rounded-full px-3 py-1.5 text-muted transition-colors hover:bg-white/75 hover:text-ink">Docs</Link>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="rounded-full px-3 py-1.5 text-muted transition-colors hover:bg-white/75 hover:text-ink">GitHub</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="rounded-full px-3 py-1.5 text-[13.5px] font-semibold text-ink transition-colors hover:bg-white/75">Sign in</Link>
            <Link href="/signup" className="btn-primary btn-sm">Get started</Link>
          </div>
        </div>
      </header>

      <main>
        {/* HERO */}
        <section
          className="relative overflow-hidden"
          style={{
            background:
              "linear-gradient(180deg, #2a8ce8 0%, #3a9af1 16%, #58aef6 36%, #86caff 58%, #b9e4ff 78%, #e2f5ff 94%, #eaf7ff 100%)",
          }}
        >
          <Clouds />
          <Bubbles />
          <Hills />
          <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-12 px-6 pt-14 pb-36 sm:pt-20 sm:pb-44 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-[#0b3a6e]/25 px-3.5 py-1.5 font-mono text-[11px] font-semibold tracking-[0.14em] text-white uppercase backdrop-blur-md [text-shadow:0_1px_6px_rgba(4,40,100,0.5)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#c9ffe9] shadow-[0_0_8px_#c9ffe9]" />
                Subscriptions on Solana
              </div>
              <h1 className="aero-hero-text mt-5 text-[42px] leading-[1.02] font-semibold tracking-[-0.045em] sm:text-[60px]">
                Recurring payments on Solana, in one link.
              </h1>
              <p className="aero-hero-sub mt-6 max-w-[31rem] text-[16.5px] leading-relaxed">
                Your customer approves once. Every billing period, USDC moves from their wallet to yours — 99.01% you, 0.99% Recurla. No monthly fee.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link href="/signup" className="aero-shine btn-primary px-5 py-3 !text-[14.5px]">
                  Start for free <ArrowRight size={15} />
                </Link>
                <Link href={demoHref} className="btn-secondary px-5 py-3 !text-[14.5px]">
                  View demo checkout
                </Link>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11.5px] font-medium tracking-wide text-white/90 [text-shadow:0_1px_6px_rgba(4,56,128,0.4)]">
                <span>0.99% per successful charge</span>
                <span className="hidden h-3 w-px bg-white/50 sm:block" />
                <span>Non-custodial</span>
                <span className="hidden h-3 w-px bg-white/50 sm:block" />
                <span>USDC · USDT</span>
              </div>
            </div>

            {/* Receipt: what one charge actually looks like */}
            <div className="relative">
              <div className="glass-panel overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-subtle px-5 py-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/80 bg-white/70 text-[15px] font-semibold text-ink shadow-[inset_0_1px_0_#fff]">A</div>
                    <div>
                      <div className="text-[14px] font-semibold text-ink">Acme Game Studio</div>
                      <div className="font-mono text-[10.5px] font-semibold tracking-[0.12em] text-faint uppercase">Pro Membership</div>
                    </div>
                  </div>
                  <span className="badge border-white/80 bg-white/65 text-muted">1 signature</span>
                </div>
                <div className="px-5 pt-5 pb-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] text-muted">Billed every month</span>
                    <span className="tabular mono text-[28px] font-semibold tracking-[-0.03em] text-ink">
                      10.00 <span className="text-[13px] font-medium text-muted">USDC</span>
                    </span>
                  </div>
                  <div className="mt-5 space-y-2.5 border-t border-subtle pt-4 text-[13.5px]">
                    <div className="flex justify-between gap-3">
                      <span className="text-muted">Acme Game Studio receives</span>
                      <span className="mono font-medium text-ink">9.901 USDC</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted">Recurla fee · 0.99%</span>
                      <span className="mono font-medium text-ink">0.099 USDC</span>
                    </div>
                  </div>
                  <div className="mt-4 h-2 overflow-hidden rounded-full border border-white/70 bg-white/45 shadow-[inset_0_1px_2px_rgba(8,52,108,0.15)]">
                    <div className="flex h-full w-full">
                      <div className="h-full" style={{ width: "99.01%", background: "linear-gradient(180deg, #7fd6ff, #1b8cf0)" }} />
                      <div className="h-full" style={{ width: "0.99%", background: "linear-gradient(180deg, #6ff0c2, #0b9a72)" }} />
                    </div>
                  </div>
                </div>
                <div className="mono flex items-center justify-between gap-3 border-t border-subtle bg-white/40 px-5 py-3 text-[11.5px] text-faint">
                  <span>tx 5Qoy…MoZj ↗</span>
                  <span>Jan 28 → next charge</span>
                </div>
              </div>
              <p className="mt-3.5 font-mono text-[11.5px] leading-relaxed font-medium text-[#0b3a6e]">
                One transaction, two transfers. Funds never pass through Recurla.
              </p>
            </div>
          </div>
        </section>

        {/* FACTS */}
        <section className="relative z-10 border-y border-white/60 bg-white/40 backdrop-blur-md">
          <div className="mx-auto grid max-w-6xl gap-x-10 gap-y-7 px-6 py-10 sm:grid-cols-2 lg:grid-cols-4">
            {facts.map(([label, value, text]) => (
              <div key={label}>
                <div className="eyebrow">{label}</div>
                <div className="mono mt-2 text-[15px] font-semibold text-ink">{value}</div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section id="how-it-works" className="relative mx-auto max-w-6xl scroll-mt-20 px-6 py-20">
          <div className="max-w-2xl">
            <div className="eyebrow">How it works</div>
            <h2 className="mt-4 text-[30px] leading-[1.08] font-semibold tracking-[-0.035em] text-ink sm:text-[38px]">
              From plan to paid in three steps.
            </h2>
          </div>
          <div className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
            {steps.map((s) => (
              <div key={s.n} className="card card-hover p-6">
                <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/85 bg-white/70 font-mono text-[12px] font-semibold text-accent shadow-[inset_0_1px_0_#fff,0_4px_10px_-6px_rgba(8,52,108,0.4)]">
                  {s.n}
                </div>
                <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.01em] text-ink">{s.title}</h3>
                <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{s.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* FEATURES */}
        <section id="features" className="relative mx-auto max-w-6xl scroll-mt-20 px-6 pb-20">
          <div className="max-w-2xl">
            <div className="eyebrow">Features</div>
            <h2 className="mt-4 text-[30px] leading-[1.08] font-semibold tracking-[-0.035em] text-ink sm:text-[38px]">
              Everything around the charge.
            </h2>
          </div>
          <div className="mt-10 grid gap-x-14 sm:grid-cols-2">
            {features.map(([title, text]) => (
              <div key={title} className="border-t border-subtle2 py-6">
                <h3 className="text-[15.5px] font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* PRICING */}
        <section id="pricing" className="relative border-y border-white/60 bg-white/40 backdrop-blur-md">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 lg:grid-cols-[1.1fr_0.9fr]">
            <div>
              <div className="eyebrow">Pricing</div>
              <div className="mt-4 flex items-end gap-3">
                <span className="text-[64px] leading-none font-semibold tracking-[-0.05em] text-ink sm:text-[76px]">0.99%</span>
                <span className="pb-2 text-[15px] text-muted">per successful charge</span>
              </div>
              <p className="mt-4 max-w-md text-[15.5px] leading-relaxed text-muted">
                No monthly fee. No setup fee. No hidden fees. A failed charge costs nothing.
              </p>
              <ul className="mt-7 space-y-2.5 text-[14.5px] text-ink">
                {[
                  "Unlimited plans and subscribers",
                  "Checkout, portal, API, webhooks and SDK included",
                  "Fee is split on-chain, invisibly to your customer",
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border border-white/85 bg-white/75 text-accent2 shadow-[inset_0_1px_0_#fff]">
                      <Check size={11} strokeWidth={3} />
                    </span>
                    {t}
                  </li>
                ))}
              </ul>
              <Link href="/signup" className="aero-shine btn-primary mt-8 px-5 py-3 !text-[14.5px]">
                Create your first plan <ArrowRight size={15} />
              </Link>
            </div>
            <div className="glass-panel p-5 sm:p-6">
              <div className="eyebrow">Example · 10.00 USDC plan</div>
              <div className="mt-5 space-y-4">
                <div>
                  <div className="mb-2 flex justify-between text-[13.5px]"><span className="text-muted">You receive</span><span className="mono font-medium text-ink">9.901 USDC</span></div>
                  <div className="h-2.5 overflow-hidden rounded-full border border-white/70 bg-white/50 shadow-[inset_0_1px_2px_rgba(8,52,108,0.14)]">
                    <div className="h-full" style={{ width: "99.01%", background: "linear-gradient(180deg, #7fd6ff, #1b8cf0)" }} />
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex justify-between text-[13.5px]"><span className="text-muted">Recurla fee</span><span className="mono font-medium text-ink">0.099 USDC</span></div>
                  <div className="h-2.5 overflow-hidden rounded-full border border-white/70 bg-white/50 shadow-[inset_0_1px_2px_rgba(8,52,108,0.14)]">
                    <div className="h-full min-w-[6px]" style={{ width: "0.99%", background: "linear-gradient(180deg, #6ff0c2, #0b9a72)" }} />
                  </div>
                </div>
              </div>
              <p className="mt-5 border-t border-subtle pt-4 font-mono text-[11.5px] leading-relaxed text-faint">
                fee = floor(amount × 99 / 10,000). Rounding always favours the merchant. Both legs are written into the plan&apos;s on-chain destinations.
              </p>
            </div>
          </div>
        </section>

        {/* INTEGRATION */}
        <section className="relative mx-auto max-w-6xl px-6 py-20">
          <div className="max-w-2xl">
            <div className="eyebrow">Integration</div>
            <h2 className="mt-4 text-[30px] leading-[1.08] font-semibold tracking-[-0.035em] text-ink sm:text-[38px]">
              A link, or three lines of code.
            </h2>
          </div>
          <div className="mt-10 grid gap-4 lg:grid-cols-2">
            <div className="card flex flex-col justify-between gap-6 p-6">
              <div>
                <div className="eyebrow">No code</div>
                <h3 className="mt-2.5 text-[17px] font-semibold text-ink">Share the checkout link</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">Create a plan in the dashboard and post its link anywhere. A QR code is included for screens and print.</p>
              </div>
              <div className="mono flex items-center justify-between gap-3 rounded-[12px] border border-white/80 bg-white/65 px-4 py-3.5 text-[13px] text-ink shadow-[inset_0_1px_2px_rgba(8,52,108,0.1)]">
                <span className="truncate">recurla.com/pay/pl_abc123</span>
                <span className="shrink-0 rounded-full border border-white/80 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-accent">+ QR</span>
              </div>
            </div>
            <div className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-subtle px-5 py-3">
                <span className="eyebrow">For developers</span>
                <span className="mono text-[11px] text-faint">npm i @recurla/sdk</span>
              </div>
              <pre className="mono scrollbar-thin overflow-x-auto p-5 text-[12.5px] leading-relaxed text-ink">{sdkSnippet}</pre>
              <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-subtle px-5 py-3.5 text-[13px] text-muted">
                <Link href="/docs" className="transition-colors hover:text-ink">Read the docs →</Link>
                <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="transition-colors hover:text-ink">Source on GitHub →</a>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="relative mx-auto max-w-6xl px-6 pb-20">
          <div className="glass-panel aero-shine flex flex-col items-start justify-between gap-6 p-8 sm:flex-row sm:items-center sm:p-10">
            <div>
              <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.03em] text-ink sm:text-[30px]">Put your first plan online today.</h2>
              <p className="mt-2 text-[14.5px] text-muted">Connect a wallet, publish a plan, share the link. About two minutes.</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2.5">
              <Link href="/signup" className="btn-primary px-5 py-3 !text-[14.5px]">Get started — free <ArrowRight size={15} /></Link>
              <Link href="/docs" className="btn-secondary px-5 py-3 !text-[14.5px]">Read the docs</Link>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
