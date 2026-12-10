/** Yahoo Finance chart API (free, unofficial, no key). Server-side only. */

const HOSTS = ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];

export async function yahooChart(symbol: string, interval: string, period1: number, period2 = Math.floor(Date.now() / 1000) + 60): Promise<unknown> {
  const qs = `interval=${interval}&period1=${Math.floor(period1)}&period2=${Math.floor(period2)}&includePrePost=false`;
  let lastError: unknown;
  // query2 is a mirror; try it if query1 refuses.
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/v8/finance/chart/${encodeURIComponent(symbol)}?${qs}`, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; PipLedger/1.0)", Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Yahoo ${symbol} ${res.status}`);
      return await res.json();
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}
