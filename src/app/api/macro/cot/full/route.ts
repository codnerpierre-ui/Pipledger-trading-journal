import { connection } from "next/server";
import { DISAGG_DATASET, LEGACY_DATASET, TFF_DATASET, buildCot, cotQuery } from "@/lib/cot-full";

export const maxDuration = 60;

async function dataset(id: string, query: string): Promise<unknown> {
  const res = await fetch(`https://publicreporting.cftc.gov/resource/${id}.json?${query}`, {
    headers: { Accept: "application/json", "User-Agent": "PipLedger/1.0 (+https://pipledger.app)" },
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`CFTC ${id} ${res.status}`);
  return res.json();
}

/**
 * Three years of Commitments of Traders data for 15 markets (currencies, gold, silver,
 * oil, US indices, bitcoin) from the CFTC's Legacy, Financial Futures and Disaggregated
 * reports. Weekly data, cached 6 hours.
 */
export async function GET() {
  await connection();
  const since = new Date(Date.now() - (3 * 365 + 21) * 86_400_000).toISOString().slice(0, 10);
  const [legacy, tff, disagg] = await Promise.allSettled([
    dataset(LEGACY_DATASET, cotQuery("legacy", since)),
    dataset(TFF_DATASET, cotQuery("tff", since)),
    dataset(DISAGG_DATASET, cotQuery("disagg", since)),
  ]);
  for (const r of [legacy, tff, disagg]) if (r.status === "rejected") console.error(r.reason);
  const v = (r: PromiseSettledResult<unknown>) => (r.status === "fulfilled" ? r.value : null);
  const markets = buildCot(v(legacy), v(tff), v(disagg));
  if (markets.length === 0) return Response.json({ error: "COT data is unavailable right now." }, { status: 502 });
  return Response.json(
    { markets, source: "CFTC Commitments of Traders (Legacy, Traders in Financial Futures, Disaggregated; futures only)" },
    { headers: { "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400" } },
  );
}
