import { db } from "./db";
import { planForStatus } from "./plan";
import { periodEnd, stripe, type StripeSubscription } from "./stripe";

/** Save a Stripe subscription's state on the user who owns the customer. */
export async function applySubscription(sub: StripeSubscription) {
  const user = await db.user.findUnique({ where: { stripeCustomerId: sub.customer } });
  if (!user) return;
  await db.user.update({
    where: { id: user.id },
    data: {
      stripeSubscriptionId: sub.id,
      subscriptionStatus: sub.status,
      plan: planForStatus(sub.status),
      currentPeriodEnd: periodEnd(sub),
      cancelAtPeriodEnd: sub.cancel_at_period_end,
    },
  });
}

/** Pull the latest subscription for a user from Stripe (used after checkout, in case the webhook is slow). */
export async function syncSubscription(userId: string) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user?.stripeCustomerId || !process.env.STRIPE_SECRET_KEY) return;
  const list = await stripe<{ data: StripeSubscription[] }>("/subscriptions", {
    method: "GET",
    params: { customer: user.stripeCustomerId, status: "all", limit: 1 },
  });
  if (list.data[0]) await applySubscription(list.data[0]);
}

/** The user's Stripe customer id, creating the customer the first time. */
export async function ensureCustomer(user: { id: string; email: string; name: string | null; stripeCustomerId: string | null }) {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripe<{ id: string }>("/customers", {
    params: { email: user.email, name: user.name ?? undefined, metadata: { userId: user.id } },
  });
  await db.user.update({ where: { id: user.id }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}
