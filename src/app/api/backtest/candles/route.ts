import { connection, type NextRequest } from "next/server";
import { BT_BY_ID, BT_TIMEFRAMES, aggregate, intervalSeconds, isTimeframe, parseYahooOhlc } from "@/lib/backtest";
import { yahooChart } from "@/lib/yahoo";

const DAY = 86400;

/**
 * Candles for the replay. ?symbol=EURUSD&tf=H1&from=<unix>&to=<unix>.
 * Past candles don't change, so the CDN keeps them for a while.
 */
export async function GET(request: NextRequest) {
  await connection();
  const q = request.nextUrl.searchParams;
  const inst = BT_BY_ID.get(q.get("symbol") ?? "");
  const tf = q.get("tf");
  if (!inst || !isTimeframe(tf)) return Response.json({ error: "Unknown market or timeframe." }, { status: 400 });
  const spec = BT_TIMEFRAMES[tf];
  const now = Math.floor(Date.now() / 1000);
  const oldest = now - spec.maxAgeDays * DAY;
  const from = Math.max(oldest, Number(q.get("from")) || oldest);
  const to = Math.min(now, Number(q.get("to")) || now);
  if (!(to > from)) return Response.json({ candles: [] });

  let candles;
  try {
    candles = parseYahooOhlc(await yahooChart(inst.yahoo, spec.interval, from, to), intervalSeconds(spec.interval));
  } catch (e) {
    console.error("backtest candles", inst.id, tf, e);
    return Response.json({ error: "Prices are unavailable right now. Try again in a minute." }, { status: 502 });
  }
  if (tf === "H4") candles = aggregate(candles, spec.seconds);
  // Daily bars from Yahoo are stamped at the exchange's midnight; use UTC days.
  if (tf === "D1") candles = aggregate(candles, DAY);
  const recent = to > now - 2 * DAY;
  return Response.json(
    { symbol: inst.id, tf, candles, oldest },
    { headers: { "Cache-Control": `public, s-maxage=${recent ? 300 : 86400}, stale-while-revalidate=3600` } },
  );
}
