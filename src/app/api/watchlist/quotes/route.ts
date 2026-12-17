import { connection, type NextRequest } from "next/server";
import { parseYahooOhlc } from "@/lib/backtest";
import { changeOver, dayChange, MAX_WATCHLIST, type WatchQuote } from "@/lib/alerts";
import { chartInstrument } from "@/lib/live-chart";
import { yahooChart } from "@/lib/yahoo";

/** Price, 24-hour change, range and a sparkline for each market: ?symbols=EURUSD,XAUUSD. */
export async function GET(request: NextRequest) {
  await connection();
  const ids = [...new Set((request.nextUrl.searchParams.get("symbols") ?? "").split(","))]
    .map((s) => chartInstrument(s))
    .filter((i): i is NonNullable<typeof i> => !!i)
    .slice(0, MAX_WATCHLIST);
  if (ids.length === 0) return Response.json({ quotes: {} });
  const now = Math.floor(Date.now() / 1000);
  const quotes: Record<string, WatchQuote> = {};
  await Promise.all(ids.map(async (inst) => {
    try {
      // 5-minute candles so the change over 5 minutes, 1 hour and 4 hours is right too.
      const c = parseYahooOhlc(await yahooChart(inst.yahoo, "5m", now - 3 * 86400, now + 60), 300);
      if (c.length === 0) return;
      const last = c[c.length - 1];
      const day = c.filter((k) => k.t >= last.t - 86400);
      quotes[inst.id] = {
        price: last.c,
        change: dayChange(c, last.c, last.t),
        high: Math.max(...day.map((k) => k.h)),
        low: Math.min(...day.map((k) => k.l)),
        spark: day.filter((_, i) => i % 3 === 0 || i === day.length - 1).map((k) => k.c),
        chg: { m5: changeOver(c, last.c, last.t, 300), h1: changeOver(c, last.c, last.t, 3600), h4: changeOver(c, last.c, last.t, 4 * 3600), d1: dayChange(c, last.c, last.t) },
        time: last.t,
      };
    } catch (e) {
      console.error("watch quote", inst.id, e);
    }
  }));
  return Response.json({ quotes, at: now }, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20" } });
}
