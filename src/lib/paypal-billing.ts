// Server side of PayPal Subscriptions: API calls, one-time setup and saving the subscription on the user.
import { db } from "./db";
import { planForStatus } from "./plan";
import { PAYPAL_EVENTS, paypalApi, paypalMode, paypalPrice, paypalState, priceString, type PaypalSubscription } from "./paypal";

let token: { value: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.expires > Date.now() + 60_000) return token.value;
  const basic = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString("base64");
  const res = await fetch(`${paypalApi()}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`PayPal auth ${res.status}: check PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET (and PAYPAL_MODE)`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: j.access_token, expires: Date.now() + j.expires_in * 1000 };
  return token.value;
}

/** Call the PayPal REST API. */
export async function paypal<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${paypalApi()}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!res.ok) throw new Error(`PayPal ${path} ${res.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

async function setting(key: string) {
  return (await db.appSetting.findUnique({ where: { key } }))?.value ?? null;
}
async function saveSetting(key: string, value: string) {
  await db.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** The monthly plan for the current price, created once (a new price makes a new plan). */
export async function ensurePlan(): Promise<string> {
  const price = paypalPrice();
  if (!price) throw new Error("PAYPAL_PRICE is not set");
  const key = `paypal-plan:${paypalMode()}:${price.currency}:${priceString(price.amount)}`;
  const saved = await setting(key);
  if (saved) return saved;
  const productKey = `paypal-product:${paypalMode()}`;
  let product = await setting(productKey);
  if (!product) {
    const p = await paypal<{ id: string }>("/v1/catalogs/products", {
      body: { name: "PipLedger Premium", description: "PipLedger trading journal: Premium plan", type: "SERVICE", category: "SOFTWARE" },
    });
    product = p.id;
    await saveSetting(productKey, product);
  }
  const plan = await paypal<{ id: string }>("/v1/billing/plans", {
    body: {
      product_id: product,
      name: `PipLedger Premium (${priceString(price.amount)} ${price.currency}/month)`,
      status: "ACTIVE",
      billing_cycles: [{
        frequency: { interval_unit: "MONTH", interval_count: 1 },
        tenure_type: "REGULAR",
        sequence: 1,
        total_cycles: 0,
        pricing_scheme: { fixed_price: { value: priceString(price.amount), currency_code: price.currency } },
      }],
      payment_preferences: { auto_bill_outstanding: true, payment_failure_threshold: 2 },
    },
  });
  await saveSetting(key, plan.id);
  return plan.id;
}

/** The webhook PayPal calls at /api/paypal/webhook, created once per site address. */
export async function ensureWebhook(base: string): Promise<string | null> {
  const url = `${base}/api/paypal/webhook`;
  const key = `paypal-webhook:${paypalMode()}:${url}`;
  const saved = await setting(key);
  if (saved) return saved;
  try {
    const list = await paypal<{ webhooks: { id: string; url: string }[] }>("/v1/notifications/webhooks");
    let id = list.webhooks?.find((w) => w.url === url)?.id;
    if (!id) id = (await paypal<{ id: string }>("/v1/notifications/webhooks", { body: { url, event_types: PAYPAL_EVENTS.map((name) => ({ name })) } })).id;
    await saveSetting(key, id);
    return id;
  } catch (e) {
    // Checkout still works without it: Premium is switched on when the trader comes back.
    console.error("paypal webhook", e);
    return null;
  }
}

/** Every webhook id we've registered, for checking signatures. */
export async function webhookIds(): Promise<string[]> {
  const rows = await db.appSetting.findMany({ where: { key: { startsWith: `paypal-webhook:${paypalMode()}:` } } });
  const ids: string[] = rows.map((r: { value: string }) => r.value);
  if (process.env.PAYPAL_WEBHOOK_ID) ids.unshift(process.env.PAYPAL_WEBHOOK_ID);
  return [...new Set(ids)];
}

/**
 * Ask PayPal whether a webhook call really came from it. The event goes back byte for byte
 * (`raw`), because re-serialized JSON can fail PayPal's check.
 */
export async function verifyWebhook(headers: Headers, raw: string): Promise<boolean> {
  const h = (n: string) => headers.get(n) ?? "";
  for (const webhookId of await webhookIds()) {
    try {
      const fields = JSON.stringify({
        auth_algo: h("paypal-auth-algo"),
        cert_url: h("paypal-cert-url"),
        transmission_id: h("paypal-transmission-id"),
        transmission_sig: h("paypal-transmission-sig"),
        transmission_time: h("paypal-transmission-time"),
        webhook_id: webhookId,
      });
      const res = await fetch(`${paypalApi()}/v1/notifications/verify-webhook-signature`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
        body: `${fields.slice(0, -1)},"webhook_event":${raw}}`,
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
      if (res.ok && ((await res.json()) as { verification_status?: string }).verification_status === "SUCCESS") return true;
    } catch (e) {
      console.error("paypal verify", e);
    }
  }
  return false;
}

/** Start a subscription for this user; returns the PayPal page where they approve it. */
export async function createSubscription(user: { id: string }, base: string): Promise<string> {
  const plan = await ensurePlan();
  await ensureWebhook(base);
  const sub = await paypal<PaypalSubscription>("/v1/billing/subscriptions", {
    body: {
      plan_id: plan,
      custom_id: user.id,
      application_context: {
        brand_name: "PipLedger",
        user_action: "SUBSCRIBE_NOW",
        shipping_preference: "NO_SHIPPING",
        return_url: `${base}/api/paypal/return`,
        cancel_url: `${base}/pricing?checkout=cancelled`,
      },
    },
  });
  const approve = sub.links?.find((l) => l.rel === "approve")?.href;
  if (!approve) throw new Error("PayPal didn't return an approval link");
  return approve;
}

export const getSubscription = (id: string) => paypal<PaypalSubscription>(`/v1/billing/subscriptions/${encodeURIComponent(id)}`);

/** Save a PayPal subscription's state on the user it was made for (custom_id). */
export async function applyPaypalSubscription(sub: PaypalSubscription, expectUserId?: string): Promise<boolean> {
  const userId = sub.custom_id;
  if (!userId || (expectUserId && userId !== expectUserId)) return false;
  const s = paypalState(sub);
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, paypalSubscriptionId: true, subscriptionStatus: true } });
  if (!user) return false;
  // Don't let an old, finished subscription overwrite a newer one.
  if (user.paypalSubscriptionId && user.paypalSubscriptionId !== sub.id && sub.status !== "ACTIVE") return false;
  await db.user.update({
    where: { id: user.id },
    data: {
      paypalSubscriptionId: sub.id,
      subscriptionStatus: s.status,
      plan: planForStatus(s.status),
      currentPeriodEnd: s.periodEnd,
      cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    },
  });
  return true;
}

/** Re-read the user's PayPal subscription (after checkout, on the settings page). */
export async function syncPaypal(userId: string): Promise<void> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { paypalSubscriptionId: true } });
  if (!user?.paypalSubscriptionId || !process.env.PAYPAL_CLIENT_ID) return;
  await applyPaypalSubscription(await getSubscription(user.paypalSubscriptionId), userId);
}

export async function cancelSubscription(id: string): Promise<void> {
  await paypal(`/v1/billing/subscriptions/${encodeURIComponent(id)}/cancel`, { body: { reason: "Cancelled from PipLedger settings" } });
}
