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
          <h2 className="text-[17px] font-semibold text-ink">5. Subscriptions, authorisation and cancellation</h2>
          <p className="mt-2">A subscription is created only after the subscriber signs an on-chain authorisation in their own wallet. The authorisation lets Recurla&apos;s relayer pull, once per billing period, up to the plan amount approved by the subscriber, and only to the wallets whitelisted in the plan. Recurla does not control the moment or manner in which a subscriber cancels: a subscriber can cancel at any time in the subscriber portal, which sets an expiry at the end of the current paid period and blocks all later charges. Merchants may also stop future automated charges for a subscriber from their dashboard. Refunds, credits and the handling of cancellation or failed-payment disputes are solely between the merchant and the subscriber.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">6. No token issuance</h2>
          <p className="mt-2">Recurla does not issue any token or coin, does not operate a trading venue and does not provide investment, legal, tax or accounting advice. Payments are made only in existing SPL tokens selected by the merchant.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">7. Eligibility and restricted persons</h2>
          <p className="mt-2">You may use Recurla only if you are at least 18 years old, can form a binding contract, and are not located in, resident of, or acting on behalf of a person in a jurisdiction subject to comprehensive sanctions or where the use of crypto-asset payment services is prohibited. You may not use the service if you or your wallets are subject to sanctions lists or if the funds involved originate from unlawful activity.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">8. Blockchain risks and third-party services</h2>
          <p className="mt-2">Blockchain transactions are irreversible and depend on third-party infrastructure (RPC providers, validators, indexing providers, wallet software, e-mail providers). Recurla is not liable for delays, failed transactions, network congestion, insolvency of a token issuer, changes to the Solana program, or losses caused by incorrect wallet addresses supplied by merchants or subscribers. You are solely responsible for safeguarding the keys to your wallets.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">9. Availability and changes</h2>
          <p className="mt-2">The service is provided &quot;as is&quot; and &quot;as available&quot;, without warranties of any kind. We may modify, suspend or discontinue features, and we may update these terms; material changes will be announced on this page with an updated date. Continued use after changes take effect constitutes acceptance. You may stop using the service and delete your account at any time in Settings.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">10. Limitation of liability and indemnity</h2>
          <p className="mt-2">To the maximum extent permitted by law, Recurla&apos;s aggregate liability arising from the service is limited to the fees you paid to Recurla in the three months preceding the claim. Recurla is not liable for indirect, incidental, special or consequential damages, or for lost profits or lost data. You agree to indemnify Recurla against claims arising from your products, your content, or your breach of these terms or applicable law.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">11. Termination, governing law and general</h2>
          <p className="mt-2">We may suspend or terminate access for breach of these terms or risk of harm to the service or third parties. These terms are governed by the laws of the jurisdiction in which Recurla&apos;s operator is established, without regard to conflict-of-law rules; disputes are subject to the exclusive jurisdiction of its courts, unless mandatory consumer law provides otherwise. If any provision is found unenforceable, the remaining provisions stay in effect. These terms, together with the Privacy Policy, are the entire agreement between you and Recurla regarding the service.</p>
        </section>
        <section>
          <h2 className="text-[17px] font-semibold text-ink">12. Contact</h2>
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
