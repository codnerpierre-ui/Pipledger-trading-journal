import { connection, type NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { BT_BY_ID, BT_TIMEFRAMES, historyOldest, intervalSeconds, isTimeframe, parseYahooOhlc, toTimeframe } from "@/lib/backtest";
import { brokerCandles } from "@/lib/broker-run";
import { yahooChart } from "@/lib/yahoo";

const DAY = 86400;

/**
 * Candles for the replay. ?symbol=EURUSD&tf=H1&from=<unix>&to=<unix>[&src=broker].
 * With &src=broker (the trader has linked cTrader), every timeframe and date comes from the broker,
 * so the replay matches the trader's own platform; markets the broker doesn't list, or a broker
 * hiccup on recent dates, fall back to the free feed.
 * Without it: Yahoo keeps intraday bars for a limited time (about two years for 1-hour bars, weeks
 * for minutes); older intraday stretches come from the broker, or { needsBroker: true }.
 * Past Yahoo candles don't change, so the CDN keeps them for a while (never the broker's).
 */
export async function GET(request: NextRequest) {
  await connection();
  const q = request.nextUrl.searchParams;
  const inst = BT_BY_ID.get(q.get("symbol") ?? "");
  const tf = q.get("tf");
  if (!inst || !isTimeframe(tf)) return Response.json({ error: "Unknown market or timeframe." }, { status: 400 });
  const spec = BT_TIMEFRAMES[tf];
  const now = Math.floor(Date.now() / 1000);
  const yahooOldest = historyOldest(tf, false, now);
  const asked = Number(q.get("from")) || yahooOldest;
  const to = Math.min(now, Number(q.get("to")) || now);

  // Older than the free feed keeps, or the trader asked for their broker's prices: the trader's
  // broker, never cached publicly.
  const old = asked < yahooOldest - DAY && spec.seconds < DAY;
  const wantBroker = q.get("src") === "broker";
  if (old || wantBroker) {
    const headers = { "Cache-Control": "private, no-store" };
    const from = Math.max(asked, historyOldest(tf, true, now));
    if (!(to > from)) return Response.json({ candles: [] }, { headers });
    const user = await getUser();
    try {
      const out = user ? await brokerCandles(user.id, inst.id, tf, from, to, { replay: true }) : null;
      if (out) return Response.json({ symbol: inst.id, tf, candles: out.candles.filter((k) => k.t >= from && k.t <= to), source: out.source }, { headers });
    } catch (e) {
      console.error("backtest broker candles", inst.id, tf, e);
      if (old) return Response.json({ error: "Your broker's prices are unavailable right now. Try again in a minute." }, { status: 502, headers });
    }
    // No broker: what the free feed still has (the newer end of the stretch), if any.
    if (old && to <= yahooOldest) return Response.json({ candles: [], needsBroker: true }, { headers });
  }

  const from = Math.max(yahooOldest, asked);
  if (!(to > from)) return Response.json({ candles: [] });
  let candles;
  try {
    candles = parseYahooOhlc(await yahooChart(inst.yahoo, spec.interval, from, to), intervalSeconds(spec.interval), inst.group === "Forex");
  } catch (e) {
    console.error("backtest candles", inst.id, tf, e);
    return Response.json({ error: "Prices are unavailable right now. Try again in a minute." }, { status: 502 });
  }
  // Merged bars (3m, 45m, 2h, 4h…); daily bars from Yahoo are stamped at the exchange's midnight, so UTC days.
  candles = toTimeframe(candles, tf);
  const recent = to > now - 2 * DAY;
  return Response.json(
    { symbol: inst.id, tf, candles, oldest: yahooOldest },
    { headers: { "Cache-Control": old || wantBroker ? "private, no-store" : `public, s-maxage=${recent ? 300 : 86400}, stale-while-revalidate=3600` } },
  );
}
