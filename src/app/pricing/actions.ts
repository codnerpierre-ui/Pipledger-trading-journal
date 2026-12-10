"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { ensureCustomer } from "@/lib/billing";
import { stripe, stripeConfigured } from "@/lib/stripe";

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
  if (!stripeConfigured()) redirect("/pricing?error=billing-not-configured");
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
