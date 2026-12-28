import Link from "next/link";
import { Logo } from "@/components/ui";

export const metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <Logo />
      <h1 className="mt-8 text-[32px] font-bold tracking-[-0.6px] text-ink">Privacy Policy</h1>
      <p className="mt-1.5 text-[13px] text-faint">Last updated: December 2026</p>
      <div className="mt-8 space-y-6 text-[14.5px] leading-relaxed text-muted">
        <section>
          <h2 className="text-[17px] font-semibold text-ink">1. Data we store</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li><strong className="text-ink">Merchant account:</strong> business name, e-mail address (optional), hashed password (only for e-mail sign-ups), linked wallet address, payout wallet address, notification preference.</li>
            <li><strong className="text-ink">Subscription data:</strong> subscriber wallet addresses, on-chain subscription account addresses, plan chosen, status, payment history and transaction signatures.</li>
            <li><strong className="text-ink">Technical data:</strong> hashed session tokens, one-time sign-in nonces, API key hashes, webhook delivery logs, rate-limit counters, and e-mail delivery logs (recipient, subject, status).</li>
          </ul>
          <p className="mt-2">All blockchain data we store is public on Solana. We do not collect subscriber names, e-mail addresses, postal addresses or card data.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">2. Wallet signatures</h2>
          <p className="mt-2">Sign-In With Solana uses an ed25519 signature over a one-time message. The signature proves ownership of the wallet and is verified server-side; it is never used to authorise transactions and we never ask for or store private keys or seed phrases.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">3. How and why we use data</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li><strong className="text-ink">To provide the service</strong> (performance of a contract): authenticate merchants, display dashboards, trigger and reconcile subscription charges, send webhooks and transactional e-mails such as past-due alerts.</li>
            <li><strong className="text-ink">To keep the service secure</strong> (legitimate interest): rate limiting, abuse prevention, debugging and audit trails of chain events and webhook deliveries.</li>
            <li><strong className="text-ink">To meet legal obligations:</strong> retaining records where required by tax, accounting or anti-fraud law.</li>
          </ul>
          <p className="mt-2">We do not sell personal data, and we do not use it for advertising.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">4. Processors and international transfers</h2>
          <p className="mt-2">We rely on infrastructure providers such as hosting (e.g. Vercel), managed Postgres (e.g. Supabase/Neon), Solana RPC and indexing providers (e.g. Helius/QuickNode) and, if configured, an e-mail provider (Resend). These providers process data on our behalf under their own terms and may process it outside your country; where required we rely on appropriate safeguards such as standard contractual clauses.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">5. Cookies and local storage</h2>
          <p className="mt-2">We only set strictly necessary, HTTP-only cookies: a dashboard session cookie and a subscriber portal session cookie. Your wallet selection is stored in your browser&apos;s local storage. There are no advertising or analytics trackers.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">6. Security</h2>
          <p className="mt-2">Sessions use opaque random tokens stored only as hashes; API keys are hashed with SHA-256; passwords use bcrypt; webhooks are signed with HMAC-SHA256; transport is encrypted with HTTPS in production. No method of transmission or storage is completely secure, so we cannot guarantee absolute security.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">7. Retention and deletion</h2>
          <p className="mt-2">Data is kept while your account exists. Deleting your account in Settings removes your profile, plans, subscribers, payments, API keys, webhooks and logs from our database. On-chain records (plan accounts, subscription delegations, transactions) remain on the public Solana blockchain and cannot be deleted by us. Webhook delivery logs, e-mail logs and chain-event records are kept for up to 90 days unless a longer period is required by law.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">8. Your rights</h2>
          <p className="mt-2">Depending on your jurisdiction (e.g. under the GDPR) you may have the right to access, correct, export or delete personal data, to restrict or object to processing, and to lodge a complaint with your supervisory authority. Contact <span className="text-ink">privacy@recurla.com</span> and we will respond within 30 days. You can exercise deletion yourself at any time in Settings.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">9. Children</h2>
          <p className="mt-2">The service is not directed to anyone under 18 and we do not knowingly collect data from children.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">10. Changes to this policy</h2>
          <p className="mt-2">We may update this policy from time to time; the date at the top shows the latest revision. Material changes will be highlighted on this page before they take effect.</p>
        </section>
      </div>
      <div className="mt-10 flex gap-4 text-[13px] text-faint">
        <Link href="/" className="hover:text-ink">← Home</Link>
        <Link href="/terms" className="hover:text-ink">Terms of Service</Link>
      </div>
    </div>
  );
}
