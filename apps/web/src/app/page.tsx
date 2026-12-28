import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  BellRing,
  Check,
  Code2,
  Coins,
  LifeBuoy,
  Link2,
  Repeat,
  ShieldCheck,
  Sparkles,
  UserRound,
  Webhook,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/ui";

export const dynamic = "force-dynamic";

// Read at request time (server-side) so operators can point the landing page at
// any demo plan without rebuilding. NEXT_PUBLIC_DEMO_PLAN_ID is the legacy fallback.
const DEMO_PLAN_ID = process.env.DEMO_PLAN_ID || process.env.NEXT_PUBLIC_DEMO_PLAN_ID || "";
const GITHUB_URL = process.env.NEXT_PUBLIC_GITHUB_URL || "https://github.com/xKa4n/recurla";

const steps = [
  { n: "01", title: "Create a plan", text: "Name it, pick a price in USDC or USDT, choose daily to yearly billing. Sign once with your wallet — the plan lives on Solana." },
  { n: "02", title: "Share the link", text: "Every plan gets a checkout link like recurla.com/pay/plan_abc. No code needed. A QR code comes free." },
  { n: "03", title: "Collect automatically", text: "The subscriber signs once. Every period, Recurla pulls the payment straight from their wallet to yours. 99.01% you, 0.99% us." },
];

const features = [
  { icon: Repeat, title: "Automatic billing", text: "Recurring charges are triggered every period and settled on-chain in a single atomic transaction." },
  { icon: ShieldCheck, title: "Non-custodial", text: "Funds move directly from the subscriber's wallet to yours. Recurla never holds your money." },
  { icon: Coins, title: "USDC & USDT", text: "Stablecoins on Solana, six decimals. No volatility, no wrapping, no token of our own." },
  { icon: Webhook, title: "Webhooks & API", text: "HMAC-signed events for every payment, a REST API and a TypeScript SDK with a React button." },
  { icon: LifeBuoy, title: "Dunning", text: "Failed charge? Automatic retries after 24h and 72h, then a past-due status and an e-mail to you." },
  { icon: UserRound, title: "Subscriber portal", text: "Subscribers see every charge and cancel in one click from /portal. No support tickets." },
];

function Footer() {
  return (
    <footer className="border-t border-subtle/80">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <LogoMark size={24} />
          <span className="text-sm font-semibold text-muted">Recurla</span>
          <span className="text-[12px] text-faint">Software infrastructure, not a custodian.</span>
        </div>
        <nav className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-muted">
          <Link className="link" href="/docs">Docs</Link>
          <a className="link" href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub</a>
          <a className="link" href="https://x.com/recurla" target="_blank" rel="noreferrer">X</a>
          <Link className="link" href="/terms">Terms</Link>
          <Link className="link" href="/privacy">Privacy</Link>
        </nav>
      </div>
    </footer>
  );
}

