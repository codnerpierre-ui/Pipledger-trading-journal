import { subscriptionIdOf } from "@/lib/paypal";
import { applyPaypalSubscription, getSubscription, verifyWebhook } from "@/lib/paypal-billing";

/**
 * PayPal calls this when a subscription starts, renews, fails, is cancelled or ends.
 * The webhook is registered automatically on the first checkout.
 */
export async function POST(request: Request) {
  if (!process.env.PAYPAL_CLIENT_ID) return new Response("PayPal not configured", { status: 500 });
  const raw = await request.text();
  let event: { event_type?: string; resource?: Record<string, unknown> };
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  if (!(await verifyWebhook(request.headers, raw))) return new Response("Bad signature", { status: 400 });
  const id = subscriptionIdOf(event);
  if (!id) return Response.json({ received: true, ignored: true });
  try {
    // Re-read the subscription so the newest state wins, whatever order events arrive in.
    await applyPaypalSubscription(await getSubscription(id));
  } catch (e) {
    console.error(e);
    return new Response("Handler failed", { status: 500 });
  }
  return Response.json({ received: true });
}
