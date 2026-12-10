import { connection, type NextRequest } from "next/server";
import { parseYahooChart } from "@/lib/live-market";
import { BY_ID, RANGES, alignMany, rangeStart, type Range } from "@/lib/perf";
import { yahooChart } from "@/lib/yahoo";

/**
 * Closes for up to 12 catalog markets over a range, on one time axis.
 * ?symbols=^GSPC,GC=F&range=1M. Cached briefly on the CDN (longer for daily ranges).
 */
export async function GET(request: NextRequest) {
  await connection();
  const q = request.nextUrl.searchParams;
  const range = (q.get("range") ?? "1M") as Range;
  if (!(range in RANGES)) return Response.json({ error: "Unknown range" }, { status: 400 });
  const symbols = [...new Set((q.get("symbols") ?? "").split(",").map((s) => s.trim()).filter((s) => BY_ID.has(s)))].slice(0, 12);
  if (symbols.length === 0) return Response.json({ error: "No known symbols" }, { status: 400 });

  const from = rangeStart(range, new Date());
  const results = await Promise.all(
    symbols.map(async (s) => {
      try {
        return [s, parseYahooChart(await yahooChart(s, RANGES[range].interval, from))] as const;
      } catch (e) {
        console.error("series", s, e);
        return [s, null] as const;
      }
    }),
  );
  const ok = Object.fromEntries(results.filter(([, v]) => v && v.t.length > 1).map(([s, v]) => [s, { t: v!.t.filter((t) => t >= from), c: v!.c.slice(v!.t.length - v!.t.filter((t) => t >= from).length) }]));
  if (Object.keys(ok).length === 0) return Response.json({ error: "Prices are unavailable right now." }, { status: 502 });
  const intraday = RANGES[range].interval !== "1d" && RANGES[range].interval !== "1wk";
  return Response.json(
    { range, ...alignMany(ok), missing: symbols.filter((s) => !ok[s]), source: "Yahoo Finance" },
    { headers: { "Cache-Control": `public, s-maxage=${intraday ? 60 : 900}, stale-while-revalidate=${intraday ? 300 : 3600}` } },
  );
}
