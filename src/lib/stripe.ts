/**
 * Stripe billing over the REST API with fetch (no SDK). Needs STRIPE_SECRET_KEY,
 * STRIPE_PRICE_ID (the Premium monthly price) and, for the webhook,
 * STRIPE_WEBHOOK_SECRET.
 */
import { createHmac } from "node:crypto";
import { safeEqual } from "./session-token";

const API = "https://api.stripe.com/v1";

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID);
}

/** Flatten nested params into Stripe's form encoding: a[b][0][c]=v. */
export function formEncode(params: Record<string, unknown>, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(params)) {
    if (v == null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => (typeof item === "object" && item !== null ? formEncode(item as Record<string, unknown>, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(item))));
    else if (typeof v === "object") formEncode(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export async function stripe<T = Record<string, unknown>>(path: string, opts: { method?: "GET" | "POST" | "DELETE"; params?: Record<string, unknown> } = {}): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  const method = opts.method ?? (opts.params ? "POST" : "GET");
  const body = opts.params && method === "POST" ? formEncode(opts.params) : undefined;
  const url = opts.params && method !== "POST" ? `${API}${path}?${formEncode(opts.params)}` : `${API}${path}`;
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body,
    cache: "no-store",
  });
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Stripe ${method} ${path} failed: ${json.error?.message ?? res.status}`);
  return json;
}

export interface StripeSubscription {
  id: string;
  status: string;
  customer: string;
  cancel_at_period_end: boolean;
  current_period_end?: number;
  items?: { data?: { current_period_end?: number }[] };
  metadata?: Record<string, string>;
}

/** Newer API versions moved current_period_end onto the subscription item. */
export function periodEnd(sub: StripeSubscription): Date | null {
  const ts = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  return ts ? new Date(ts * 1000) : null;
}

export interface PriceInfo {
  amount: number; // in major units, e.g. 19
  currency: string;
  interval: string;
}

export async function premiumPrice(): Promise<PriceInfo | null> {
  const id = process.env.STRIPE_PRICE_ID;
  if (!id || !process.env.STRIPE_SECRET_KEY) return null;
  try {
    const p = await stripe<{ unit_amount: number | null; currency: string; recurring?: { interval?: string } }>(`/prices/${id}`);
    if (p.unit_amount == null) return null;
    return { amount: p.unit_amount / 100, currency: p.currency.toUpperCase(), interval: p.recurring?.interval ?? "month" };
  } catch (e) {
    console.error(e);
    return null;
  }
}

/**
 * Verify a Stripe-Signature header (t=…,v1=…) against the raw body.
 * Rejects signatures older than `toleranceSec`.
 */
export function verifyStripeSignature(rawBody: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || sigs.length === 0 || !/^\d+$/.test(t)) return false;
  if (Math.abs(nowSec - Number(t)) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return sigs.some((s) => safeEqual(s, expected));
}
