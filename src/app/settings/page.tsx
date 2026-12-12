import type { Metadata } from "next";
import { InstallCard } from "@/components/install-app";
import { PrefsPanel, T } from "@/components/prefs";
import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { requireUser } from "@/lib/auth";
import { syncSubscription } from "@/lib/billing";
import { db } from "@/lib/db";
import { isAdmin, isPremium } from "@/lib/plan";
import { daysLeft, grantActive, isTrial } from "@/lib/grants";
import { cancelPaypal, openBillingPortal, startCheckout } from "../pricing/actions";
import { syncPaypal } from "@/lib/paypal-billing";
import { paypalConfigured } from "@/lib/paypal";
import { stripeConfigured } from "@/lib/stripe";
import { PaypalButton } from "@/components/paypal-button";
import { DeleteAccount, ProfileForm } from "./forms";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Settings · PipLedger" };

export default function SettingsPage({ searchParams }: PageProps<"/settings">) {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-dash-head">
        <div>
          <div className="pl-eyebrow"><T>{"PipLedger · Settings"}</T></div>
          <h1><T>Profile & settings</T></h1>
          <p className="pl-dash-date"><T>Your profile, preferences and plan.</T></p>
        </div>
      </header>
      <Suspense fallback={<p className="pl-dash-date"><T>Loading…</T></p>}>
        <SettingsContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const date = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "—");

