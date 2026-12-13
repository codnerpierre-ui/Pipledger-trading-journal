import { connection, type NextRequest } from "next/server";
import { BT_TIMEFRAMES, aggregate, intervalSeconds, isTimeframe, parseYahooOhlc } from "@/lib/backtest";
import { LIVE_TF, chartInstrument, historyFrom } from "@/lib/live-chart";
import { yahooChart } from "@/lib/yahoo";

const DAY = 86400;

/**
 * Latest candles for the live chart: ?symbol=EURUSD&tf=M5[&from=<unix>][&recent=1].
 * Cached for a few seconds at the CDN, so many viewers share one fetch.
 */
export async function GET(request: NextRequest) {
  await connection();
  const q = request.nextUrl.searchParams;
  const inst = chartInstrument(q.get("symbol") ?? "");
  const tf = q.get("tf");
  if (!inst || !isTimeframe(tf)) return Response.json({ error: "Unknown market or timeframe." }, { status: 400 });
  const now = Math.floor(Date.now() / 1000);
  const asked = Number(q.get("from"));
  // ?recent=1: just the last half hour (the live chart's quick price updates).
  const recent = q.get("recent") === "1";
  const from = recent ? now - 1800 : historyFrom(tf, now, Number.isFinite(asked) && asked > 0 ? asked : null);

  let candles;
  try {
    candles = parseYahooOhlc(await yahooChart(inst.yahoo, BT_TIMEFRAMES[tf].interval, from, now + 60), intervalSeconds(BT_TIMEFRAMES[tf].interval));
  } catch (e) {
    console.error("chart candles", inst.id, tf, e);
    return Response.json({ error: "Prices are unavailable right now. Try again in a minute." }, { status: 502 });
  }
  if (recent) candles = candles.slice(-30);
  else if (tf === "H4") candles = aggregate(candles, BT_TIMEFRAMES.H4.seconds);
  else if (tf === "D1") candles = aggregate(candles, DAY);
  const s = LIVE_TF[tf].cacheSeconds;
  return Response.json(
    { symbol: inst.id, tf, candles, from },
    { headers: { "Cache-Control": `public, s-maxage=${s}, stale-while-revalidate=${s * 3}` } },
  );
}
