import type { Metadata } from "next";
import { T } from "@/components/prefs";
import { Suspense } from "react";
import { io } from "next/cache";
import { getUser } from "@/lib/auth";
import { isAdmin, isPremium } from "@/lib/plan";
import { premiumPrice, stripeConfigured } from "@/lib/stripe";
import { PricingCards } from "@/components/pricing-cards";
import { openBillingPortal, startCheckout } from "./actions";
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
        <details><summary><T>{"Can I cancel any time?"}</T></summary><p><T>{"Yes. Open Settings → Manage billing to cancel. You keep Premium until the end of the period you paid for."}</T></p></details>
        <details><summary><T>{"What happens to my trades if I go back to Free?"}</T></summary><p><T>{"Nothing is deleted. Premium panels lock again, and your trades, stats and calendar stay available."}</T></p></details>
        <details><summary><T>{"How do I pay?"}</T></summary><p><T>{"Checkout is handled by Stripe. PipLedger never sees or stores your card."}</T></p></details>
        <details><summary><T>{"Is this financial advice?"}</T></summary><p><T>{"No. PipLedger is a journal and analytics tool. Trading carries a high risk of loss."}</T></p></details>
      </section>
    </main>
  );
}

const BANNERS: Record<string, string> = {
  locked: "That page is part of Premium. Upgrade to unlock it.",
  cancelled: "Checkout was cancelled. You haven't been charged.",
  "billing-not-configured": "Payments aren't set up yet. Add the Stripe keys in your hosting settings.",
};

async function Plans({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await io();
  const params = await searchParams;
  const [user, price] = await Promise.all([getUser(), premiumPrice()]);
  const premium = user ? isPremium(user) : false;
  const banner =
    params.locked ? BANNERS.locked : params.checkout === "cancelled" ? BANNERS.cancelled : params.error === "billing-not-configured" ? BANNERS["billing-not-configured"] : null;

  const signIn = (label: string, primary = false) => (
    <a href="/api/auth/google?next=/pricing" className={`pl-btn pl-btn-block ${primary ? "pl-btn-primary" : ""}`}>{<T>{label}</T>}</a>
  );

  let premiumCta;
  if (!user) premiumCta = signIn("Sign in to upgrade", true);
  else if (premium && user.stripeCustomerId)
    premiumCta = (
      <form action={openBillingPortal}><button type="submit" className="pl-btn pl-btn-block"><T>{"Manage billing"}</T></button></form>
    );
  else if (premium) premiumCta = <span className="pl-btn pl-btn-block is-static">{isAdmin(user.email) ? <T>{"Included (owner)"}</T> : <T>{"Active"}</T>}</span>;
  else
    premiumCta = (
      <form action={startCheckout}>
        <button type="submit" className="pl-btn pl-btn-primary pl-btn-block" disabled={!stripeConfigured()}><T>{"Upgrade to Premium"}</T></button>
      </form>
    );

  return (
    <>
      {banner && <div className={`pl-banner ${params.locked ? "is-cta" : ""}`}>{banner}</div>}
      <PricingCards
        price={price}
        current={user ? (premium ? "premium" : "free") : undefined}
        freeCta={user ? <span className="pl-btn pl-btn-block is-static">{premium ? <T>{"Included"}</T> : <T>{"Your plan"}</T>}</span> : signIn("Start free")}
        premiumCta={premiumCta}
      />
    </>
  );
}
