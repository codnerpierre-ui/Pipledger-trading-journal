// The economic calendar feed with actual figures, shared by the calendar page and the macro data.
import { db } from "@/lib/db";
import { matchActuals, matchRateDecisions, parseVsHeadline, type TimedRelease } from "@/lib/calendar-actuals";
import { dedupeSort, fromFinanceCalendar, fromForexFactory, type CalEvent } from "@/lib/econ-calendar";
import { parseFeed } from "@/lib/rss";
import { SQUAWK_SOURCES, toSquawk, type SquawkItem } from "@/lib/squawk";

const FF_WEEKS = [
  "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
  "https://nfs.faireconomy.media/ff_calendar_nextweek.json",
];

async function getJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    headers: { "User-Agent": "PipLedger/1.0 (+https://pipledger.app)", Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

/**
 * Recent headlines from FinancialJuice and InvestingLive (failures give an empty list).
 * Kept for two minutes, so the background jobs that read them share one download.
 */
let headlineCache: { at: number; items: SquawkItem[] } | null = null;
export async function recentHeadlines(): Promise<SquawkItem[]> {
  if (headlineCache && Date.now() - headlineCache.at < 120_000) return headlineCache.items;
  const items = await downloadHeadlines();
  if (items.length) headlineCache = { at: Date.now(), items };
  return items;
}

async function downloadHeadlines(): Promise<SquawkItem[]> {
  // InvestingLive's central bank feed carries the rate decision headlines.
  const feeds = [...SQUAWK_SOURCES.map((s) => ({ s, url: s.url as string })), { s: SQUAWK_SOURCES[1], url: "https://investinglive.com/feed/centralbank" }];
  const lists = await Promise.all(
    feeds.map(async ({ s, url }) => {
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": "PipLedger/1.0 (+https://pipledger.app)", Accept: "application/rss+xml, application/xml, text/xml, */*" },
          signal: AbortSignal.timeout(5000),
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`${url} ${res.status}`);
        return parseFeed(await res.text(), 100).map((it) => toSquawk(s, it));
      } catch (e) {
        console.error("calendar headlines failed", e);
        return [];
      }
    }),
  );
  return lists.flat().filter((it) => it.date);
}

/**
 * Data releases in those headlines: FinancialJuice's "… Actual X (Forecast Y, Previous Z)"
 * and InvestingLive's "… X vs Y expected".
 */
function releasesIn(items: SquawkItem[]): TimedRelease[] {
  return items.flatMap((it) => {
    const r = it.release ?? (() => {
      const v = parseVsHeadline(it.text);
      return v ? { ...v, outlook: null } : null;
    })();
    return r && it.date ? [{ ...r, date: it.date, currencies: it.currencies }] : [];
  });
}

/**
 * The Forex Factory weeks, kept for 5 minutes: the schedule rarely changes and the
 * feed limits how often it may be downloaded.
 */
let ffCache: { at: number; events: CalEvent[] } | null = null;
async function forexFactoryEvents(): Promise<CalEvent[]> {
  if (ffCache && Date.now() - ffCache.at < 5 * 60_000) return ffCache.events.map((e) => ({ ...e }));
  const weeks = await Promise.allSettled(FF_WEEKS.map((u) => getJson(u)));
  const events = weeks.flatMap((w) => (w.status === "fulfilled" ? fromForexFactory(w.value) : []));
  if (events.length > 0) ffCache = { at: Date.now(), events: events.map((e) => ({ ...e })) };
  else if (ffCache) return ffCache.events.map((e) => ({ ...e })); // keep the last good copy
  return events;
}

/**
 * Add actual figures to Forex Factory events: match new FinancialJuice and
 * InvestingLive release headlines (and rate decision headlines), store them,
 * then fill every event that has a stored actual.
 * Returns whether the actuals step worked.
 */
async function addActuals(events: CalEvent[]): Promise<boolean> {
  return (await captureInto(events)) !== null;
}

