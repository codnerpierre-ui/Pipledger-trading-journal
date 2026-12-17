/**
 * Options chains from Cboe's free delayed quotes (15 minutes), for the chart's options screener.
 * Pure helpers: reading the chain and summing it up (put/call ratios, max pain, busiest strikes).
 */

/** Underlyings with listed options that track the markets PipLedger charts. */
export const OPTION_UNDERLYINGS: { id: string; label: string; tracks: string }[] = [
  { id: "SPY", label: "S&P 500 ETF", tracks: "SPX500" },
  { id: "QQQ", label: "Nasdaq 100 ETF", tracks: "NAS100" },
  { id: "DIA", label: "Dow Jones ETF", tracks: "US30" },
  { id: "IWM", label: "Russell 2000 ETF", tracks: "US2000" },
  { id: "GLD", label: "Gold ETF", tracks: "XAUUSD" },
  { id: "SLV", label: "Silver ETF", tracks: "XAGUSD" },
  { id: "USO", label: "Oil ETF", tracks: "USOIL" },
  { id: "FXE", label: "Euro ETF", tracks: "EURUSD" },
  { id: "FXB", label: "British pound ETF", tracks: "GBPUSD" },
  { id: "FXY", label: "Japanese yen ETF", tracks: "USDJPY" },
  { id: "FXA", label: "Australian dollar ETF", tracks: "AUDUSD" },
  { id: "FXC", label: "Canadian dollar ETF", tracks: "USDCAD" },
  { id: "UUP", label: "US dollar index ETF", tracks: "DXY" },
  { id: "TLT", label: "20+ year Treasuries ETF", tracks: "" },
];

/** The underlying that tracks a chart market, if any. */
export const underlyingFor = (market: string) => OPTION_UNDERLYINGS.find((u) => u.tracks === market)?.id ?? null;

export interface OptionQuote { expiry: string; type: "C" | "P"; strike: number; oi: number; volume: number; iv: number | null; bid: number | null; ask: number | null }

/** "SPY261218C00600000" → expiry 2026-12-18, call, strike 600. */
export function parseOcc(sym: string): { expiry: string; type: "C" | "P"; strike: number } | null {
  const m = /^([A-Z.]{1,6})(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(sym.trim());
  if (!m) return null;
  return { expiry: `20${m[2]}-${m[3]}-${m[4]}`, type: m[5] as "C" | "P", strike: Number(m[6]) / 1000 };
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

/** Read Cboe's delayed-quotes JSON: the underlying's price and every contract. */
export function parseCboeChain(raw: unknown): { price: number | null; iv30: number | null; time: string | null; options: OptionQuote[] } {
  const r = (raw ?? {}) as { timestamp?: unknown; data?: Record<string, unknown> };
  const d = r.data ?? {};
  const list = Array.isArray(d.options) ? d.options : [];
  const options: OptionQuote[] = [];
  for (const o of list as Record<string, unknown>[]) {
    const occ = typeof o.option === "string" ? parseOcc(o.option) : null;
    if (!occ) continue;
    options.push({ ...occ, oi: num(o.open_interest) ?? 0, volume: num(o.volume) ?? 0, iv: num(o.iv), bid: num(o.bid), ask: num(o.ask) });
  }
  return { price: num(d.current_price) ?? num(d.close), iv30: num(d.iv30), time: typeof r.timestamp === "string" ? r.timestamp : null, options };
}

export interface ChainSummary {
  expiries: string[];
  expiry: string | null;
  pcrVolume: number | null; // put volume / call volume (all expiries)
  pcrOi: number | null; // put open interest / call open interest (all expiries)
  maxPain: number | null; // for the expiry shown
  topCalls: { strike: number; oi: number }[];
  topPuts: { strike: number; oi: number }[];
  rows: { strike: number; callOi: number; putOi: number; callVol: number; putVol: number; callIv: number | null; putIv: number | null }[]; // strikes around the price
}

const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) / 100 : null);

