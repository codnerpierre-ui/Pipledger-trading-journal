import { applySubscription } from "@/lib/billing";
import { stripe, verifyStripeSignature, type StripeSubscription } from "@/lib/stripe";

/**
 * Stripe calls this when a subscription starts, changes or ends.
 * In Stripe: Developers → Webhooks → add https://<your-site>/api/stripe/webhook with
 * checkout.session.completed and customer.subscription.created/updated/deleted.
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook secret not configured", { status: 500 });
  const raw = await request.text();
  if (!verifyStripeSignature(raw, request.headers.get("stripe-signature"), secret)) {
    return new Response("Bad signature", { status: 400 });
  }

  const event = JSON.parse(raw) as { type: string; data: { object: Record<string, unknown> } };
  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await applySubscription(event.data.object as unknown as StripeSubscription);
        break;
      case "checkout.session.completed": {
        const subId = event.data.object.subscription;
        if (typeof subId === "string") await applySubscription(await stripe<StripeSubscription>(`/subscriptions/${subId}`));
        break;
      }
    }
  } catch (e) {
    console.error(e);
    return new Response("Handler failed", { status: 500 });
  }
  return Response.json({ received: true });
}
