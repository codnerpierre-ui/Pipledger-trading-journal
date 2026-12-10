import { connection, type NextRequest } from "next/server";
import { parseYahooChart } from "@/lib/live-market";
import { BY_ID, RANGES, TIMEFRAMES, alignMany, bucketCloses, defaultTf, isTf, rangeStart, timeframesFor, type Range } from "@/lib/perf";
import { yahooChart } from "@/lib/yahoo";

/**
 * Closes for up to 12 catalog markets over a range, on one time axis.
 * ?symbols=^GSPC,GC=F&range=1M&tf=15m (tf is optional). Cached briefly on the CDN (longer for daily ranges).
 */
export async function GET(request: NextRequest) {
  await connection();
  const q = request.nextUrl.searchParams;
  const range = (q.get("range") ?? "1M") as Range;
  if (!(range in RANGES)) return Response.json({ error: "Unknown range" }, { status: 400 });
  const symbols = [...new Set((q.get("symbols") ?? "").split(",").map((s) => s.trim()).filter((s) => BY_ID.has(s)))].slice(0, 12);
  if (symbols.length === 0) return Response.json({ error: "No known symbols" }, { status: 400 });
  const tfParam = q.get("tf");
  const tf = tfParam && tfParam !== "Auto" ? tfParam : defaultTf(range);
  if (!isTf(tf) || (tfParam && tf !== defaultTf(range) && !timeframesFor(range, new Date()).includes(tf))) {
    return Response.json({ error: "That timeframe isn't available for this range." }, { status: 400 });
  }
  const { interval, step } = TIMEFRAMES[tf];

  const from = rangeStart(range, new Date());
  const results = await Promise.all(
    symbols.map(async (s) => {
      try {
        return [s, parseYahooChart(await yahooChart(s, interval, from))] as const;
      } catch (e) {
        console.error("series", s, e);
        return [s, null] as const;
      }
    }),
  );
  const ok: Record<string, { t: number[]; c: number[] }> = {};
  for (const [s, v] of results) {
    if (!v) continue;
    const keep = v.t.findIndex((t) => t >= from);
    if (keep < 0) continue;
    const cut = { t: v.t.slice(keep), c: v.c.slice(keep) };
    const series = tf === "4H" ? bucketCloses(cut, step) : cut;
    if (series.t.length > 1) ok[s] = series;
  }
  if (Object.keys(ok).length === 0) return Response.json({ error: "Prices are unavailable right now." }, { status: 502 });
  const intraday = step < 86_400;
  return Response.json(
    { range, tf, ...alignMany(ok), missing: symbols.filter((s) => !ok[s]), source: "Yahoo Finance" },
    { headers: { "Cache-Control": `public, s-maxage=${intraday ? 60 : 900}, stale-while-revalidate=${intraday ? 300 : 3600}` } },
  );
}
