import { connection, type NextRequest } from "next/server";
import { OPTION_UNDERLYINGS, parseCboeChain, parseTradierChain, parseTradierExpiries, summarizeChain, type OptionQuote } from "@/lib/options";

/**
 * Options summary for one underlying: ?symbol=GLD&expiry=2026-12-18. Put/call ratios, max pain,
 * busiest strikes and strikes near the price.
 *
 * Source: Tradier's market data when TRADIER_TOKEN is set (a free developer account gives
 * delayed chains; TRADIER_ENV=live uses a brokerage account's real-time data), otherwise
 * Cboe's public delayed quotes.
 */
export const maxDuration = 30;

const UA = "PipLedger/1.0 (+https://pipledger.app)";

async function tradier(token: string, path: string): Promise<unknown> {
  const host = process.env.TRADIER_ENV === "live" ? "https://api.tradier.com" : "https://sandbox.tradier.com";
  const res = await fetch(`${host}/v1/markets/${path}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "User-Agent": UA },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Tradier ${res.status}`);
  return res.json();
}

async function fromTradier(token: string, sym: string, asked: string | null, today: string) {
  const [expRaw, quoteRaw] = await Promise.all([
    tradier(token, `options/expirations?symbol=${sym}`),
    tradier(token, `quotes?symbols=${sym}`).catch(() => null),
  ]);
  const expiries = parseTradierExpiries(expRaw).filter((e) => e >= today);
  if (!expiries.length) throw new Error("Tradier: no expiries");
  const expiry = asked && expiries.includes(asked) ? asked : expiries[0];
  const options: OptionQuote[] = parseTradierChain(await tradier(token, `options/chains?symbol=${sym}&expiration=${expiry}&greeks=true`), expiry);
  if (!options.length) throw new Error("Tradier: empty chain");
  const q = ((quoteRaw ?? {}) as { quotes?: { quote?: { last?: unknown } } }).quotes?.quote;
  const price = typeof q?.last === "number" ? q.last : null;
  const summary = summarizeChain(options, price, today, expiry);
  return { price, iv30: null, time: new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC", source: process.env.TRADIER_ENV === "live" ? "Tradier market data" : "Tradier delayed market data", ...summary, expiries };
}

async function fromCboe(sym: string, asked: string | null, today: string) {
  const res = await fetch(`https://cdn.cboe.com/api/global/delayed_quotes/options/${sym}.json`, {
    headers: { Accept: "application/json", "User-Agent": UA },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Cboe ${res.status}`);
  const chain = parseCboeChain(await res.json());
  if (!chain.options.length) throw new Error("Cboe: no contracts");
  return { price: chain.price, iv30: chain.iv30, time: chain.time, source: "Cboe delayed quotes (15 min)", ...summarizeChain(chain.options, chain.price, today, asked) };
}

export async function GET(request: NextRequest) {
  await connection();
  const sp = request.nextUrl.searchParams;
  const sym = (sp.get("symbol") ?? "").toUpperCase();
  const u = OPTION_UNDERLYINGS.find((x) => x.id === sym);
  if (!u) return Response.json({ error: "Pick one of the listed underlyings." }, { status: 400 });
  const today = new Date().toISOString().slice(0, 10);
  const token = process.env.TRADIER_TOKEN;
  const fails: string[] = [];
  for (const get of [token ? () => fromTradier(token, u.id, sp.get("expiry"), today) : null, () => fromCboe(u.id, sp.get("expiry"), today)]) {
    if (!get) continue;
    try {
      const data = await get();
      return Response.json({ symbol: u.id, label: u.label, ...data }, { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=1800" } });
    } catch (e) {
      fails.push(e instanceof Error ? e.message : String(e));
    }
  }
  console.error("options", u.id, fails);
  // The reason helps tell a blocked source from a passing outage (it holds no secrets).
  return Response.json({ error: "Options data is unavailable right now.", detail: fails.join(" / ").slice(0, 200), configured: !!token }, { headers: { "Cache-Control": "no-store" } });
}
