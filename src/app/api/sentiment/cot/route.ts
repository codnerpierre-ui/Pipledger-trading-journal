import { connection } from "next/server";
import { COT_MARKETS, parseCot } from "@/lib/cot";

/**
 * Last 12 weeks of CFTC Commitments of Traders for the currency futures and gold,
 * from the CFTC's public API (no key). The report comes out weekly, so cache for 6 hours.
 */
export async function GET() {
  await connection();
  const q = new URLSearchParams({
    $select: "cftc_contract_market_code,report_date_as_yyyy_mm_dd,open_interest_all,nonrept_positions_long_all,nonrept_positions_short_all,noncomm_positions_long_all,noncomm_positions_short_all",
    $where: `cftc_contract_market_code in(${COT_MARKETS.map((m) => `'${m.code}'`).join(",")})`,
    $order: "report_date_as_yyyy_mm_dd DESC",
    $limit: String(COT_MARKETS.length * 14),
  });
  try {
    const res = await fetch(`https://publicreporting.cftc.gov/resource/6dca-aqww.json?${q}`, {
      headers: { Accept: "application/json", "User-Agent": "PipLedger/1.0 (+https://pipledger-trading-journal.vercel.app)" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`CFTC ${res.status}`);
    const rows = parseCot(await res.json());
    if (rows.length === 0) throw new Error("No COT rows");
    return Response.json(
      { rows, source: "CFTC Commitments of Traders (legacy, futures only)" },
      { headers: { "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400" } },
    );
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Positioning data is unavailable right now." }, { status: 502 });
  }
}