async function SettingsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await io();
  let user = await requireUser("/settings");
  const params = await searchParams;
  // Back from Stripe Checkout: pull the subscription now rather than waiting for the webhook.
  // Also refresh a PayPal subscription when coming back from cancelling it.
  if (params.checkout === "success" || params.paypal) {
    try {
      await syncSubscription(user.id);
      await syncPaypal(user.id);
      const fresh = await db.user.findUnique({ where: { id: user.id } });
      if (fresh) user = { ...fresh, grant: user.grant };
    } catch (e) {
      console.error(e);
    }
  }
  const premium = isPremium(user);
  const gifted = premium && !user.stripeSubscriptionId && !user.paypalSubscriptionId && !isAdmin(user.email) && grantActive(user.grant);
  const trial = gifted && isTrial(user.grant);
  const [trades, accounts] = await Promise.all([
    db.trade.count({ where: { userId: user.id } }),
    db.account.count({ where: { userId: user.id } }),
  ]);

  return (
    <>
      {params.paypal === "cancelled" && <div className="pl-banner"><T>{"Subscription cancelled. You keep Premium until the end of the month you paid for."}</T></div>}
      {params.paypal === "cancel-failed" && <div className="pl-banner"><T>{"PayPal couldn't cancel right now. Try again, or cancel in PayPal → Settings → Payments → Automatic payments."}</T></div>}
      {params.checkout === "success" && (
        <div className="pl-banner is-cta">{premium ? <T>{"Welcome to Premium! Every panel is unlocked."}</T> : <T>{"Payment received. Premium will switch on in a moment. Refresh if it doesn't."}</T>}</div>
      )}

      <div className="pl-grid pl-settings-grid">
        <section className="pl-card">
          <div className="pl-profile">
            {user.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.image} alt="" width={64} height={64} referrerPolicy="no-referrer" />
            ) : (
              <span className="pl-avatar" style={{ width: 64, height: 64, fontSize: 20 }}>{(user.name ?? user.email).slice(0, 1).toUpperCase()}</span>
            )}
            <div>
              <b>{user.displayName ?? user.name ?? <T>{"Trader"}</T>}</b>
              <em>{user.email}</em>
              <span className={`pl-pill ${premium ? "pl-up" : "pl-flat"}`}>{premium ? <T>{"Premium"}</T> : <T>{"Free plan"}</T>}</span>
            </div>
          </div>
          <dl className="pl-kv">
            <div><dt><T>{"Member since"}</T></dt><dd>{date(user.createdAt)}</dd></div>
            <div><dt><T>{"Trades logged"}</T></dt><dd>{trades}</dd></div>
            <div><dt><T>{"Accounts"}</T></dt><dd>{accounts}</dd></div>
          </dl>
          <form action="/api/auth/logout" method="post" className="pl-form-foot">
            <button type="submit" className="pl-btn"><T>{"Sign out"}</T></button>
          </form>
        </section>

        <section className="pl-card">
          <div className="pl-card-head"><div className="pl-card-title"><T>{"Plan & billing"}</T></div></div>
          {premium ? (
            <>
              <p className="pl-plan-status"><b className="pl-up"><T>{"Premium"}</T></b>{isAdmin(user.email) && !user.stripeSubscriptionId && !user.paypalSubscriptionId ? <T>{" · included for the owner"}</T> : trial ? <T>{" · free trial"}</T> : gifted ? <T>{" · gifted by PipLedger"}</T> : ""}</p>
              {gifted ? (
                <dl className="pl-kv">
                  <div><dt><T>{"Status"}</T></dt><dd>{trial ? <T>{"Free trial"}</T> : <T>{"Gift"}</T>}</dd></div>
                  <div><dt><T>{"Ends on"}</T></dt><dd>{user.grant?.expiresAt ? <>{date(user.grant.expiresAt)}{trial && user.grant ? <T>{` (${daysLeft(user.grant)} days left)`}</T> : null}</> : <T>{"No end date"}</T>}</dd></div>
                </dl>
              ) : (
                <dl className="pl-kv">
                  <div><dt><T>{"Status"}</T></dt><dd>{user.subscriptionStatus ?? <T>{"active"}</T>}</dd></div>
                  <div><dt>{user.cancelAtPeriodEnd ? <T>{"Ends on"}</T> : <T>{"Renews on"}</T>}</dt><dd>{date(user.currentPeriodEnd)}</dd></div>
                </dl>
              )}
              {trial && (
                <div className="pl-form-foot">
                  <a href="/pricing" className="pl-btn pl-btn-primary"><T>{"Keep Premium"}</T></a>
                  <span className="pl-field-hint"><T>{"When the trial ends your account moves to Free. Nothing is deleted."}</T></span>
                </div>
              )}
              {user.stripeCustomerId && (
                <form action={openBillingPortal} className="pl-form-foot">
                  <button type="submit" className="pl-btn"><T>{"Manage billing"}</T></button>
                  <span className="pl-field-hint"><T>{"Change card, download invoices or cancel."}</T></span>
                </form>
              )}
              {user.paypalSubscriptionId && !user.stripeCustomerId && (
                <div className="pl-form-foot">
                  <span className="pl-field-hint"><T>{"Paid with PayPal. Receipts and the payment method are in your PayPal account."}</T></span>
                  {!user.cancelAtPeriodEnd && (
                    <details className="pl-cancel-sub">
                      <summary><T>{"Cancel subscription"}</T></summary>
                      <p><T>{"You won't be charged again. Premium stays on until the date above."}</T></p>
                      <form action={cancelPaypal}><button type="submit" className="pl-btn pl-btn-danger"><T>{"Yes, cancel Premium"}</T></button></form>
                    </details>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <p className="pl-plan-status"><T>{"You're on the"}</T>{" "}<b><T>{"Free"}</T></b> <T>{"plan."}</T></p>
              <p className="pl-field-hint"><T>{"Premium unlocks edge proof, tilt control, behavior scores, account lens and the currency strength & correlation tools."}</T></p>
              <div className="pl-form-foot">
                {paypalConfigured() && <PaypalButton />}
                {(stripeConfigured() || !paypalConfigured()) && <form action={startCheckout}><button type="submit" className="pl-btn pl-btn-primary"><T>{"Upgrade to Premium"}</T></button></form>}
                <Link href="/pricing" className="pl-btn"><T>{"Compare plans"}</T></Link>
              </div>
            </>
          )}
        </section>
        <InstallCard />
      </div>

      <section className="pl-card pl-settings-wide">
        <div className="pl-card-head"><div className="pl-card-title"><T>Appearance & language</T></div></div>
        <p className="pl-settings-note"><T>Choose how PipLedger looks and which language it uses on this device.</T></p>
        <PrefsPanel />
      </section>

      <section className="pl-card pl-settings-wide">
        <div className="pl-card-head"><div className="pl-card-title"><T>{"Trading preferences"}</T></div></div>
        <ProfileForm
          initial={{
            displayName: user.displayName ?? "",
            riskPerTrade: user.riskPerTrade == null ? "" : String(user.riskPerTrade),
            favoriteCurrencies: user.favoriteCurrencies,
          }}
        />
      </section>

      <section className="pl-card pl-settings-wide pl-danger">
        <div className="pl-card-head"><div className="pl-card-title"><T>{"Danger zone"}</T></div></div>
        <DeleteAccount />
      </section>
    </>
  );
}
