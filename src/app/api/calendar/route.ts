import { connection } from "next/server";
import { dedupeSort, fromFinanceCalendar, fromForexFactory, type CalEvent } from "@/lib/econ-calendar";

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

/**
 * This week's and next week's economic events. Uses the Finance Calendar API when
 * FINANCE_CALENDAR_API_KEY is set (includes actual figures and is licensed for apps
 * on its Build plan), otherwise the Forex Factory weekly feed. Cached for 10 minutes.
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

  return Response.json(
    {
      provider,
      attribution: provider === "financecalendar" ? "Data: Finance Calendar (financecalendar.com)" : "Data: Forex Factory weekly calendar feed",
      hasActuals: provider === "financecalendar",
      events: dedupeSort(events),
    },
    { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=1800" } },
  );
}
