// Runs from /api/cron: find open trades of Premium traders and warn them before high impact news.
import { db } from "./db";
import { loadCalendar } from "./calendar-feed";
import { isPremium } from "./plan";
import { NEWS_LEAD_MIN, newsAlerts } from "./news-alerts";
import { postNotices } from "./notices";

let last = 0;

export async function sendNewsAlerts(): Promise<{ ran: boolean; open: number; sent: number }> {
  if (Date.now() - last < 60_000) return { ran: false, open: 0, sent: 0 };
  last = Date.now();
  const feed = await loadCalendar();
  if (!feed) throw new Error("calendar unavailable");
  const now = new Date();
  // Skip the database work when nothing high impact is coming.
  const t0 = now.getTime();
  const coming = feed.events.some((e) => e.impact === "high" && !e.allDay && Date.parse(e.time) > t0 && Date.parse(e.time) - t0 <= NEWS_LEAD_MIN * 60_000);
  if (!coming) return { ran: true, open: 0, sent: 0 };
  const open = await db.trade.findMany({
    where: { closedAt: null, userId: { not: null }, openedAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } },
    select: { userId: true, pair: true, user: { select: { email: true, plan: true, subscriptionStatus: true } } },
    take: 5000,
  });
  if (!open.length) return { ran: true, open: 0, sent: 0 };
  const emails = [...new Set(open.map((t) => t.user?.email.toLowerCase()).filter((e): e is string => !!e))];
  const grants = await db.premiumGrant.findMany({ where: { email: { in: emails } }, select: { email: true, expiresAt: true } });
  const grantOf = new Map(grants.map((g: { email: string; expiresAt: Date | null }) => [g.email, { expiresAt: g.expiresAt }]));
  const trades = open
    .filter((t) => t.user && isPremium({ ...t.user, grant: grantOf.get(t.user.email.toLowerCase()) ?? null }))
    .map((t) => ({ userId: t.userId!, pair: t.pair }));
  const sent = await postNotices(newsAlerts(trades, feed.events, now));
  return { ran: true, open: trades.length, sent };
}
