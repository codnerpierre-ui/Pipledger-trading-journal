import { connection } from "next/server";
import { parseFeed } from "@/lib/rss";
import { SQUAWK_SOURCES, toSquawk, type SquawkItem } from "@/lib/squawk";

/**
 * The live headline wire: FinancialJuice and InvestingLive, newest first.
 * Cached on the CDN for 15 seconds so the page can poll it often.
 */
export async function GET() {
  await connection();
  const results = await Promise.all(
    SQUAWK_SOURCES.map(async (s) => {
      try {
        const res = await fetch(s.url, {
          headers: { "User-Agent": "PipLedger/1.0 (+https://pipledger-trading-journal.vercel.app)", Accept: "application/rss+xml, application/xml, text/xml, */*" },
          signal: AbortSignal.timeout(5000),
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`${res.status}`);
        const items = parseFeed(await res.text(), 60).map((it) => toSquawk(s, it));
        return { id: s.id, name: s.name, home: s.home, ok: true, items };
      } catch (e) {
        console.error(`squawk source ${s.id} failed`, e);
        return { id: s.id, name: s.name, home: s.home, ok: false, items: [] as SquawkItem[] };
      }
    }),
  );
  const items = results
    .flatMap((r) => r.items)
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .slice(0, 100);
  return Response.json(
    { items, sources: results.map(({ id, name, home, ok }) => ({ id, name, home, ok })), fetchedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=60" } },
  );
}
