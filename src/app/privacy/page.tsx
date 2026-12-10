import type { Metadata } from "next";
import { LegalPage, contactEmail } from "@/components/legal";
import { T } from "@/components/prefs";

export const metadata: Metadata = { title: "Privacy policy · PipLedger" };

export default function PrivacyPage() {
  const email = contactEmail();
  return (
    <LegalPage title="Privacy policy" updated="December 9, 2026">
      <p><T>{"PipLedger is a trading journal. This policy explains what we collect, why, and the choices you have."}</T></p>

      <h2><T>{"What we collect"}</T></h2>
      <ul>
        <li><b><T>{"Google account basics."}</T></b> <T>{"When you sign in with Google we receive your name, email address and profile picture. We do not receive your Google password or access to your Gmail, Drive or other Google data."}</T></li>
        <li><b><T>{"What you enter."}</T></b> <T>{"Trades, notes, tags, setups, checklist answers, trading accounts and profile settings you save in PipLedger."}</T></li>
        <li><b><T>{"Billing."}</T></b> <T>{"If you buy Premium, payment is handled by Stripe. We store your Stripe customer and subscription IDs and status. We never see or store your card number."}</T></li>
        <li><b><T>{"A sign-in cookie."}</T></b> <T>{"One cookie keeps you signed in. We do not use advertising or tracking cookies."}</T></li>
      </ul>

      <h2><T>{"How we use it"}</T></h2>
      <ul>
        <li><T>{"To run your journal: store your trades and show your statistics and dashboards."}</T></li>
        <li><T>{"To know whether you have Premium."}</T></li>
        <li><T>{"To contact you about your account or billing if needed."}</T></li>
      </ul>
      <p><T>{"We do not sell your data, and we do not share it except with the services that run PipLedger: hosting and database (Vercel and Neon), sign-in (Google) and payments (Stripe)."}</T></p>

      <h2><T>{"Market data and widgets"}</T></h2>
      <p><T>{"The economic calendar is a TradingView widget loaded in your browser, and currency rates come from Frankfurter (European Central Bank data). Those services have their own privacy policies."}</T></p>

      <h2><T>{"Your choices"}</T></h2>
      <ul>
        <li><T>{"You can edit or delete any trade or account at any time."}</T></li>
        <li><T>{"You can delete your whole PipLedger account in Settings. This removes your profile, trades and accounts and cancels Premium."}</T></li>
        <li><T>{"You can remove PipLedger's access in your Google account under Security → Third-party connections."}</T></li>
      </ul>

      <h2><T>{"Security and retention"}</T></h2>
      <p><T>{"Data is sent over HTTPS. Sign-in sessions are stored as one-way hashes. We keep your data while your account exists and delete it when you delete your account."}</T></p>

      <h2><T>{"Contact"}</T></h2>
      <p><T>{"Questions or requests:"}</T>{" "}{email}.</p>
    </LegalPage>
  );
}