/** Sum up a chain for one expiry (the nearest one from `today` if none is asked). */
export function summarizeChain(options: OptionQuote[], price: number | null, today: string, expiry?: string | null, around = 8): ChainSummary {
  const expiries = [...new Set(options.map((o) => o.expiry))].filter((e) => e >= today).sort();
  const exp = expiry && expiries.includes(expiry) ? expiry : expiries[0] ?? null;
  const sum = (t: "C" | "P", k: "oi" | "volume") => options.filter((o) => o.type === t && o.expiry >= today).reduce((a, o) => a + o[k], 0);
  const chain = options.filter((o) => o.expiry === exp);
  const strikes = [...new Set(chain.map((o) => o.strike))].sort((a, b) => a - b);
  const at = (s: number, t: "C" | "P") => chain.find((o) => o.strike === s && o.type === t);
  // Max pain: the expiry price at which option holders would get the least.
  let maxPain: number | null = null;
  let best = Infinity;
  for (const s of strikes) {
    let pay = 0;
    for (const o of chain) pay += o.oi * (o.type === "C" ? Math.max(0, s - o.strike) : Math.max(0, o.strike - s));
    if (pay < best) { best = pay; maxPain = s; }
  }
  const top = (t: "C" | "P") => chain.filter((o) => o.type === t && o.oi > 0).sort((a, b) => b.oi - a.oi).slice(0, 3).map((o) => ({ strike: o.strike, oi: o.oi }));
  let near = strikes;
  if (price != null && strikes.length > around * 2) {
    const i = strikes.reduce((bi, s, j) => (Math.abs(s - price) < Math.abs(strikes[bi] - price) ? j : bi), 0);
    near = strikes.slice(Math.max(0, i - around), i + around + 1);
  }
  return {
    expiries,
    expiry: exp,
    pcrVolume: ratio(sum("P", "volume"), sum("C", "volume")),
    pcrOi: ratio(sum("P", "oi"), sum("C", "oi")),
    maxPain: chain.length ? maxPain : null,
    topCalls: top("C"),
    topPuts: top("P"),
    rows: near.map((s) => ({ strike: s, callOi: at(s, "C")?.oi ?? 0, putOi: at(s, "P")?.oi ?? 0, callVol: at(s, "C")?.volume ?? 0, putVol: at(s, "P")?.volume ?? 0, callIv: at(s, "C")?.iv ?? null, putIv: at(s, "P")?.iv ?? null })),
  };
}

/** Read a Tradier chain (one expiry): {options:{option:[{strike, option_type, open_interest, volume, greeks:{mid_iv}}]}}. */
export function parseTradierChain(raw: unknown, expiry: string): OptionQuote[] {
  const o = ((raw ?? {}) as { options?: { option?: unknown } | null }).options?.option;
  const list = Array.isArray(o) ? o : o ? [o] : [];
  const out: OptionQuote[] = [];
  for (const r of list as Record<string, unknown>[]) {
    const strike = num(r.strike);
    const type = r.option_type === "call" ? "C" : r.option_type === "put" ? "P" : null;
    if (strike == null || !type) continue;
    const g = (r.greeks ?? {}) as Record<string, unknown>;
    out.push({ expiry: typeof r.expiration_date === "string" ? r.expiration_date : expiry, type, strike, oi: num(r.open_interest) ?? 0, volume: num(r.volume) ?? 0, iv: num(g.mid_iv), bid: num(r.bid), ask: num(r.ask) });
  }
  return out;
}

/** Tradier's list of expiries: {expirations:{date:["2026-12-18", …]}}. */
export function parseTradierExpiries(raw: unknown): string[] {
  const d = ((raw ?? {}) as { expirations?: { date?: unknown } | null }).expirations?.date;
  const list = Array.isArray(d) ? d : typeof d === "string" ? [d] : [];
  return list.filter((x): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
}
