import type { Metadata } from "next";
import { LegalPage, contactEmail } from "@/components/legal";

export const metadata: Metadata = { title: "Terms of service · PipLedger" };

export default function TermsPage() {
  const email = contactEmail();
  return (
    <LegalPage title="Terms of service" updated="December 9, 2026">
      <p>By using PipLedger you agree to these terms.</p>

      <h2>What PipLedger is</h2>
      <p>PipLedger is a journal and analytics tool for your own trades. It is <b>not financial advice</b>, a broker, or a signal service. Statistics, grades, scores, currency strength and correlation are informational only. Trading forex, CFDs and other leveraged products carries a high risk of losing money, and you are solely responsible for your trading decisions.</p>

      <h2>Your account</h2>
      <ul>
        <li>You sign in with Google and are responsible for activity on your account.</li>
        <li>You own the data you enter. You let us store and process it only to provide the service.</li>
        <li>Don't misuse the service, attempt to access other users' data, or interfere with its operation.</li>
      </ul>

      <h2>Premium</h2>
      <ul>
        <li>Premium is a subscription billed in advance through Stripe and renews automatically until cancelled.</li>
        <li>You can cancel any time from Settings → Manage billing. You keep Premium until the end of the period you paid for. Payments already made are not refunded except where required by law.</li>
        <li>We may change prices with notice before your next billing period.</li>
      </ul>

      <h2>Availability and data</h2>
      <p>We work to keep PipLedger available and accurate, but the service and third-party data (market rates, economic calendar) are provided &quot;as is&quot; without warranties. Market data may be delayed or incomplete.</p>

      <h2>Limitation of liability</h2>
      <p>To the extent allowed by law, PipLedger is not liable for trading losses or for indirect or consequential damages arising from use of the service.</p>

      <h2>Changes and termination</h2>
      <p>We may update these terms and will show the new date above. You can stop using PipLedger and delete your account at any time. We may suspend accounts that break these terms.</p>

      <h2>Contact</h2>
      <p>{email}</p>
    </LegalPage>
  );
}
