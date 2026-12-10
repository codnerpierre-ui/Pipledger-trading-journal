import type { Metadata } from "next";
import { LegalPage, contactEmail } from "@/components/legal";
import { T } from "@/components/prefs";

export const metadata: Metadata = { title: "Terms of service · PipLedger" };

export default function TermsPage() {
  const email = contactEmail();
  return (
    <LegalPage title="Terms of service" updated="December 9, 2026">
      <p><T>{"By using PipLedger you agree to these terms."}</T></p>

      <h2><T>{"What PipLedger is"}</T></h2>
      <p><T>{"PipLedger is a journal and analytics tool for your own trades. It is"}</T>{" "}<b><T>{"not financial advice"}</T></b><T>{", a broker, or a signal service. Statistics, grades, scores, currency strength and correlation are informational only. Trading forex, CFDs and other leveraged products carries a high risk of losing money, and you are solely responsible for your trading decisions."}</T></p>

      <h2><T>{"Your account"}</T></h2>
      <ul>
        <li><T>{"You sign in with Google and are responsible for activity on your account."}</T></li>
        <li><T>{"You own the data you enter. You let us store and process it only to provide the service."}</T></li>
        <li><T>{"Don't misuse the service, attempt to access other users' data, or interfere with its operation."}</T></li>
      </ul>

      <h2><T>{"Premium"}</T></h2>
      <ul>
        <li><T>{"Premium is a subscription billed in advance through Stripe and renews automatically until cancelled."}</T></li>
        <li><T>{"You can cancel any time from Settings → Manage billing. You keep Premium until the end of the period you paid for. Payments already made are not refunded except where required by law."}</T></li>
        <li><T>{"We may change prices with notice before your next billing period."}</T></li>
      </ul>

      <h2><T>{"Availability and data"}</T></h2>
      <p><T>{"We work to keep PipLedger available and accurate, but the service and third-party data (market rates, economic calendar) are provided \"as is\" without warranties. Market data may be delayed or incomplete."}</T></p>

      <h2><T>{"Limitation of liability"}</T></h2>
      <p><T>{"To the extent allowed by law, PipLedger is not liable for trading losses or for indirect or consequential damages arising from use of the service."}</T></p>

      <h2><T>{"Changes and termination"}</T></h2>
      <p><T>{"We may update these terms and will show the new date above. You can stop using PipLedger and delete your account at any time. We may suspend accounts that break these terms."}</T></p>

      <h2><T>{"Contact"}</T></h2>
      <p>{email}</p>
    </LegalPage>
  );
}
