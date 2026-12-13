import { connection, type NextRequest } from "next/server";
import { parseYahooOhlc } from "@/lib/backtest";
import { dayChange, MAX_WATCHLIST, type WatchQuote } from "@/lib/alerts";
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
      const c = parseYahooOhlc(await yahooChart(inst.yahoo, "15m", now - 3 * 86400, now + 60), 900);
      if (c.length === 0) return;
      const last = c[c.length - 1];
      const day = c.filter((k) => k.t >= last.t - 86400);
      quotes[inst.id] = {
        price: last.c,
        change: dayChange(c, last.c, last.t),
        high: Math.max(...day.map((k) => k.h)),
        low: Math.min(...day.map((k) => k.l)),
        spark: day.map((k) => k.c),
        time: last.t,
      };
    } catch (e) {
      console.error("watch quote", inst.id, e);
    }
  }));
  return Response.json({ quotes, at: now }, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20" } });
}
