// Technical indicators for the charts. Each returns one value per candle (null while warming up).
import type { Candle } from "./backtest";

export type Series = (number | null)[];

export function sma(values: number[], n: number): Series {
  const out: Series = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

/** Exponential moving average, seeded with the simple average of the first `n` values. */
export function ema(values: (number | null)[], n: number): Series {
  const out: Series = new Array(values.length).fill(null);
  const k = 2 / (n + 1);
  let prev: number | null = null;
  let seed = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    if (prev == null) {
      seed += v;
      count++;
      if (count === n) { prev = seed / n; out[i] = prev; }
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Bollinger Bands: middle = SMA(n), bands = ± k population standard deviations. */
export function bollinger(values: number[], n = 20, k = 2): { mid: Series; upper: Series; lower: Series } {
  const mid = sma(values, n);
  const upper: Series = new Array(values.length).fill(null);
  const lower: Series = new Array(values.length).fill(null);
  for (let i = n - 1; i < values.length; i++) {
    const m = mid[i]!;
    let v = 0;
    for (let j = i - n + 1; j <= i; j++) v += (values[j] - m) ** 2;
    const sd = Math.sqrt(v / n);
    upper[i] = m + k * sd;
    lower[i] = m - k * sd;
  }
  return { mid, upper, lower };
}

/** Relative Strength Index with Wilder's smoothing. */
export function rsi(values: number[], n = 14): Series {
  const out: Series = new Array(values.length).fill(null);
  if (values.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= n;
  loss /= n;
  const val = () => (loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  out[n] = val();
  for (let i = n + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = val();
  }
  return out;
}

export function macd(values: number[], fast = 12, slow = 26, signal = 9): { macd: Series; signal: Series; hist: Series } {
  const f = ema(values, fast);
  const s = ema(values, slow);
  const line: Series = values.map((_, i) => (f[i] != null && s[i] != null ? f[i]! - s[i]! : null));
  const sig = ema(line, signal);
  return { macd: line, signal: sig, hist: line.map((v, i) => (v != null && sig[i] != null ? v - sig[i]! : null)) };
}

/** Slow stochastic: %K over `n` bars smoothed by `smooth`, %D = SMA(%K, d). */
export function stochastic(c: Candle[], n = 14, smooth = 3, d = 3): { k: Series; d: Series } {
  const raw: Series = c.map((_, i) => {
    if (i < n - 1) return null;
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - n + 1; j <= i; j++) { hi = Math.max(hi, c[j].h); lo = Math.min(lo, c[j].l); }
    return hi === lo ? 50 : ((c[i].c - lo) / (hi - lo)) * 100;
  });
  const avg = (s: Series, m: number): Series => s.map((_, i) => {
    if (i < m - 1) return null;
    let sum = 0;
    for (let j = i - m + 1; j <= i; j++) { if (s[j] == null) return null; sum += s[j]!; }
    return sum / m;
  });
  const k = avg(raw, smooth);
  return { k, d: avg(k, d) };
}

/** Average True Range with Wilder's smoothing. */
export function atr(c: Candle[], n = 14): Series {
  const out: Series = new Array(c.length).fill(null);
  if (c.length <= n) return out;
  const tr = c.map((k, i) => (i === 0 ? k.h - k.l : Math.max(k.h - k.l, Math.abs(k.h - c[i - 1].c), Math.abs(k.l - c[i - 1].c))));
  let a = 0;
  for (let i = 1; i <= n; i++) a += tr[i];
  a /= n;
  out[n] = a;
  for (let i = n + 1; i < c.length; i++) { a = (a * (n - 1) + tr[i]) / n; out[i] = a; }
  return out;
}

/** Heikin Ashi candles (same times). */
export function heikinAshi(c: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < c.length; i++) {
    const k = c[i];
    const close = (k.o + k.h + k.l + k.c) / 4;
    const open = i === 0 ? (k.o + k.c) / 2 : (out[i - 1].o + out[i - 1].c) / 2;
    out.push({ t: k.t, o: open, h: Math.max(k.h, open, close), l: Math.min(k.l, open, close), c: close });
  }
  return out;
}

/* ── Settings shared by the live and backtest charts ─────────────────── */

export type ChartStyle = "candles" | "hollow" | "heikin" | "bars" | "line" | "area" | "baseline";
export const CHART_STYLES: ChartStyle[] = ["candles", "hollow", "heikin", "bars", "line", "area", "baseline"];
export const isChartStyle = (v: unknown): v is ChartStyle => typeof v === "string" && (CHART_STYLES as string[]).includes(v);
export interface Studies {
  style: ChartStyle;
  ema1: { on: boolean; n: number };
  ema2: { on: boolean; n: number };
  sma: { on: boolean; n: number };
  bb: { on: boolean; n: number; k: number };
  rsi: { on: boolean; n: number };
  macd: { on: boolean };
  stoch: { on: boolean };
  atr: { on: boolean; n: number };
}

export const DEFAULT_STUDIES: Studies = {
  style: "candles",
  ema1: { on: false, n: 20 },
  ema2: { on: false, n: 50 },
  sma: { on: false, n: 200 },
  bb: { on: false, n: 20, k: 2 },
  rsi: { on: false, n: 14 },
  macd: { on: false },
  stoch: { on: false },
  atr: { on: false, n: 14 },
};

const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);

/** Settings read back from storage: anything missing or odd falls back to the default. */
export function cleanStudies(raw: unknown): Studies {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  const on = (k: keyof Studies) => r[k]?.on === true;
  const style = (raw as { style?: unknown } | null)?.style;
  return {
    style: isChartStyle(style) ? style : "candles",
    ema1: { on: on("ema1"), n: int(r.ema1?.n, 2, 500, 20) },
    ema2: { on: on("ema2"), n: int(r.ema2?.n, 2, 500, 50) },
    sma: { on: on("sma"), n: int(r.sma?.n, 2, 500, 200) },
    bb: { on: on("bb"), n: int(r.bb?.n, 2, 200, 20), k: typeof r.bb?.k === "number" && r.bb.k > 0 && r.bb.k <= 5 ? r.bb.k : 2 },
    rsi: { on: on("rsi"), n: int(r.rsi?.n, 2, 100, 14) },
    macd: { on: on("macd") },
    stoch: { on: on("stoch") },
    atr: { on: on("atr"), n: int(r.atr?.n, 2, 100, 14) },
  };
}
