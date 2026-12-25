import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { db } from "./db";
import { isAdmin, isPremium } from "./plan";
import { SESSION_COOKIE, SESSION_DAYS, hashToken, newToken } from "./session-token";
import { touchLastSeen } from "./checkout-events";

/** The signed-in user for this request, or null. Memoized per request. */
export const getUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({ where: { id: hashToken(token) }, include: { user: true } });
  if (!session || session.expiresAt < new Date()) return null;
  await touchLastSeen(session.user);
  // Premium the owner gave this email, if any.
  const grant = await db.premiumGrant.findUnique({ where: { email: session.user.email.toLowerCase() }, select: { expiresAt: true, kind: true } });
  const user = await refreshPaypal(session.user);
  return { ...user, grant };
});

const lastPaypalCheck = new Map<string, number>();

/**
 * Safety net if a PayPal webhook is missed: once the paid period is over by a day,
 * re-read the subscription from PayPal (at most every 10 minutes per user).
 */
async function refreshPaypal<U extends { id: string; paypalSubscriptionId: string | null; currentPeriodEnd: Date | null }>(user: U): Promise<U> {
  if (!user.paypalSubscriptionId || !user.currentPeriodEnd || !process.env.PAYPAL_CLIENT_ID) return user;
  if (user.currentPeriodEnd.getTime() > Date.now() - 86_400_000) return user;
  if ((lastPaypalCheck.get(user.id) ?? 0) > Date.now() - 600_000) return user;
  lastPaypalCheck.set(user.id, Date.now());
  try {
    const { syncPaypal } = await import("./paypal-billing");
    await syncPaypal(user.id);
    return ((await db.user.findUnique({ where: { id: user.id } })) as U | null) ?? user;
  } catch (e) {
    console.error("paypal refresh", e);
    return user;
  }
}

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getUser>>>;

/** The signed-in user, or a redirect to the login page. */
export async function requireUser(next = "/"): Promise<CurrentUser> {
  const user = await getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

/** The signed-in user if they have Premium, otherwise a redirect to pricing. */
export async function requirePremium(next = "/"): Promise<CurrentUser> {
  const user = await requireUser(next);
  if (!isPremium(user)) redirect("/pricing?locked=1");
  return user;
}

/** The signed-in owner (an ADMIN_EMAILS address); anyone else gets a 404. */
export async function requireOwner(next = "/admin"): Promise<CurrentUser> {
  const user = await requireUser(next);
  if (!isAdmin(user.email)) notFound();
  return user;
}

/** Create a session row and return the cookie token and its options. */
export async function createSession(userId: string) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.session.create({ data: { id: hashToken(token), userId, expiresAt } });
  return {
    token,
    options: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      path: "/",
      expires: expiresAt,
    },
  };
}

export async function deleteSession(token: string | undefined) {
  if (token) await db.session.deleteMany({ where: { id: hashToken(token) } });
}
