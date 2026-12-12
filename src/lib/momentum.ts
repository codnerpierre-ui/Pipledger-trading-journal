/**
 * Momentum scanner: trend state of each forex pair on H1, H4 and D1, built from
 * H1 candles (H4 and D1 are merged from them), plus a "smart bias" that weights the
 * higher timeframes more and can lean on hedge fund positioning (COT).
 */
import { aggregate, type Candle } from "./backtest";
import { atr, ema, rsi } from "./indicators";

export const SCAN_CCYS = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "JPY"] as const;

/** The 28 pairs of the eight majors, quoted the market's usual way (EUR first, JPY last). */
export const SCAN_PAIRS: string[] = SCAN_CCYS.flatMap((a, i) => SCAN_CCYS.slice(i + 1).map((b) => `${a}${b}`));

export type TrendState = "strong-bull" | "bull" | "range" | "bear" | "strong-bear";

export interface TfState {
  state: TrendState;
  /** -1 (strong bear) … +1 (strong bull). */
  score: number;
  rsi: number | null;
}

export interface PairScan {
  id: string;
  price: number;
  /** % change over the last 24 hours. */
  change: number | null;
  h1: TfState | null;
  h4: TfState | null;
  d1: TfState | null;
}

const last = <T,>(s: (T | null)[]): T | null => {
  for (let i = s.length - 1; i >= 0; i--) if (s[i] != null) return s[i];
  return null;
};

/**
 * Trend state from closes: the gap between EMA 20 and EMA 50, price vs EMA 50,
 * the EMA 20's slope and RSI 14. Needs at least 60 bars.
 */
export function trendState(c: Candle[]): TfState | null {
  if (c.length < 60) return null;
  const closes = c.map((k) => k.c);
  const e20 = ema(closes, 20);
  const e50 = ema(closes, 50);
  const r = rsi(closes, 14);
  const a = atr(c, 14);
  const close = closes[closes.length - 1];
  const f = last(e20);
  const s = last(e50);
  const atrNow = last(a);
  const rsiNow = last(r);
  const f5 = e20[e20.length - 6];
  if (f == null || s == null || atrNow == null || rsiNow == null || f5 == null || atrNow <= 0) return null;

  // Each part votes -1…+1; distance and slope are measured in ATRs so all pairs compare.
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const spread = clamp((f - s) / atrNow); // EMA 20 above EMA 50: the trend's structure
  const distance = clamp((close - s) / (3 * atrNow));
  const slope = clamp((f - f5) / (1.5 * atrNow));
  const mom = clamp((rsiNow - 50) / 25);
  const score = Math.round((0.35 * spread + 0.2 * distance + 0.25 * slope + 0.2 * mom) * 100) / 100;
  const state: TrendState = score >= 0.65 ? "strong-bull" : score >= 0.3 ? "bull" : score <= -0.65 ? "strong-bear" : score <= -0.3 ? "bear" : "range";
  return { state, score, rsi: Math.round(rsiNow * 10) / 10 };
}

/** Scan one pair from its H1 candles (oldest first). */
export function scanPair(id: string, h1: Candle[]): PairScan | null {
  if (h1.length < 2) return null;
  const now = h1[h1.length - 1];
  const dayAgo = [...h1].reverse().find((k) => k.t <= now.t - 86400);
  return {
    id,
    price: now.c,
    change: dayAgo ? Math.round(((now.c - dayAgo.c) / dayAgo.c) * 10000) / 100 : null,
    h1: trendState(h1.slice(-300)),
    h4: trendState(aggregate(h1, 4 * 3600)),
    d1: trendState(aggregate(h1, 86400)),
  };
}

export type Bias = "strong-long" | "long" | "neutral" | "short" | "strong-short";

export interface SmartBias {
  bias: Bias;
  /** -100 … +100. */
  score: number;
  /** Hedge fund tilt used (-1…+1), when COT data was available. */
  funds: number | null;
}

/**
 * Smart bias: H4 counts most, then D1, then H1 (the higher timeframes carry the trend,
 * H1 the timing). When both currencies have a COT index (0–100), hedge fund positioning
 * adds a fifth of the weight: funds bullish the base and bearish the quote lean long.
 */
export function smartBias(p: PairScan, cotIndex?: Partial<Record<string, number | null>>): SmartBias {
  const parts: [number, number][] = [];
  if (p.h4) parts.push([p.h4.score, 0.4]);
  if (p.d1) parts.push([p.d1.score, 0.35]);
  if (p.h1) parts.push([p.h1.score, 0.25]);
  const w = parts.reduce((s, [, x]) => s + x, 0);
  let tech = w > 0 ? parts.reduce((s, [v, x]) => s + v * x, 0) / w : 0;
  const base = cotIndex?.[p.id.slice(0, 3)];
  const quote = cotIndex?.[p.id.slice(3)];
  const funds = base != null && quote != null ? (base - quote) / 100 : null;
  if (funds != null) tech = tech * 0.8 + funds * 0.2;
  const score = Math.round(tech * 100);
  const bias: Bias = score >= 55 ? "strong-long" : score >= 20 ? "long" : score <= -55 ? "strong-short" : score <= -20 ? "short" : "neutral";
  return { bias, score, funds: funds == null ? null : Math.round(funds * 100) / 100 };
}
