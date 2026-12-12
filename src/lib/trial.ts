import { db } from "./db";
import { postNotices } from "./notices";
import { TRIAL_DAYS, normalizeEmail } from "./grants";

/**
 * Start the 7-day Premium trial for a new account. Only once per email: an email that
 * ever had a trial or a gift doesn't get another (deleting the account and signing up
 * again doesn't restart it). When the trial ends the account is simply on Free.
 */
export async function startTrial(email: string, now = new Date()): Promise<boolean> {
  const r = await db.premiumGrant.createMany({
    data: [{ email: normalizeEmail(email), kind: "trial", expiresAt: new Date(now.getTime() + TRIAL_DAYS * 86_400_000), note: `${TRIAL_DAYS}-day free trial`, grantedBy: "signup" }],
    skipDuplicates: true,
  });
  return r.count > 0;
}

/**
 * Background job: tell traders the day before their trial ends, and once it has ended
 * (each only once), unless they already pay.
 */
export async function trialReminders(now = new Date()): Promise<{ sent: number }> {
  const day = 86_400_000;
  const trials = await db.premiumGrant.findMany({
    where: { kind: "trial", expiresAt: { gt: new Date(now.getTime() - day), lt: new Date(now.getTime() + day) } },
    select: { email: true, expiresAt: true },
  });
  if (trials.length === 0) return { sent: 0 };
  const users = await db.user.findMany({
    where: { email: { in: trials.map((t) => t.email) }, stripeSubscriptionId: null, paypalSubscriptionId: null },
    select: { id: true, email: true },
  });
  const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u.id]));
  const items = trials.flatMap((t) => {
    const userId = byEmail.get(t.email);
    if (!userId || !t.expiresAt) return [];
    const ended = t.expiresAt <= now;
    return [{
      userId,
      notice: ended
        ? { key: `trial-ended:${t.expiresAt.toISOString().slice(0, 10)}`, title: "Your free trial has ended", body: "You're on the Free plan now. Your trades are safe. Go Premium to unlock backtesting, macro, the scanner and the prop guardian again.", url: "/pricing" }
        : { key: `trial-ending:${t.expiresAt.toISOString().slice(0, 10)}`, title: "Your free trial ends tomorrow", body: "Keep backtesting, macro, the scanner and the prop guardian: go Premium before it ends.", url: "/pricing" },
    }];
  });
  return { sent: await postNotices(items) };
}
