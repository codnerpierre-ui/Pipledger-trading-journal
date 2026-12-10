import { connection } from "next/server";
import { db } from "@/lib/db";
import { matchActuals, type TimedRelease } from "@/lib/calendar-actuals";
import { dedupeSort, fromFinanceCalendar, fromForexFactory, type CalEvent } from "@/lib/econ-calendar";
import { parseFeed } from "@/lib/rss";
import { SQUAWK_SOURCES, toSquawk } from "@/lib/squawk";

const FF_WEEKS = [
  "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
  "https://nfs.faireconomy.media/ff_calendar_nextweek.json",
];

async function getJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    headers: { "User-Agent": "PipLedger/1.0 (+https://pipledger-trading-journal.vercel.app)", Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

const FJ = SQUAWK_SOURCES[0];

/** Data releases FinancialJuice has posted recently ("… Actual X (Forecast Y, Previous Z)"). */
async function recentReleases(): Promise<TimedRelease[]> {
  const res = await fetch(FJ.url, {
    headers: { "User-Agent": "PipLedger/1.0 (+https://pipledger-trading-journal.vercel.app)", Accept: "application/rss+xml, application/xml, text/xml, */*" },
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`FinancialJuice ${res.status}`);
  return parseFeed(await res.text(), 100)
    .map((it) => toSquawk(FJ, it))
    .flatMap((it) => (it.release && it.date ? [{ ...it.release, date: it.date, currencies: it.currencies }] : []));
}

/**
 * Add actual figures to Forex Factory events: match new FinancialJuice release
 * headlines, store them, then fill every event that has a stored actual.
 * Returns whether the actuals step worked.
 */
async function addActuals(events: CalEvent[]): Promise<boolean> {
  try {
    const pending = events.filter((e) => !e.actual && Date.parse(e.time) <= Date.now() + 60_000);
    const found = matchActuals(pending, await recentReleases().catch(() => []));
    if (found.size > 0) {
      await db.calendarActual.createMany({
        data: [...found].map(([eventId, v]) => ({ eventId, actual: v.actual, releasedAt: new Date(v.at) })),
        skipDuplicates: true,
      });
    }
    const stored = await db.calendarActual.findMany({ where: { eventId: { in: events.map((e) => e.id) } } });
    const byId = new Map(stored.map((s) => [s.eventId, s.actual]));
    for (const e of events) if (!e.actual && byId.has(e.id)) e.actual = byId.get(e.id) ?? null;
    return true;
  } catch (e) {
    console.error("calendar actuals failed", e);
    return false;
  }
}

/**
 * This week's and next week's economic events. Uses the Finance Calendar API when
 * FINANCE_CALENDAR_API_KEY is set (includes actual figures and is licensed for apps
 * on its Build plan), otherwise the Forex Factory weekly feed with actual figures
 * matched from FinancialJuice's public release headlines. Cached for a minute so
 * actuals appear soon after each release.
 */
export async function GET() {
  await connection();
  const key = process.env.FINANCE_CALENDAR_API_KEY;
  let events: CalEvent[] = [];
  let provider: "financecalendar" | "forexfactory" = "forexfactory";

  if (key) {
    try {
      const now = new Date();
      const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)));
      const end = new Date(monday.getTime() + 13 * 86_400_000);
      const day = (d: Date) => d.toISOString().slice(0, 10);
      const json = await getJson(
        `https://www.financecalendar.com/wp-json/fc/v1/calendar?from=${day(monday)}&to=${day(end)}&limit=500&tz=UTC`,
        { "X-API-Key": key },
      );
      events = fromFinanceCalendar(json);
      provider = "financecalendar";
    } catch (e) {
      console.error("Finance Calendar failed, falling back to Forex Factory", e);
    }
  }

  if (provider === "forexfactory") {
    const weeks = await Promise.allSettled(FF_WEEKS.map((u) => getJson(u)));
    events = weeks.flatMap((w) => (w.status === "fulfilled" ? fromForexFactory(w.value) : []));
    if (events.length === 0) return Response.json({ error: "The economic calendar is unavailable right now." }, { status: 502 });
  }
  const actuals = provider === "financecalendar" || (await addActuals(events));

  return Response.json(
    {
      provider,
      attribution: provider === "financecalendar" ? "Data: Finance Calendar (financecalendar.com)" : "Data: Forex Factory weekly calendar feed, actuals from FinancialJuice release headlines",
      hasActuals: actuals,
      events: dedupeSort(events),
    },
    { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=600" } },
  );
}
