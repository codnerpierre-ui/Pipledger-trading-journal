import { connection } from "next/server";
import { DISAGG_DATASET, TFF_DATASET, fundsQuery, parseFunds } from "@/lib/cot-funds";

async function dataset(id: string, query: string): Promise<unknown> {
  const res = await fetch(`https://publicreporting.cftc.gov/resource/${id}.json?${query}`, {
    headers: { Accept: "application/json", "User-Agent": "PipLedger/1.0 (+https://pipledger.app)" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`CFTC ${id} ${res.status}`);
  return res.json();
}

/**
 * Hedge fund positioning for the majors and gold over the last year, from the CFTC's
 * Traders in Financial Futures and Disaggregated reports. Weekly data, so cache for 6 hours.
 */
export async function GET() {
  await connection();
  const [tff, disagg] = await Promise.allSettled([dataset(TFF_DATASET, fundsQuery("tff")), dataset(DISAGG_DATASET, fundsQuery("disagg"))]);
  if (tff.status === "rejected") console.error(tff.reason);
  if (disagg.status === "rejected") console.error(disagg.reason);
  const rows = parseFunds(tff.status === "fulfilled" ? tff.value : null, disagg.status === "fulfilled" ? disagg.value : null);
  if (rows.length === 0) return Response.json({ error: "Positioning data is unavailable right now." }, { status: 502 });
  return Response.json(
    { rows, source: "CFTC Commitments of Traders: Traders in Financial Futures and Disaggregated (futures only)" },
    { headers: { "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400" } },
  );
}
