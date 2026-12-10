/**
 * Intraday prices for the Markets page, from Yahoo Finance's chart API (free,
 * unofficial, may lag a little). Seven USD pairs are enough to price every
 * major cross; they're turned into the same RateDay bars the daily tools use,
 * so strength, index and correlation work on any timeframe.
 */

import { MAJORS, type Ccy, type RateDay } from "./market";

/** The USD pairs we download; every other pair is computed from these. */
export const LIVE_PAIRS = ["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDJPY", "USDCAD", "USDCHF"] as const;
export type LivePair = (typeof LIVE_PAIRS)[number];

export const yahooSymbol = (pair: LivePair) => `${pair}=X`;

/** Timeframes, highest first. */
export const TIMEFRAMES = ["D1", "H4", "H1", "M15", "M5"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

/** The three downloads: 5-minute bars (M5, M15), hourly (H1, H4) and daily (D1). */
export type Feed = "5m" | "1h" | "1d";

export const FEEDS: Record<Feed, { interval: string; days: number; refreshMs: number; cacheSeconds: number }> = {
  "5m": { interval: "5m", days: 4, refreshMs: 15_000, cacheSeconds: 10 },
  "1h": { interval: "60m", days: 92, refreshMs: 120_000, cacheSeconds: 60 },
  "1d": { interval: "1d", days: 380, refreshMs: 600_000, cacheSeconds: 300 },
};

export const TF_FEED: Record<Timeframe, Feed> = { M5: "5m", M15: "5m", H1: "1h", H4: "1h", D1: "1d" };
export const TF_SECONDS: Record<Timeframe, number> = { M5: 300, M15: 900, H1: 3600, H4: 14_400, D1: 86_400 };

/** Lookbacks in bars for each timeframe, labelled in clock time. */
export const STRENGTH_LOOKBACK: Record<Timeframe, Record<string, number>> = {
  M5: { "15m": 3, "1H": 12, "4H": 48 },
  M15: { "1H": 4, "4H": 16, "1D": 96 },
  H1: { "4H": 4, "1D": 24, "1W": 120 },
  H4: { "1D": 6, "1W": 30, "1M": 126 },
  D1: { "1D": 1, "1W": 5, "1M": 21, "3M": 63 },
};
/** The lookback the multi-timeframe table uses for each timeframe. */
export const MTF_LOOKBACK: Record<Timeframe, number> = { M5: 12, M15: 16, H1: 24, H4: 30, D1: 21 };
export const INDEX_WINDOW: Record<Timeframe, Record<string, number>> = {
  M5: { "4H": 48, "1D": 288, "2D": 576 },
  M15: { "1D": 96, "2D": 192, "3D": 288 },
  H1: { "2D": 48, "1W": 120, "1M": 504 },
  H4: { "1W": 30, "1M": 126, "3M": 378 },
  D1: { "1M": 21, "3M": 63, "6M": 126 },
};
export const CORR_WINDOW: Record<Timeframe, Record<string, number>> = {
  M5: { "4H": 48, "1D": 288 },
  M15: { "1D": 96, "2D": 192 },
  H1: { "1W": 120, "2W": 240 },
  H4: { "1M": 126, "2M": 252 },
  D1: { "20D": 20, "60D": 60, "120D": 120 },
};

export interface Series {
  t: number[]; // bar open time, unix seconds
  c: number[]; // close
}

/** One feed for all seven pairs, on a shared time axis (gaps forward-filled). */
export interface FeedData {
  t: number[];
  pairs: Record<LivePair, number[]>;
}

/**
 * Parse Yahoo's v8 chart response. Null closes are skipped. If the live quote
 * (regularMarketPrice) is newer than the last bar, it replaces that bar's close.
 */
export function parseYahooChart(json: unknown): Series | null {
  const r = (json as { chart?: { result?: unknown[] } } | null)?.chart?.result?.[0] as
    | { meta?: { regularMarketPrice?: number; regularMarketTime?: number }; timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }
    | undefined;
  const ts = r?.timestamp;
  const closes = r?.indicators?.quote?.[0]?.close;
  if (!Array.isArray(ts) || !Array.isArray(closes)) return null;
  const t: number[] = [];
  const c: number[] = [];
  for (let i = 0; i < ts.length; i++) {
    const v = closes[i];
    if (typeof v === "number" && Number.isFinite(v) && v > 0 && Number.isFinite(ts[i])) {
      if (t.length && ts[i] <= t[t.length - 1]) continue; // keep time strictly increasing
      t.push(ts[i]);
      c.push(Math.round(v * 1e6) / 1e6);
    }
  }
  const live = r?.meta?.regularMarketPrice;
  const liveAt = r?.meta?.regularMarketTime;
  if (t.length && typeof live === "number" && live > 0 && typeof liveAt === "number" && liveAt >= t[t.length - 1]) {
    c[c.length - 1] = live;
  }
  return t.length ? { t, c } : null;
}

/** Put the seven series on one time axis. Bars before every pair has a price are dropped; later gaps carry the last price. */
export function alignSeries(series: Record<LivePair, Series>): FeedData {
  const times = [...new Set(LIVE_PAIRS.flatMap((p) => series[p].t))].sort((a, b) => a - b);
  const idx = Object.fromEntries(LIVE_PAIRS.map((p) => [p, 0])) as Record<LivePair, number>;
  const last = {} as Record<LivePair, number | undefined>;
  const out: FeedData = { t: [], pairs: Object.fromEntries(LIVE_PAIRS.map((p) => [p, []])) as unknown as Record<LivePair, number[]> };
  for (const time of times) {
    for (const p of LIVE_PAIRS) {
      const s = series[p];
      while (idx[p] < s.t.length && s.t[idx[p]] <= time) last[p] = s.c[idx[p]++];
    }
    if (LIVE_PAIRS.some((p) => last[p] == null)) continue;
    out.t.push(time);
    for (const p of LIVE_PAIRS) out.pairs[p].push(last[p] as number);
  }
  return out;
}

/** Units of each currency per 1 EUR, from the USD pairs (the RateDay convention). */
function ratesAt(d: FeedData, i: number): Record<Ccy, number> {
  const perUsd: Record<Ccy, number> = {
    USD: 1,
    EUR: 1 / d.pairs.EURUSD[i],
    GBP: 1 / d.pairs.GBPUSD[i],
    AUD: 1 / d.pairs.AUDUSD[i],
    NZD: 1 / d.pairs.NZDUSD[i],
    JPY: d.pairs.USDJPY[i],
    CAD: d.pairs.USDCAD[i],
    CHF: d.pairs.USDCHF[i],
  };
  return Object.fromEntries(MAJORS.map((c) => [c, perUsd[c] / perUsd.EUR])) as Record<Ccy, number>;
}

/** Bars for a timeframe. M15 and H4 are built from M5 and H1 (close of each bucket, UTC-aligned). */
export function toBars(d: FeedData, tf: Timeframe): RateDay[] {
  const bucket = tf === "M15" || tf === "H4" ? TF_SECONDS[tf] : 0;
  const bars: RateDay[] = [];
  let lastKey = NaN;
  for (let i = 0; i < d.t.length; i++) {
    const key = bucket ? Math.floor(d.t[i] / bucket) * bucket : d.t[i];
    // Daily bars use a plain date (like the ECB data). Yahoo stamps them at London midnight, so shift half a day first.
    const date = tf === "D1" ? new Date((key + 43_200) * 1000).toISOString().slice(0, 10) : new Date(key * 1000).toISOString();
    const bar = { date, rates: ratesAt(d, i) };
    if (key === lastKey) bars[bars.length - 1] = bar; // later close in the same bucket wins
    else bars.push(bar);
    lastKey = key;
  }
  return bars;
}

/** The latest price from the fast (5-minute) feed, as one RateDay at its bar time. */
export function latest(d: FeedData): RateDay | null {
  const i = d.t.length - 1;
  return i < 0 ? null : { date: new Date(d.t[i] * 1000).toISOString(), rates: ratesAt(d, i) };
}

/**
 * Move the last bar of a slower timeframe to the live price, so H1, H4 and D1
 * tick between their own (slower) refreshes. If the live price belongs to a new
 * bar, one is added.
 */
export function withLive(bars: RateDay[], live: RateDay | null, tf: Timeframe): RateDay[] {
  if (!live || bars.length === 0) return bars;
  const lastStart = Date.parse(bars[bars.length - 1].date);
  const at = Date.parse(live.date);
  if (at < lastStart) return bars;
  const span = TF_SECONDS[tf] * 1000;
  if (at < lastStart + span) return [...bars.slice(0, -1), { date: bars[bars.length - 1].date, rates: live.rates }];
  const start = new Date(lastStart + Math.floor((at - lastStart) / span) * span).toISOString();
  const daily = bars[bars.length - 1].date.length === 10;
  return [...bars, { date: daily ? start.slice(0, 10) : start, rates: live.rates }];
}
