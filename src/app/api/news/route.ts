import { connection } from "next/server";
import { NEWS_SOURCES, type NewsGroup } from "@/lib/news-sources";
import { currenciesIn, parseFeed } from "@/lib/rss";

export interface NewsItem {
  id: string;
  source: string;
  sourceName: string;
  group: NewsGroup;
  title: string;
  link: string;
  date: string | null;
  summary: string;
  category: string | null;
  currencies: string[];
}

/**
 * Latest headlines from every source, merged and newest first. Each source is
 * fetched in parallel with a timeout so one slow feed can't block the rest.
 * Cached on the CDN for 3 minutes.
 */
export async function GET() {
  await connection();
  const results = await Promise.all(
    NEWS_SOURCES.map(async (s) => {
      try {
        const res = await fetch(s.url, {
          headers: { "User-Agent": "PipLedger/1.0 (+https://pipledger-trading-journal.vercel.app)", Accept: "application/rss+xml, application/xml, text/xml, */*" },
          signal: AbortSignal.timeout(6000),
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`${res.status}`);
        const items = parseFeed(await res.text(), 30).map<NewsItem>((it) => ({
          id: it.link,
          source: s.id,
          sourceName: s.name,
          group: s.group,
          title: it.title,
          link: it.link,
          date: it.date,
          summary: it.summary,
          category: it.category,
          currencies: currenciesIn(`${it.title} ${it.summary}`),
        }));
        return { id: s.id, name: s.name, ok: true, items };
      } catch (e) {
        console.error(`news source ${s.id} failed`, e);
        return { id: s.id, name: s.name, ok: false, items: [] as NewsItem[] };
      }
    }),
  );
  const seen = new Set<string>();
  const items = results
    .flatMap((r) => r.items)
    .filter((it) => (seen.has(it.link) ? false : (seen.add(it.link), true)))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .slice(0, 200);
  return Response.json(
    { items, sources: results.map(({ id, name, ok, items: list }) => ({ id, name, ok, count: list.length })), fetchedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "public, s-maxage=180, stale-while-revalidate=600" } },
  );
}
