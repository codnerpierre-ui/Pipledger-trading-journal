import { connection, type NextRequest } from "next/server";
import { BY_ID, parseQuote, type Quote } from "@/lib/perf";
import { yahooChart } from "@/lib/yahoo";

/**
 * Latest price for up to 16 catalog markets: ?symbols=^GSPC,GC=F.
 * Cached for a few seconds on the CDN so every viewer shares one Yahoo call.
 */
export async function GET(request: NextRequest) {
  await connection();
  const symbols = [...new Set((request.nextUrl.searchParams.get("symbols") ?? "").split(",").map((s) => s.trim()).filter((s) => BY_ID.has(s)))].slice(0, 16);
  if (symbols.length === 0) return Response.json({ error: "No known symbols" }, { status: 400 });
  const now = Math.floor(Date.now() / 1000);
  const quotes: Record<string, Quote> = {};
  await Promise.all(
    symbols.map(async (s) => {
      try {
        // A tiny 1-minute window: the meta block carries the live price.
        const q = parseQuote(await yahooChart(s, "1m", now - 600, now + 60));
        if (q) quotes[s] = q;
      } catch (e) {
        console.error("quote", s, e);
      }
    }),
  );
  if (Object.keys(quotes).length === 0) return Response.json({ error: "Live prices are unavailable right now." }, { status: 502, headers: { "Cache-Control": "public, s-maxage=5" } });
  return Response.json({ quotes, at: now }, { headers: { "Cache-Control": "public, s-maxage=4, stale-while-revalidate=8" } });
}
