import { connection, type NextRequest } from "next/server";
import { COT_MARKETS } from "@/lib/cot-full";
import { yahooChart } from "@/lib/yahoo";

/** Weekly closes over three years for a COT market's price line (?key=EUR). Cached 6 hours. */
export async function GET(request: NextRequest) {
  await connection();
  const m = COT_MARKETS.find((x) => x.key === request.nextUrl.searchParams.get("key"));
  if (!m) return Response.json({ error: "Unknown market." }, { status: 400 });
  const now = Math.floor(Date.now() / 1000);
  try {
    const json = (await yahooChart(m.price.symbol, "1wk", now - (3 * 365 + 21) * 86400, now)) as {
      chart?: { result?: { timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }[] };
    };
    const r = json.chart?.result?.[0];
    const ts = r?.timestamp ?? [];
    const cl = r?.indicators?.quote?.[0]?.close ?? [];
    const points = ts.flatMap((t, i) => {
      const c = cl[i];
      if (c == null || !Number.isFinite(c) || c <= 0) return [];
      return [{ t, c: m.price.invert ? 1 / c : c }];
    });
    return Response.json({ points }, { headers: { "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=86400" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Price is unavailable right now." }, { status: 502 });
  }
}
