import Link from "next/link";
import { Logo } from "@/components/ui";

export const metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <Logo />
      <h1 className="mt-8 text-[32px] font-bold tracking-[-0.6px] text-ink">Terms of Service</h1>
      <p className="mt-1.5 text-[13px] text-faint">Last updated: December 2026</p>
      <div className="mt-8 space-y-6 text-[14.5px] leading-relaxed text-muted">
        <section>
          <h2 className="text-[17px] font-semibold text-ink">1. What Recurla is</h2>
          <p className="mt-2">Recurla provides software infrastructure that lets merchants accept recurring payments in SPL tokens (such as USDC and USDT) on the Solana blockchain, using Solana&apos;s native Subscriptions Delegation Program. Recurla is a software provider. It is not a bank, payment institution, custodian, exchange, broker or money transmitter, and it does not hold, control or transmit customer funds on its own behalf.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">2. Non-custodial settlement</h2>
          <p className="mt-2">Subscription payments are executed on-chain directly from the subscriber&apos;s token account to the merchant&apos;s payout wallet and the platform fee wallet, as configured in the on-chain plan. Recurla never has access to subscribers&apos; private keys or seed phrases and cannot move funds to any wallet other than those whitelisted in the plan.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">3. Fees</h2>
          <p className="mt-2">Recurla charges a fee of 0.99% of each successful subscription charge (fee = floor(amount × 99 / 10,000)). There are no monthly, setup or hidden fees. No fee is charged on failed attempts. Blockchain network fees and rent for token accounts are borne by the party that pays them on-chain.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">4. Merchant responsibilities</h2>
          <p className="mt-2">You are responsible for the products and services you sell, for the accuracy of your checkout page, for complying with applicable laws in the jurisdictions where you operate (including tax, consumer protection and sanctions rules), and for fulfilling your obligations to subscribers. You may not use Recurla for unlawful, fraudulent or deceptive activity, or to sell securities or financial products without the required authorisations.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">5. No token issuance</h2>
          <p className="mt-2">Recurla does not issue any token or coin. Payments are made only in existing SPL tokens selected by the merchant.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">6. Blockchain risks</h2>
          <p className="mt-2">Blockchain transactions are irreversible and depend on third-party infrastructure (RPC providers, validators, wallet software). Recurla is not liable for delays, failed transactions, network congestion, insolvency of a token issuer, or losses caused by incorrect wallet addresses supplied by merchants or subscribers.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">7. Availability and changes</h2>
          <p className="mt-2">The service is provided &quot;as is&quot; without warranties. We may modify, suspend or discontinue features, and we may update these terms; material changes will be announced on this page. You may stop using the service and delete your account at any time in Settings.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">8. Limitation of liability</h2>
          <p className="mt-2">To the maximum extent permitted by law, Recurla&apos;s aggregate liability arising from the service is limited to the fees you paid to Recurla in the three months preceding the claim. Recurla is not liable for indirect, incidental or consequential damages.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">9. Contact</h2>
          <p className="mt-2">Questions about these terms: <span className="text-ink">legal@recurla.com</span>.</p>
        </section>
      </div>
      <div className="mt-10 flex gap-4 text-[13px] text-faint">
        <Link href="/" className="hover:text-ink">← Home</Link>
        <Link href="/privacy" className="hover:text-ink">Privacy Policy</Link>
      </div>
    </div>
  );
}
