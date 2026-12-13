import { connection, type NextRequest } from "next/server";
import { BT_BY_ID, BT_TIMEFRAMES, aggregate, dkCode, historyOldest, intervalSeconds, isTimeframe, parseYahooOhlc, toTimeframe, type Candle } from "@/lib/backtest";
import { dkCandles, median } from "@/lib/dukascopy";
import { yahooChart } from "@/lib/yahoo";

const DAY = 86400;

/** Older stretches can need a few dozen history files. */
export const maxDuration = 60;

/**
 * Candles for the replay. ?symbol=EURUSD&tf=H1&from=<unix>&to=<unix>.
 * Intraday bars older than Yahoo keeps (about two years for 1-hour bars, weeks for minutes)
 * come from Dukascopy's history files for forex, metals, main indices, oil and BTC/ETH.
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
  const yahooOldest = now - spec.maxAgeDays * DAY;
  const oldest = historyOldest(inst.id, tf, now);
  const from = Math.max(oldest, Number(q.get("from")) || oldest);
  let to = Math.min(now, Number(q.get("to")) || now);
  if (!(to > from)) return Response.json({ candles: [], oldest });

  const code = dkCode(inst.id);
  let candles: Candle[];
  try {
    if (code && from < yahooOldest + DAY && spec.seconds < DAY) {
      const kind = spec.seconds >= 3600 ? "hour" : "min";
      to = Math.min(to, from + (kind === "hour" ? 400 : 40) * DAY);
      // A typical daily close from Yahoo for the same stretch sets the price scale of the files.
      let ref: number | null = null;
      try {
        const daily = parseYahooOhlc(await yahooChart(inst.yahoo, "1d", from - 10 * DAY, to + DAY));
        ref = median(daily.map((k) => k.c));
      } catch { /* the default scale is used */ }
      const raw = await dkCandles(code, kind, from, to, ref);
      const base = kind === "hour" ? 3600 : 60;
      candles = spec.seconds === base ? raw : aggregate(raw, spec.seconds);
    } else {
      candles = toTimeframe(parseYahooOhlc(await yahooChart(inst.yahoo, spec.interval, from, to), intervalSeconds(spec.interval)), tf);
    }
  } catch (e) {
    console.error("backtest candles", inst.id, tf, e);
    return Response.json({ error: "Prices are unavailable right now. Try again in a minute.", detail: String((e as Error)?.message ?? e).slice(0, 200) }, { status: q.get("debug") === "1" ? 200 : 502 });
  }
  const recent = to > now - 2 * DAY;
  return Response.json(
    { symbol: inst.id, tf, candles, oldest },
    { headers: { "Cache-Control": `public, s-maxage=${recent ? 300 : 86400}, stale-while-revalidate=3600` } },
  );
}
