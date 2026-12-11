/**
 * PayPal Subscriptions over the REST API with fetch (no SDK), alongside Stripe.
 * Needs PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET and PAYPAL_PRICE (monthly, e.g. "9.99").
 * Optional: PAYPAL_CURRENCY (default USD), PAYPAL_MODE=sandbox for testing.
 * The product, the monthly plan and the webhook are created on first use.
 */

export interface PaypalSubscription {
  id: string;
  status: "APPROVAL_PENDING" | "APPROVED" | "ACTIVE" | "SUSPENDED" | "CANCELLED" | "EXPIRED" | string;
  plan_id?: string;
  custom_id?: string;
  billing_info?: {
    next_billing_time?: string;
    last_payment?: { time?: string };
  };
  links?: { href: string; rel: string }[];
}

export const paypalConfigured = () =>
  Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET && paypalPrice());

export const paypalMode = () => (process.env.PAYPAL_MODE === "sandbox" ? "sandbox" : "live");
export const paypalApi = () => (paypalMode() === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com");

/** The monthly price from PAYPAL_PRICE, e.g. { amount: 9.99, currency: "USD", interval: "month" }. */
export function paypalPrice(raw = process.env.PAYPAL_PRICE, currency = process.env.PAYPAL_CURRENCY): { amount: number; currency: string; interval: string } | null {
  const amount = Number(String(raw ?? "").replace(/[$\s]/g, ""));
  if (!Number.isFinite(amount) || amount < 1 || amount > 10_000) return null;
  const ccy = /^[A-Z]{3}$/.test((currency ?? "").toUpperCase()) ? currency!.toUpperCase() : "USD";
  return { amount: Math.round(amount * 100) / 100, currency: ccy, interval: "month" };
}

/** PayPal wants prices as strings with two decimals. */
export const priceString = (amount: number) => amount.toFixed(2);

/** One billing month after `iso`, for a cancelled subscription's paid-through date. */
export function addMonth(iso: string): Date {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 1);
  if (d.getUTCDate() < day) d.setUTCDate(0); // Jan 31 → Feb 28/29
  return d;
}

/**
 * What a PayPal subscription means for the account, in the same terms as Stripe:
 * ACTIVE → active; SUSPENDED (payment failed, PayPal retrying) → past_due;
 * CANCELLED keeps Premium until the month already paid ends; then canceled.
 */
export function paypalState(sub: PaypalSubscription, now = Date.now()): { status: string; periodEnd: Date | null; cancelAtPeriodEnd: boolean } {
  const next = sub.billing_info?.next_billing_time ? new Date(sub.billing_info.next_billing_time) : null;
  const paidThrough = sub.billing_info?.last_payment?.time ? addMonth(sub.billing_info.last_payment.time) : null;
  switch (sub.status) {
    case "ACTIVE":
      return { status: "active", periodEnd: next, cancelAtPeriodEnd: false };
    case "SUSPENDED":
      return { status: "past_due", periodEnd: next, cancelAtPeriodEnd: false };
    case "CANCELLED":
    case "EXPIRED":
      if (paidThrough && paidThrough.getTime() > now) return { status: "active", periodEnd: paidThrough, cancelAtPeriodEnd: true };
      return { status: "canceled", periodEnd: paidThrough, cancelAtPeriodEnd: false };
    default:
      return { status: "incomplete", periodEnd: null, cancelAtPeriodEnd: false };
  }
}

/** Webhook events that change a subscription, and where its id is in the event. */
export const PAYPAL_EVENTS = [
  "BILLING.SUBSCRIPTION.ACTIVATED",
  "BILLING.SUBSCRIPTION.UPDATED",
  "BILLING.SUBSCRIPTION.CANCELLED",
  "BILLING.SUBSCRIPTION.SUSPENDED",
  "BILLING.SUBSCRIPTION.EXPIRED",
  "BILLING.SUBSCRIPTION.RE-ACTIVATED",
  "BILLING.SUBSCRIPTION.PAYMENT.FAILED",
  "PAYMENT.SALE.COMPLETED",
] as const;

export function subscriptionIdOf(event: { event_type?: string; resource?: Record<string, unknown> }): string | null {
  const r = event.resource ?? {};
  const id = event.event_type?.startsWith("BILLING.SUBSCRIPTION") ? r.id : r.billing_agreement_id;
  return typeof id === "string" && /^I-[A-Z0-9]{6,40}$/.test(id) ? id : null;
}