/** The matching and storing behind addActuals; returns how many new actuals were found, or null on failure. */
async function captureInto(events: CalEvent[]): Promise<number | null> {
  try {
    const pending = events.filter((e) => !e.actual && Date.parse(e.time) <= Date.now() + 60_000);
    const headlines = await recentHeadlines();
    const found = matchActuals(pending, releasesIn(headlines));
    const rest = pending.filter((e) => !found.has(e.id));
    for (const [id, v] of matchRateDecisions(rest, headlines.map((h) => ({ text: h.text, date: h.date as string })))) found.set(id, v);
    if (found.size > 0) {
      const byEvent = new Map(pending.map((e) => [e.id, e]));
      await db.calendarActual.createMany({
        data: [...found].map(([eventId, v]) => {
          const e = byEvent.get(eventId);
          return { eventId, actual: v.actual, releasedAt: new Date(v.at), currency: e?.currency ?? null, title: e?.title ?? null, previous: e?.previous ?? null };
        }),
        skipDuplicates: true,
      });
    }
    const stored = await db.calendarActual.findMany({ where: { eventId: { in: events.map((e) => e.id) } } });
    const byId = new Map(stored.map((s) => [s.eventId, s.actual]));
    for (const e of events) if (!e.actual && byId.has(e.id)) e.actual = byId.get(e.id) ?? null;
    return found.size;
  } catch (e) {
    console.error("calendar actuals failed", e);
    return null;
  }
}

let lastCapture = 0;

/**
 * Read the latest release headlines and store any new actual figures, without anyone
 * having the calendar open. The headline feeds only keep the last few hours, so this
 * runs on a schedule (/api/cron); otherwise a figure released overnight is gone by the
 * time someone looks. Does nothing if it ran in the last 30 seconds.
 */
export async function captureActuals(): Promise<{ ran: boolean; found: number; filled: number; archived?: number }> {
  if (Date.now() - lastCapture < 30_000) return { ran: false, found: 0, filled: 0 };
  lastCapture = Date.now();
  const events = await forexFactoryEvents();
  const found = await captureInto(events);
  if (found === null) throw new Error("capture failed");
  const archived = await archiveEvents(events);
  return { ran: true, found, filled: events.filter((e) => e.actual).length, archived };
}

let lastArchive = 0;
/** Keep this week's and next week's schedule (every 30 minutes), so backtests can show past calendars. */
async function archiveEvents(events: CalEvent[]): Promise<number> {
  if (Date.now() - lastArchive < 30 * 60_000 || !events.length) return 0;
  lastArchive = Date.now();
  try {
    const r = await db.calendarEvent.createMany({
      data: events.map((e) => ({ id: e.id, title: e.title, currency: e.currency, time: new Date(e.time), allDay: e.allDay, impact: e.impact, forecast: e.forecast, previous: e.previous })),
      skipDuplicates: true,
    });
    return r.count;
  } catch (e) {
    console.error("calendar archive failed", e);
    return 0;
  }
}

/**
 * Releases stored over the last months (with their event details), for the Macro page:
 * an official series that lags by a few months can still be brought up to date from them.
 */
export async function storedReleases(days = 200): Promise<{ id: string; title: string; currency: string; time: string; previous: string | null; actual: string }[]> {
  const rows = await db.calendarActual.findMany({
    where: { releasedAt: { gte: new Date(Date.now() - days * 86_400_000) }, title: { not: null }, currency: { not: null } },
    orderBy: { releasedAt: "asc" },
    take: 5000,
  });
  return rows.map((r: { eventId: string; title: string | null; currency: string | null; previous: string | null; actual: string; releasedAt: Date }) => {
    const iso = /(\d{4}-\d{2}-\d{2}T[\d:.]+Z)$/.exec(r.eventId)?.[1];
    return { id: r.eventId, title: r.title!, currency: r.currency!, time: iso ?? r.releasedAt.toISOString(), previous: r.previous, actual: r.actual };
  });
}

export interface CalendarFeed {
  provider: "financecalendar" | "forexfactory";
  attribution: string;
  hasActuals: boolean;
  events: CalEvent[];
}

/**
 * This week's and next week's economic events. Uses the Finance Calendar API when
 * FINANCE_CALENDAR_API_KEY is set (includes actual figures and is licensed for apps
 * on its Build plan), otherwise the Forex Factory weekly feed with actual figures
 * matched from FinancialJuice's public release headlines. Cached for a minute so
 * actuals appear soon after each release.
 */
export async function loadCalendar(): Promise<CalendarFeed | null> {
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
    events = await forexFactoryEvents();
    if (events.length === 0) return null;
  }
  const actuals = provider === "financecalendar" || (await addActuals(events));

  return {
    provider,
    attribution: provider === "financecalendar" ? "Data: Finance Calendar (financecalendar.com)" : "Data: Forex Factory weekly calendar feed, actuals from FinancialJuice and InvestingLive release headlines",
    hasActuals: actuals,
    events: dedupeSort(events),
  };
}
