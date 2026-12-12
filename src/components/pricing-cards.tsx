import type { ReactNode } from "react";
import { FREE_FEATURES, PREMIUM_FEATURES } from "@/lib/plan";
import type { PriceInfo } from "@/lib/stripe";
import { T } from "./prefs";

export function formatPrice(price: PriceInfo | null) {
  if (!price) return { amount: "Premium", per: "" };
  const amount = price.amount.toLocaleString("en-US", {
    style: "currency",
    currency: price.currency,
    maximumFractionDigits: price.amount % 1 ? 2 : 0,
  });
  return { amount, per: `/ ${price.interval}` };
}

const Check = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12l5 5L20 7" />
  </svg>
);

/** Free vs Premium. The buttons are passed in so each page decides what they do. */
export function PricingCards({ price, freeCta, premiumCta, current, trial }: {
  price: PriceInfo | null;
  freeCta: ReactNode;
  premiumCta: ReactNode;
  current?: "free" | "premium" | "trial";
  /** A line under Premium's price about the free trial. */
  trial?: string;
}) {
  const p = formatPrice(price);
  return (
    <div className="pl-pricing">
      <div className="pl-plan">
        <div className="pl-plan-head">
          <span className="pl-plan-name"><T>{"Free"}</T></span>
          {current === "free" && <span className="pl-plan-current"><T>{"Current plan"}</T></span>}
        </div>
        <div className="pl-plan-price">$0<span><T>{"forever"}</T></span></div>
        <p className="pl-plan-sub"><T>{"Everything you need to journal every trade."}</T></p>
        <ul>
          {FREE_FEATURES.map((f) => (
            <li key={f}><Check /><T>{f}</T></li>
          ))}
        </ul>
        <div className="pl-plan-cta">{freeCta}</div>
      </div>
      <div className="pl-plan is-premium">
        <div className="pl-plan-head">
          <span className="pl-plan-name"><T>{"Premium"}</T></span>
          {current === "premium" ? <span className="pl-plan-current"><T>{"Current plan"}</T></span> : current === "trial" ? <span className="pl-plan-current"><T>{"Free trial"}</T></span> : <span className="pl-gate-badge"><T>{"MOST POPULAR"}</T></span>}
        </div>
        <div className="pl-plan-price">{p.amount}<span>{p.per}</span></div>
        {trial && <div className="pl-plan-trial"><T>{trial}</T></div>}
        <p className="pl-plan-sub"><T>{"Everything in Free, plus the tools that prove and protect your edge."}</T></p>
        <ul>
          {PREMIUM_FEATURES.map((f) => (
            <li key={f}><Check /><T>{f}</T></li>
          ))}
          <li><Check /><T>{"Unlimited trading accounts"}</T></li>
        </ul>
        <div className="pl-plan-cta">{premiumCta}</div>
      </div>
    </div>
  );
}
