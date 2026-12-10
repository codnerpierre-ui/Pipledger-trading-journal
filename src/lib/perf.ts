/**
 * Performance comparison: how different markets moved from the same starting
 * point (forex, currency strength, indices, yields, commodities, crypto).
 * Prices come from Yahoo Finance's chart API; everything here is pure.
 */

import { MAJORS, type Ccy } from "./market";

export type Kind = "price" | "yield";

export interface Market {
  id: string; // Yahoo symbol
  label: string;
  group: string;
  kind: Kind;
  short: string; // ticker-style name for chart tags
}

export const CATALOG: Market[] = [
  // Forex
  ...["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "NZDUSD", "USDCAD", "USDCHF", "EURJPY", "GBPJPY", "EURGBP", "AUDJPY", "EURCHF"].map((p) => ({ id: `${p}=X`, label: `${p.slice(0, 3)}/${p.slice(3)}`, short: p, group: "Forex", kind: "price" as const })),
  { id: "DX-Y.NYB", short: "DXY", label: "US Dollar Index (DXY)", group: "Forex", kind: "price" },
  // Indices
  { id: "^GSPC", short: "SPX", label: "S&P 500", group: "US indices", kind: "price" },
  { id: "^NDX", short: "NDX", label: "Nasdaq 100", group: "US indices", kind: "price" },
  { id: "^DJI", short: "DOW", label: "Dow Jones", group: "US indices", kind: "price" },
  { id: "^RUT", short: "RUT", label: "Russell 2000", group: "US indices", kind: "price" },
  { id: "^VIX", short: "VIX", label: "VIX", group: "US indices", kind: "price" },
  { id: "^GDAXI", short: "DAX", label: "DAX", group: "World indices", kind: "price" },
  { id: "^FTSE", short: "FTSE", label: "FTSE 100", group: "World indices", kind: "price" },
  { id: "^STOXX50E", short: "SX5E", label: "Euro Stoxx 50", group: "World indices", kind: "price" },
  { id: "^N225", short: "N225", label: "Nikkei 225", group: "World indices", kind: "price" },
  { id: "^HSI", short: "HSI", label: "Hang Seng", group: "World indices", kind: "price" },
  { id: "^AXJO", short: "ASX", label: "ASX 200", group: "World indices", kind: "price" },
  // US Treasury yields
  { id: "^IRX", short: "US03M", label: "US 13-week yield", group: "Yields", kind: "yield" },
  { id: "^FVX", short: "US05Y", label: "US 5-year yield", group: "Yields", kind: "yield" },
  { id: "^TNX", short: "US10Y", label: "US 10-year yield", group: "Yields", kind: "yield" },
  { id: "^TYX", short: "US30Y", label: "US 30-year yield", group: "Yields", kind: "yield" },
  // Commodities
  { id: "GC=F", short: "XAU", label: "Gold", group: "Commodities", kind: "price" },
  { id: "SI=F", short: "XAG", label: "Silver", group: "Commodities", kind: "price" },
  { id: "CL=F", short: "WTI", label: "WTI crude oil", group: "Commodities", kind: "price" },
  { id: "BZ=F", short: "BRENT", label: "Brent crude oil", group: "Commodities", kind: "price" },
  { id: "NG=F", short: "NATGAS", label: "Natural gas", group: "Commodities", kind: "price" },
  { id: "HG=F", short: "COPPER", label: "Copper", group: "Commodities", kind: "price" },
  // Crypto
  { id: "BTC-USD", short: "BTC", label: "Bitcoin", group: "Crypto", kind: "price" },
  { id: "ETH-USD", short: "ETH", label: "Ether", group: "Crypto", kind: "price" },
];

export const BY_ID = new Map(CATALOG.map((m) => [m.id, m]));

/** The USD pairs used to build the eight currency indices. */
export const INDEX_PAIRS = ["EURUSD=X", "GBPUSD=X", "AUDUSD=X", "NZDUSD=X", "USDJPY=X", "USDCAD=X", "USDCHF=X"];

export const PRESETS: { id: string; label: string; symbols: string[]; currencies?: boolean }[] = [
  { id: "ccy", label: "Currency strength", symbols: INDEX_PAIRS, currencies: true },
  { id: "fx", label: "Forex majors", symbols: ["EURUSD=X", "GBPUSD=X", "USDJPY=X", "AUDUSD=X", "NZDUSD=X", "USDCAD=X", "USDCHF=X", "DX-Y.NYB"] },
  { id: "yields", label: "US yields", symbols: ["^IRX", "^FVX", "^TNX", "^TYX"] },
  { id: "commodities", label: "Commodities", symbols: ["GC=F", "SI=F", "CL=F", "BZ=F", "NG=F", "HG=F"] },
  { id: "us", label: "US indices", symbols: ["^GSPC", "^NDX", "^DJI", "^RUT"] },
  { id: "world", label: "World indices", symbols: ["^GSPC", "^GDAXI", "^FTSE", "^STOXX50E", "^N225", "^HSI", "^AXJO"] },
  { id: "risk", label: "Risk mood", symbols: ["^GSPC", "GC=F", "USDJPY=X", "AUDJPY=X", "BTC-USD", "^VIX"] },
  { id: "crypto", label: "Crypto", symbols: ["BTC-USD", "ETH-USD", "^NDX", "GC=F"] },
];

export const RANGES = {
  "1D": { interval: "5m", days: 1.2 },
  "5D": { interval: "15m", days: 5 },
  "1M": { interval: "60m", days: 31 },
  "3M": { interval: "1d", days: 92 },
  "6M": { interval: "1d", days: 183 },
  YTD: { interval: "1d", days: 0 },
  "1Y": { interval: "1d", days: 366 },
  "5Y": { interval: "1wk", days: 1830 },
} as const;
export type Range = keyof typeof RANGES;

/**
 * Chart timeframes. `maxDays` is how far back Yahoo keeps that interval; 4H is
 * built from hourly bars.
 */
export const TIMEFRAMES = {
  "1m": { interval: "1m", step: 60, maxDays: 7 },
  "5m": { interval: "5m", step: 300, maxDays: 59 },
  "15m": { interval: "15m", step: 900, maxDays: 59 },
  "30m": { interval: "30m", step: 1800, maxDays: 59 },
  "1H": { interval: "60m", step: 3600, maxDays: 729 },
  "4H": { interval: "60m", step: 14_400, maxDays: 729 },
  "1D": { interval: "1d", step: 86_400, maxDays: 100_000 },
  "1W": { interval: "1wk", step: 604_800, maxDays: 100_000 },
} as const;
export type Tf = keyof typeof TIMEFRAMES;
export const isTf = (v: unknown): v is Tf => typeof v === "string" && v in TIMEFRAMES;

const MIN_BARS = 12;
const MAX_BARS = 9_000;

/** Length of a range in days (YTD counts from January 1st). */
export function rangeDays(range: Range, now: Date): number {
  return range === "YTD" ? Math.max(1, (now.getTime() / 1000 - rangeStart(range, now)) / 86_400) : RANGES[range].days;
}

/** Timeframes that make sense for a range: Yahoo has the history, and the chart gets 12 to 9,000 bars. */
export function timeframesFor(range: Range, now: Date): Tf[] {
  const days = rangeDays(range, now);
  return (Object.keys(TIMEFRAMES) as Tf[]).filter((tf) => {
    const { step, maxDays } = TIMEFRAMES[tf];
    const bars = (days * 86_400) / step;
    return days <= maxDays && bars >= MIN_BARS && bars <= MAX_BARS;
  });
}

/** The timeframe a range uses when none is picked. */
export function defaultTf(range: Range): Tf {
  const i = RANGES[range].interval;
  return i === "5m" ? "5m" : i === "15m" ? "15m" : i === "60m" ? "1H" : i === "1d" ? "1D" : "1W";
}

/** Keep the last close of each bucket (e.g. hourly closes into 4-hour bars, aligned to UTC midnight). */
export function bucketCloses(s: { t: number[]; c: number[] }, seconds: number): { t: number[]; c: number[] } {
  const t: number[] = [];
  const c: number[] = [];
  for (let i = 0; i < s.t.length; i++) {
    const b = Math.floor(s.t[i] / seconds) * seconds;
    if (t.length && t[t.length - 1] === b) c[c.length - 1] = s.c[i];
    else { t.push(b); c.push(s.c[i]); }
  }
  return { t, c };
}

/** Start of the range in unix seconds. YTD starts on January 1st (UTC). */
export function rangeStart(range: Range, now: Date): number {
  if (range === "YTD") return Date.UTC(now.getUTCFullYear(), 0, 1) / 1000;
  return Math.floor(now.getTime() / 1000 - RANGES[range].days * 86_400);
}

export interface Aligned {
  t: number[];
  cols: Record<string, (number | null)[]>;
}

/**
 * Put several series on one time axis. Each series is null before its first
 * price and carries its last price over gaps (weekends, holidays, other sessions).
 */
export function alignMany(series: Record<string, { t: number[]; c: number[] }>): Aligned {
  const ids = Object.keys(series);
  const t = [...new Set(ids.flatMap((id) => series[id].t))].sort((a, b) => a - b);
  const cols: Aligned["cols"] = {};
  for (const id of ids) {
    const s = series[id];
    const out: (number | null)[] = [];
    let k = 0;
    let last: number | null = null;
    for (const time of t) {
      while (k < s.t.length && s.t[k] <= time) last = s.c[k++];
      out.push(last);
    }
    cols[id] = out;
  }
  return { t, cols };
}

/**
 * Change from the first price on screen: % for prices; basis points for yields
 * (Yahoo quotes Treasury yields in percent, or ×10 on older symbols).
 */
export function performance(values: (number | null)[], kind: Kind, asPercent = false): (number | null)[] {
  const base = values.find((v) => v != null && v !== 0) ?? null;
  if (base == null) return values.map(() => null);
  const scale = base > 20 ? 10 : 100; // 42.5 means 4.25%
  return values.map((v) => {
    if (v == null) return null;
    if (kind === "yield" && !asPercent) return Math.round((v - base) * scale * 10) / 10;
    return Math.round((v / base - 1) * 100 * 1000) / 1000;
  });
}

/** Line A minus line B, point by point (for spreads like CAD vs oil). */
export function spread(a: (number | null)[], b: (number | null)[]): (number | null)[] {
  return a.map((v, i) => (v == null || b[i] == null ? null : Math.round((v - b[i]!) * 1000) / 1000));
}

/**
 * The eight currency indices (each currency against an equal-weight basket of
 * the other seven, % change from the first bar) from the seven USD pairs.
 */
export function currencyLines(a: Aligned): Record<Ccy, (number | null)[]> {
  const col = (id: string) => a.cols[id] ?? [];
  const perUsd = (i: number): Record<Ccy, number> | null => {
    const v = (id: string) => col(id)[i];
    const e = v("EURUSD=X"), g = v("GBPUSD=X"), au = v("AUDUSD=X"), nz = v("NZDUSD=X"), jp = v("USDJPY=X"), ca = v("USDCAD=X"), ch = v("USDCHF=X");
    if ([e, g, au, nz, jp, ca, ch].some((x) => x == null || x <= 0)) return null;
    return { USD: 1, EUR: 1 / e!, GBP: 1 / g!, AUD: 1 / au!, NZD: 1 / nz!, JPY: jp!, CAD: ca!, CHF: ch! };
  };
  const rows = a.t.map((_, i) => perUsd(i));
  const first = rows.find((r) => r != null) ?? null;
  const out = {} as Record<Ccy, (number | null)[]>;
  for (const c of MAJORS) {
    const others = MAJORS.filter((x) => x !== c);
    out[c] = rows.map((r) => {
      if (!r || !first) return null;
      // Price of c in each other currency = units of other per 1 c = r[x] / r[c]; compare with the first bar.
      const logSum = others.reduce((s, x) => s + Math.log((r[x] / r[c]) / (first[x] / first[c])), 0);
      return Math.round((Math.exp(logSum / others.length) - 1) * 100 * 1000) / 1000;
    });
  }
  return out;
}

/** Final value of each line, strongest first. */
export function ranking(lines: Record<string, (number | null)[]>): { id: string; last: number }[] {
  return Object.entries(lines)
    .map(([id, v]) => ({ id, last: [...v].reverse().find((x) => x != null) ?? 0 }))
    .sort((a, b) => b.last - a.last);
}

export interface Quote { price: number; time: number }

/** Latest price and its time from a Yahoo chart response's meta block. */
export function parseQuote(json: unknown): Quote | null {
  const m = (json as { chart?: { result?: { meta?: { regularMarketPrice?: unknown; regularMarketTime?: unknown } }[] } } | null)?.chart?.result?.[0]?.meta;
  const price = m?.regularMarketPrice;
  const time = m?.regularMarketTime;
  if (typeof price !== "number" || !(price > 0) || typeof time !== "number" || !Number.isFinite(time)) return null;
  return { price, time };
}

/**
 * Put live prices on the chart. A quote inside the last bar moves that bar's
 * close; a quote past it adds a new point (other markets carry their last price).
 * Quotes older than the last bar are ignored.
 */
export function applyQuotes(a: Aligned, quotes: Record<string, Quote>, step: number): Aligned {
  const n = a.t.length;
  if (n === 0) return a;
  const last = a.t[n - 1];
  const fresh = Object.entries(quotes).filter(([id, q]) => a.cols[id] && q.time >= last);
  if (fresh.length === 0) return a;
  const newest = Math.max(...fresh.map(([, q]) => q.time));
  const append = newest >= last + step;
  const t = append ? [...a.t, Math.floor(newest / step) * step] : a.t;
  const cols: Aligned["cols"] = {};
  for (const [id, col] of Object.entries(a.cols)) {
    const q = quotes[id];
    const next = append ? [...col, col[n - 1]] : [...col];
    if (q && q.time >= last) next[next.length - 1] = q.price;
    cols[id] = next;
  }
  return { t, cols };
}
