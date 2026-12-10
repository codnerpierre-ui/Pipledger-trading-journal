import { connection, type NextRequest } from "next/server";
import { FEEDS, LIVE_PAIRS, alignSeries, parseYahooChart, yahooSymbol, type Feed, type LivePair, type Series } from "@/lib/live-market";

const HOSTS = ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];

async function chart(pair: LivePair, feed: Feed): Promise<Series> {
  const { interval, days } = FEEDS[feed];
  const now = Math.floor(Date.now() / 1000);
  const qs = `interval=${interval}&period1=${now - days * 86_400}&period2=${now + 60}&includePrePost=false`;
  let lastError: unknown;
  // query2 is a mirror; try it if query1 refuses.
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/v8/finance/chart/${encodeURIComponent(yahooSymbol(pair))}?${qs}`, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; PipLedger/1.0)", Accept: "application/json" },
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Yahoo ${pair} ${res.status}`);
      const s = parseYahooChart(await res.json());
      if (!s) throw new Error(`Yahoo ${pair}: no data`);
      return s;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

/**
 * Intraday closes for the seven USD pairs on one time axis.
 * ?feed=5m (last 4 days), 1h (3 months) or 1d (1 year). Cached briefly on the CDN
 * so every visitor shares one Yahoo request per refresh.
 */
export async function GET(request: NextRequest) {
  await connection();
  const feed = request.nextUrl.searchParams.get("feed") as Feed;
  if (!(feed in FEEDS)) return Response.json({ error: "Unknown feed" }, { status: 400 });
  try {
    const list = await Promise.all(LIVE_PAIRS.map((p) => chart(p, feed)));
    const data = alignSeries(Object.fromEntries(LIVE_PAIRS.map((p, i) => [p, list[i]])) as Record<LivePair, Series>);
    if (data.t.length < 10) throw new Error("Not enough bars");
    const s = FEEDS[feed].cacheSeconds;
    return Response.json(
      { feed, source: "Yahoo Finance", fetchedAt: new Date().toISOString(), ...data },
      { headers: { "Cache-Control": `public, s-maxage=${s}, stale-while-revalidate=${s * 6}` } },
    );
  } catch (e) {
    console.error("live market feed failed", feed, e);
    return Response.json({ error: "Live prices are unavailable right now." }, { status: 502, headers: { "Cache-Control": "public, s-maxage=5" } });
  }
}
