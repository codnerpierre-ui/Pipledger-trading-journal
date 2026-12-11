/**
 * News alerts for open trades: shortly before a high impact release on either currency
 * of a trade that is still open, tell the trader. Pure selection here; sending is in
 * news-alerts-run.ts.
 */
import type { CalEvent } from "./econ-calendar";
import type { NoticeInput } from "./notices";
import { currenciesOf } from "./pretrade";
import { instrument } from "./instruments";

/** How far ahead to warn. The scheduler runs every few minutes, so one run always lands inside. */
export const NEWS_LEAD_MIN = 20;

export interface OpenTrade {
  userId: string;
  pair: string;
}

/** One notice per user and release, listing that user's open symbols it touches. */
export function newsAlerts(trades: OpenTrade[], events: CalEvent[], now: Date, leadMin = NEWS_LEAD_MIN): { userId: string; notice: NoticeInput }[] {
  const t0 = now.getTime();
  const soon = events.filter((e) => {
    if (e.allDay || e.impact !== "high") return false;
    const min = (Date.parse(e.time) - t0) / 60_000;
    return min > 0 && min <= leadMin;
  });
  if (!soon.length) return [];
  const byUser = new Map<string, Set<string>>();
  for (const t of trades) {
    const set = byUser.get(t.userId) ?? new Set<string>();
    set.add(instrument(t.pair).symbol);
    byUser.set(t.userId, set);
  }
  const out: { userId: string; notice: NoticeInput }[] = [];
  for (const e of soon) {
    const min = Math.max(1, Math.round((Date.parse(e.time) - t0) / 60_000));
    for (const [userId, symbols] of byUser) {
      const hit = [...symbols].filter((s) => currenciesOf(s).includes(e.currency)).sort();
      if (!hit.length) continue;
      out.push({
        userId,
        notice: {
          key: `news:${e.id}`,
          title: `${e.currency} ${e.title} in ${min} min`,
          body: `High impact news on your open ${hit.join(", ")} trade${hit.length > 1 ? "s" : ""}. Check your stop and size before the release.`,
          url: "/calendar",
        },
      });
    }
  }
  return out;
}
