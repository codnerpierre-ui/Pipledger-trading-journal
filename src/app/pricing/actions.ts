"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { ensureCustomer } from "@/lib/billing";
import { stripe, stripeConfigured } from "@/lib/stripe";
import { paypalConfigured } from "@/lib/paypal";
import { canSubscribe } from "@/lib/plan";
import { cancelSubscription, createSubscription, syncPaypal } from "@/lib/paypal-billing";
import { logCheckout } from "@/lib/checkout-events";

async function origin() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

/** Send the user to Stripe Checkout for the Premium subscription. */
export async function startCheckout(): Promise<void> {
  const user = await requireUser("/pricing");
  if (!stripeConfigured()) { await logCheckout(user.id, "fail", "stripe", "card payments not set up"); redirect("/pricing?error=billing-not-configured"); }
  await logCheckout(user.id, "start", "stripe");
  const base = await origin();
  const customer = await ensureCustomer(user);
  const session = await stripe<{ url: string }>("/checkout/sessions", {
    params: {
      mode: "subscription",
      customer,
      client_reference_id: user.id,
      line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
      allow_promotion_codes: true,
      subscription_data: { metadata: { userId: user.id } },
      success_url: `${base}/settings?checkout=success`,
      cancel_url: `${base}/pricing?checkout=cancelled`,
    },
  });
  redirect(session.url);
}

/** Open Stripe's billing portal to change card, see invoices or cancel. */
export async function openBillingPortal(): Promise<void> {
  const user = await requireUser("/settings");
  if (!user.stripeCustomerId) redirect("/pricing");
  const session = await stripe<{ url: string }>("/billing_portal/sessions", {
    params: { customer: user.stripeCustomerId, return_url: `${await origin()}/settings` },
  });
  redirect(session.url);
}

/** Send the user to PayPal to approve a monthly Premium subscription. */
export async function startPaypalCheckout(): Promise<void> {
  const user = await requireUser("/pricing");
  if (!paypalConfigured()) { await logCheckout(user.id, "fail", "paypal", "PayPal not set up"); redirect("/pricing?error=paypal-not-configured"); }
  // Never start a second subscription, but do let someone on the free trial subscribe (the trial
  // counts as Premium, and this used to send trial users back to Settings instead of PayPal).
  if (!canSubscribe(user)) redirect("/settings");
  await logCheckout(user.id, "start", "paypal");
  let approve: string;
  try {
    approve = await createSubscription(user, await origin());
  } catch (e) {
    console.error(e);
    await logCheckout(user.id, "fail", "paypal", (e as Error).message);
    redirect("/pricing?error=paypal-failed");
  }
  redirect(approve);
}

/** Cancel the PayPal subscription. Premium stays on until the month already paid ends. */
export async function cancelPaypal(): Promise<void> {
  const user = await requireUser("/settings");
  if (!user.paypalSubscriptionId) redirect("/settings");
  try {
    await cancelSubscription(user.paypalSubscriptionId);
    await syncPaypal(user.id);
  } catch (e) {
    console.error(e);
    redirect("/settings?paypal=cancel-failed");
  }
  redirect("/settings?paypal=cancelled");
}
