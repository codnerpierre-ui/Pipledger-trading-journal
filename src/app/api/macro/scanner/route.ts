import { connection } from "next/server";
import { parseYahooOhlc } from "@/lib/backtest";
import { SCAN_PAIRS, scanPair, type PairScan } from "@/lib/momentum";
import { yahooChart } from "@/lib/yahoo";

const DAY = 86400;

/**
 * Momentum scanner for the 28 major pairs: trend state on H1, H4 and D1 from 90 days
 * of hourly candles (one Yahoo request per pair). Cached 10 minutes at the CDN, so
 * every visitor shares one scan.
 */
export async function GET() {
  await connection();
  const now = Math.floor(Date.now() / 1000);
  const from = now - 90 * DAY;
  const out: PairScan[] = [];
  const failed: string[] = [];
  // A few at a time, to be gentle with the price source.
  for (let i = 0; i < SCAN_PAIRS.length; i += 7) {
    const batch = SCAN_PAIRS.slice(i, i + 7);
    const res = await Promise.allSettled(batch.map(async (id) => scanPair(id, parseYahooOhlc(await yahooChart(`${id}=X`, "60m", from, now + 60), 3600))));
    res.forEach((r, j) => {
      if (r.status === "fulfilled" && r.value) out.push(r.value);
      else failed.push(batch[j]);
    });
  }
  if (failed.length) console.error("scanner failed for", failed.join(","));
  if (out.length === 0) return Response.json({ error: "Prices are unavailable right now. Try again in a few minutes." }, { status: 502 });
  return Response.json(
    { pairs: out, failed, at: new Date().toISOString() },
    { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=1800" } },
  );
}
