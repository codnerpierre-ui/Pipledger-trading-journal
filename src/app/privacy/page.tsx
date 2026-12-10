import type { Metadata } from "next";
import { LegalPage, contactEmail } from "@/components/legal";

export const metadata: Metadata = { title: "Privacy policy · PipLedger" };

export default function PrivacyPage() {
  const email = contactEmail();
  return (
    <LegalPage title="Privacy policy" updated="December 9, 2026">
      <p>PipLedger is a trading journal. This policy explains what we collect, why, and the choices you have.</p>

      <h2>What we collect</h2>
      <ul>
        <li><b>Google account basics.</b> When you sign in with Google we receive your name, email address and profile picture. We do not receive your Google password or access to your Gmail, Drive or other Google data.</li>
        <li><b>What you enter.</b> Trades, notes, tags, setups, checklist answers, trading accounts and profile settings you save in PipLedger.</li>
        <li><b>Billing.</b> If you buy Premium, payment is handled by Stripe. We store your Stripe customer and subscription IDs and status. We never see or store your card number.</li>
        <li><b>A sign-in cookie.</b> One cookie keeps you signed in. We do not use advertising or tracking cookies.</li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To run your journal: store your trades and show your statistics and dashboards.</li>
        <li>To know whether you have Premium.</li>
        <li>To contact you about your account or billing if needed.</li>
      </ul>
      <p>We do not sell your data, and we do not share it except with the services that run PipLedger: hosting and database (Vercel and Neon), sign-in (Google) and payments (Stripe).</p>

      <h2>Market data and widgets</h2>
      <p>The economic calendar is a TradingView widget loaded in your browser, and currency rates come from Frankfurter (European Central Bank data). Those services have their own privacy policies.</p>

      <h2>Your choices</h2>
      <ul>
        <li>You can edit or delete any trade or account at any time.</li>
        <li>You can delete your whole PipLedger account in Settings. This removes your profile, trades and accounts and cancels Premium.</li>
        <li>You can remove PipLedger's access in your Google account under Security → Third-party connections.</li>
      </ul>

      <h2>Security and retention</h2>
      <p>Data is sent over HTTPS. Sign-in sessions are stored as one-way hashes. We keep your data while your account exists and delete it when you delete your account.</p>

      <h2>Contact</h2>
      <p>Questions or requests: {email}.</p>
    </LegalPage>
  );
}
