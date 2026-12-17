import { connection, type NextRequest } from "next/server";
import { OPTION_UNDERLYINGS, parseCboeChain, summarizeChain } from "@/lib/options";

/**
 * Options summary for one underlying from Cboe's free delayed quotes (15 minutes):
 * ?symbol=GLD&expiry=2026-12-18. Put/call ratios, max pain, busiest strikes and strikes near the price.
 */
export async function GET(request: NextRequest) {
  await connection();
  const sp = request.nextUrl.searchParams;
  const sym = (sp.get("symbol") ?? "").toUpperCase();
  const u = OPTION_UNDERLYINGS.find((x) => x.id === sym);
  if (!u) return Response.json({ error: "Pick one of the listed underlyings." }, { status: 400 });
  try {
    const res = await fetch(`https://cdn.cboe.com/api/global/delayed_quotes/options/${u.id}.json`, {
      headers: { Accept: "application/json", "User-Agent": "PipLedger/1.0 (+https://pipledger.app)" },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Cboe ${res.status}`);
    const chain = parseCboeChain(await res.json());
    if (!chain.options.length) throw new Error("Cboe: no contracts");
    const today = new Date().toISOString().slice(0, 10);
    const summary = summarizeChain(chain.options, chain.price, today, sp.get("expiry"));
    return Response.json(
      { symbol: u.id, label: u.label, price: chain.price, iv30: chain.iv30, time: chain.time, source: "Cboe delayed quotes (15 min)", ...summary },
      { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=1800" } },
    );
  } catch (e) {
    console.error("options", u.id, e);
    // The reason helps tell a blocked source from a passing outage (it holds no secrets).
    return Response.json({ error: "Options data is unavailable right now.", detail: String(e instanceof Error ? e.message : e).slice(0, 160) }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
}
