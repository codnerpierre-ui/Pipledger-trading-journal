import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { getUser } from "@/lib/auth";
import { isAdmin, isPremium } from "@/lib/plan";
import { TRIAL_DAYS, daysLeft, grantActive, isTrial } from "@/lib/grants";
import { premiumPrice, stripeConfigured } from "@/lib/stripe";
import { PricingCards } from "@/components/pricing-cards";
import { paypalConfigured, paypalPrice } from "@/lib/paypal";
import { PaypalButton } from "@/components/paypal-button";
import { openBillingPortal, startCheckout } from "./actions";
import { logCheckout } from "@/lib/checkout-events";
import "@/components/dashboard/dashboard.css";

export const metadata: Metadata = { title: "Pricing · PipLedger" };

export default function PricingPage({ searchParams }: PageProps<"/pricing">) {
  return (
    <main className="pl-dash pl-page">
      <header className="pl-landing-head pl-pricing-head">
        <div className="pl-eyebrow"><T>{"PipLedger · Pricing"}</T></div>
        <h1><T>Trade with evidence</T></h1>
        <p><T>{"Journal for free. Go Premium to grade your setups, control tilt and read currency strength before you enter."}</T></p>
      </header>
      <Suspense fallback={null}>
        <Plans searchParams={searchParams} />
      </Suspense>
      <section className="pl-faq">
        <details><summary><T>{"How does the free trial work?"}</T></summary><p><T>{"Every new account gets 7 days of Premium, no card needed. When the trial ends you're on the Free plan automatically and nothing is deleted. Subscribe any time to keep Premium."}</T></p></details>
        <details><summary><T>{"Can I cancel any time?"}</T></summary><p><T>{"Yes. Cancel from Settings → Plan & billing. You keep Premium until the end of the period you paid for."}</T></p></details>
        <details><summary><T>{"What happens to my trades if I go back to Free?"}</T></summary><p><T>{"Nothing is deleted. Premium panels lock again, and your trades, stats and calendar stay available."}</T></p></details>
        <details><summary><T>{"How do I pay?"}</T></summary><p><T>{"Pay with PayPal, using your PayPal balance or any card through PayPal. PipLedger never sees or stores your card."}</T></p></details>
        <details><summary><T>{"Is this financial advice?"}</T></summary><p><T>{"No. PipLedger is a journal and analytics tool. Trading carries a high risk of loss."}</T></p></details>
      </section>
    </main>
  );
}

const BANNERS: Record<string, string> = {
  locked: "That page is part of Premium. Upgrade to unlock it.",
  cancelled: "Checkout was cancelled. You haven't been charged.",
  "billing-not-configured": "Payments aren't set up yet. Add the Stripe keys in your hosting settings.",
  "paypal-not-configured": "PayPal isn't set up yet. Add PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET and PAYPAL_PRICE in your hosting settings.",
  "paypal-failed": "PayPal couldn't start the subscription. Please try again in a minute.",
};

async function Plans({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await io();
  const params = await searchParams;
  const [user, stripePrice] = await Promise.all([getUser(), premiumPrice()]);
  const paypal = paypalConfigured();
  const price = stripePrice ?? paypalPrice();
  const premium = user ? isPremium(user) : false;
  // For the owner's "why haven't they paid" report.
  if (user && !isAdmin(user.email)) {
    if (params.checkout === "cancelled") await logCheckout(user.id, "cancel");
    else if (!premium || isTrial(user.grant)) await logCheckout(user.id, "pricing");
  }
  const banner =
    params.locked ? BANNERS.locked : params.checkout === "cancelled" ? BANNERS.cancelled : typeof params.error === "string" && BANNERS[params.error] ? BANNERS[params.error] : null;

  // On the free trial and not paying yet: still offer to buy, and say how long is left.
  const onTrial = !!user && isTrial(user.grant) && grantActive(user.grant) && !user.stripeSubscriptionId && !user.paypalSubscriptionId;
  const trialLeft = onTrial && user?.grant ? daysLeft(user.grant) : null;

  const signIn = (label: string, primary = false) => (
    <a href="/api/auth/google?next=/pricing" className={`pl-btn pl-btn-block ${primary ? "pl-btn-primary" : ""}`}>{<T>{label}</T>}</a>
  );

  let premiumCta;
  if (!user) premiumCta = signIn(`Start your ${TRIAL_DAYS}-day free trial`, true);
  else if (premium && user.stripeCustomerId)
    premiumCta = (
      <form action={openBillingPortal}><button type="submit" className="pl-btn pl-btn-block"><T>{"Manage billing"}</T></button></form>
    );
  else if (premium && user.paypalSubscriptionId)
    premiumCta = <a href="/settings" className="pl-btn pl-btn-block"><T>{"Manage subscription"}</T></a>;
  else if (premium && !onTrial) premiumCta = <span className="pl-btn pl-btn-block is-static">{isAdmin(user.email) ? <T>{"Included (owner)"}</T> : <T>{"Active"}</T>}</span>;
  else
    premiumCta = (
      <div className="pl-pay-options">
        {paypal && <PaypalButton />}
        {(stripeConfigured() || !paypal) && (
          <form action={startCheckout}>
            <button type="submit" className={`pl-btn pl-btn-block ${paypal ? "" : "pl-btn-primary"}`} disabled={!stripeConfigured()}><T>{paypal ? "Pay with card" : "Upgrade to Premium"}</T></button>
          </form>
        )}
      </div>
    );

  return (
    <>
      {banner && <div className={`pl-banner ${params.locked ? "is-cta" : ""}`}>{banner}</div>}
      {onTrial && (
        <div className="pl-banner is-cta">
          <T>{`You're on the free trial: ${trialLeft} days of Premium left.`}</T>{" "}
          <T>{"Subscribe below to keep every panel when it ends. Otherwise your account moves to Free, and nothing is deleted."}</T>
        </div>
      )}
      <PricingCards
        price={price}
        trial={!user || onTrial ? `${TRIAL_DAYS} days free for new accounts · no card needed` : undefined}
        current={user ? (onTrial ? "trial" : premium ? "premium" : "free") : undefined}
        freeCta={user ? <span className="pl-btn pl-btn-block is-static">{onTrial ? <T>{"After your trial"}</T> : premium ? <T>{"Included"}</T> : <T>{"Your plan"}</T>}</span> : signIn("Start free")}
        premiumCta={premiumCta}
      />
    </>
  );
}