export default function LandingPage() {
  const demoHref = DEMO_PLAN_ID ? `/pay/${DEMO_PLAN_ID}` : "#how-it-works";
  return (
    <div className="relative overflow-hidden">
      {/* ambient glows */}
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[560px] w-[900px] -translate-x-1/2 rounded-full bg-accent/20 blur-[130px]" />
      <div aria-hidden className="pointer-events-none absolute top-[340px] -right-40 h-[380px] w-[520px] rounded-full bg-accent2/10 blur-[120px]" />

      {/* NAV */}
      <header className="sticky top-0 z-40 border-b border-subtle/60 bg-canvas/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Logo />
          <nav className="hidden items-center gap-7 text-[13.5px] font-medium text-muted md:flex">
            <a href="#features" className="transition-colors hover:text-ink">Features</a>
            <a href="#pricing" className="transition-colors hover:text-ink">Pricing</a>
            <Link href="/docs" className="transition-colors hover:text-ink">Docs</Link>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="transition-colors hover:text-ink">GitHub</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="btn-ghost btn-sm">Sign in</Link>
            <Link href="/signup" className="btn-primary btn-sm">Get started</Link>
          </div>
        </div>
      </header>

      <main>
        {/* HERO */}
        <section className="mx-auto max-w-6xl px-6 pt-20 pb-16 text-center sm:pt-28">
          <div className="inline-flex items-center gap-2 rounded-full border border-subtle bg-surface/80 px-3.5 py-1.5 text-[12.5px] text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            Live on Solana · powered by the native Subscriptions program
          </div>
          <h1 className="mx-auto mt-6 max-w-3xl text-[40px] leading-[1.08] font-bold tracking-[-1.4px] text-ink sm:text-[60px]">
            Crypto subscriptions on Solana, <span className="gradient-text">with a single link.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-[16.5px] leading-relaxed text-muted">
            Accept recurring USDC payments automatically. No setup fees, no monthly fees — just 0.99% per successful charge.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link href="/signup" className="btn-primary px-6 py-3 text-[15px]">
              Start for free <ArrowRight size={16} />
            </Link>
            <Link href={demoHref} className="btn-secondary px-6 py-3 text-[15px]">
              <Sparkles size={16} className="text-accent2" /> View demo checkout
            </Link>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12.5px] text-faint">
            <span className="inline-flex items-center gap-1.5"><Check size={14} className="text-success" /> Wallet login (SIWS)</span>
            <span className="inline-flex items-center gap-1.5"><Check size={14} className="text-success" /> No card. No custody.</span>
            <span className="inline-flex items-center gap-1.5"><Check size={14} className="text-success" /> Cancel anytime</span>
          </div>

          {/* Product mock */}
          <div className="relative mx-auto mt-16 max-w-4xl">
            <div className="absolute -inset-x-10 -top-6 h-40 rounded-full bg-accent/15 blur-3xl" aria-hidden />
            <div className="gradient-border relative overflow-hidden rounded-[20px] p-2 shadow-[0_40px_120px_-40px_rgba(153,69,255,0.55)]">
              <div className="rounded-[14px] bg-[#0d1017] p-5 text-left sm:p-7">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-danger/70" />
                    <span className="h-2.5 w-2.5 rounded-full bg-warning/70" />
                    <span className="h-2.5 w-2.5 rounded-full bg-success/70" />
                  </div>
                  <div className="mono rounded-full border border-subtle bg-surface px-3 py-1 text-[11.5px] text-faint">recurla.com/pay/plan_pro</div>
                </div>
                <div className="mt-6 grid gap-5 sm:grid-cols-[1.15fr_1fr]">
                  <div className="space-y-4">
                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <div className="text-[12px] font-semibold tracking-wide text-faint uppercase">Monthly recurring revenue</div>
                        <div className="tabular mt-1 text-[34px] leading-none font-bold text-ink">$4,950<span className="text-[18px] text-muted">.00</span></div>
                      </div>
                      <span className="badge border-success/30 bg-success/10 text-success">+12.4%</span>
                    </div>
                    <svg viewBox="0 0 420 120" className="h-auto w-full" aria-hidden>
                      <defs>
                        <linearGradient id="hero-line" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0" stopColor="#9945FF" />
                          <stop offset="1" stopColor="#14F195" />
                        </linearGradient>
                        <linearGradient id="hero-area" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" stopColor="#9945FF" stopOpacity="0.35" />
                          <stop offset="1" stopColor="#14F195" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      <path d="M0,98 C40,92 60,78 95,80 C130,82 150,58 190,60 C230,62 250,40 290,44 C330,48 350,22 420,12 L420,120 L0,120 Z" fill="url(#hero-area)" />
                      <path d="M0,98 C40,92 60,78 95,80 C130,82 150,58 190,60 C230,62 250,40 290,44 C330,48 350,22 420,12" fill="none" stroke="url(#hero-line)" strokeWidth="2.5" strokeLinecap="round" />
                    </svg>
                    <div className="grid grid-cols-3 gap-3">
                      {[
                        ["Active subs", "1,000"],
                        ["Failed (30d)", "7"],
                        ["Collected today", "182.40"],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-[12px] border border-subtle bg-surface p-3">
                          <div className="text-[10.5px] font-semibold tracking-wide text-faint uppercase">{k}</div>
                          <div className="tabular mono mt-1 text-[15px] font-semibold text-ink">{v}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-[14px] border border-subtle bg-surface p-4">
                    <div className="text-[11px] font-semibold tracking-wide text-faint uppercase">Checkout preview</div>
                    <div className="mt-3 flex items-center gap-2.5">
                      <div className="gradient-bg flex h-9 w-9 items-center justify-center rounded-[10px] text-sm font-bold text-[#07110c]">A</div>
                      <div>
                        <div className="text-[13px] font-semibold text-ink">Acme Game Studio</div>
                        <div className="text-[11.5px] text-faint">VIP Pass</div>
                      </div>
                    </div>
                    <div className="mt-4 rounded-[12px] border border-subtle bg-[#0e1117] p-3.5">
                      <div className="text-[11px] text-faint">You pay</div>
                      <div className="tabular mono mt-0.5 text-[24px] font-bold text-ink">10.00 <span className="text-[13px] font-semibold text-muted">USDC</span></div>
                      <div className="text-[11.5px] text-faint">every month · cancel anytime</div>
                    </div>
                    <div className="mt-3 flex items-center justify-between rounded-[10px] border border-success/25 bg-success/10 px-3 py-2 text-[12px] text-success">
                      <span>99.01% → merchant</span>
                      <span className="mono">0.99% fee</span>
                    </div>
                    <div className="btn-primary mt-3 w-full !py-2 !text-[13px]">Subscribe with wallet</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16">
          <div className="mb-10 max-w-xl">
            <div className="text-[12.5px] font-semibold tracking-[0.3px] text-accent2 uppercase">How it works</div>
            <h2 className="mt-2 text-[30px] leading-tight font-bold tracking-[-0.6px] text-ink sm:text-[36px]">Three steps from idea to recurring revenue.</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {steps.map((s) => (
              <div key={s.n} className="card card-hover p-6">
                <div className="mono text-[13px] font-semibold text-accent2">{s.n}</div>
                <h3 className="mt-3 text-[18px] font-semibold text-ink">{s.title}</h3>
                <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{s.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* FEATURES */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16">
          <div className="mb-10 max-w-xl">
            <div className="text-[12.5px] font-semibold tracking-[0.3px] text-accent2 uppercase">Features</div>
            <h2 className="mt-2 text-[30px] leading-tight font-bold tracking-[-0.6px] text-ink sm:text-[36px]">Everything Stripe-like you expect, for on-chain money.</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="card card-hover p-6">
                <div className="inline-flex rounded-[12px] border border-subtle bg-elevated p-2.5 text-accent2">
                  <f.icon size={19} />
                </div>
                <h3 className="mt-4 text-[16.5px] font-semibold text-ink">{f.title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* PRICING */}
        <section id="pricing" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16">
          <div className="gradient-border relative overflow-hidden rounded-[24px] p-8 sm:p-12">
            <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 h-72 w-72 rounded-full bg-accent/25 blur-3xl" />
            <div className="relative grid items-center gap-10 lg:grid-cols-[1.2fr_1fr]">
              <div>
                <div className="text-[12.5px] font-semibold tracking-[0.3px] text-accent2 uppercase">Pricing</div>
                <h2 className="mt-3 text-[34px] leading-tight font-bold tracking-[-0.8px] text-ink sm:text-[44px]">
                  <span className="gradient-text">0.99%</span> per transaction.
                </h2>
                <p className="mt-3 text-[16px] text-muted">No monthly fee. No setup fee. No hidden fees.</p>
                <ul className="mt-6 grid gap-2.5 text-[14.5px] text-ink sm:grid-cols-2">
                  {[
                    "Charged only on successful payments",
                    "Automatically split on-chain, 99.01% to you",
                    "Unlimited plans and subscribers",
                    "Checkout, portal, API, webhooks & SDK included",
                  ].map((t) => (
                    <li key={t} className="flex items-start gap-2">
                      <Check size={16} className="mt-0.5 shrink-0 text-success" /> {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="card bg-[#0e1117]/90 p-6">
                <div className="text-[12.5px] font-semibold tracking-wide text-faint uppercase">Example · 10.00 USDC plan</div>
                <div className="mt-5 space-y-3.5">
                  <div>
                    <div className="mb-1.5 flex justify-between text-[13px]"><span className="text-muted">You receive</span><span className="mono font-semibold text-ink">9.901 USDC</span></div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-elevated"><div className="h-full rounded-full bg-[#14F195]" style={{ width: "99.01%" }} /></div>
                  </div>
                  <div>
                    <div className="mb-1.5 flex justify-between text-[13px]"><span className="text-muted">Recurla fee</span><span className="mono font-semibold text-ink">0.099 USDC</span></div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-elevated"><div className="h-full rounded-full bg-[#9945FF]" style={{ width: "0.99%" }} /></div>
                  </div>
                </div>
                <p className="mt-5 text-[12.5px] leading-relaxed text-faint">The split is enforced by the plan&apos;s on-chain destinations: the platform cannot send funds anywhere else.</p>
                <Link href="/signup" className="btn-primary mt-5 w-full">Create your first plan <ArrowRight size={15} /></Link>
              </div>
            </div>
          </div>
        </section>

        {/* INTEGRATION */}
        <section className="mx-auto max-w-6xl px-6 py-16">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="card min-w-0 p-7">
              <div className="inline-flex items-center gap-2 text-accent2"><Link2 size={18} /><span className="text-[12.5px] font-semibold tracking-wide uppercase">No code</span></div>
              <h3 className="mt-3 text-[22px] font-semibold text-ink">Just a link</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-muted">Create a plan in the dashboard and share the checkout link. Paste it in your site, Discord, Notion or a DM.</p>
              <div className="mono mt-5 flex items-center justify-between gap-3 rounded-[12px] border border-subtle bg-[#0e1117] px-4 py-3 text-[13px] text-ink">
                <span className="truncate">recurla.com/pay/plan_abc123</span>
                <span className="badge border-success/30 bg-success/10 text-success">QR included</span>
              </div>
            </div>
            <div className="card min-w-0 p-7">
              <div className="inline-flex items-center gap-2 text-accent2"><Code2 size={18} /><span className="text-[12.5px] font-semibold tracking-wide uppercase">For developers</span></div>
              <h3 className="mt-3 text-[22px] font-semibold text-ink">Three lines of SDK</h3>
              <pre className="mono mt-5 overflow-x-auto rounded-[12px] border border-subtle bg-[#0e1117] p-4 text-[12.5px] leading-relaxed text-ink">
{`import { Recurla } from "@recurla/sdk";

const recurla = new Recurla({ apiKey: process.env.RECURLA_KEY! });
const link = await recurla.checkout.createLink({ planId: "plan_abc" });`}
              </pre>
              <div className="mt-4 flex flex-wrap gap-3 text-[13px]">
                <Link href="/docs" className="link">Read the docs →</Link>
                <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="link">Open-source SDK →</a>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-6xl px-6 pb-24">
          <div className="card relative overflow-hidden p-10 text-center sm:p-14">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-24 mx-auto h-64 w-[70%] rounded-full bg-accent/20 blur-3xl" />
            <div className="relative">
              <BarChart3 className="mx-auto text-accent2" size={26} />
              <h2 className="mx-auto mt-4 max-w-2xl text-[30px] leading-tight font-bold tracking-[-0.6px] text-ink sm:text-[38px]">Start charging for your product in crypto today.</h2>
              <p className="mx-auto mt-3 max-w-lg text-[15px] text-muted">Connect a wallet, publish a plan and share your link. It takes about two minutes.</p>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <Link href="/signup" className="btn-primary px-6 py-3 text-[15px]">Get started — it&apos;s free <ArrowRight size={16} /></Link>
                <Link href="/docs" className="btn-secondary px-6 py-3 text-[15px]"><BellRing size={15} /> See how webhooks work</Link>
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
