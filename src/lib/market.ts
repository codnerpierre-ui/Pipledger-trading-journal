/**
 * Currency strength, currency index and pair correlation from daily reference
 * rates (Frankfurter / ECB). Pure functions so they run in the browser and in tests.
 *
 * Rates are "units of currency per 1 EUR" (EUR = 1). The price of pair
 * BASE/QUOTE on a day is rates[QUOTE] / rates[BASE].
 */

export const MAJORS = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"] as const;
export type Ccy = (typeof MAJORS)[number];

export const CORRELATION_PAIRS = [
  "EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDJPY", "USDCAD", "USDCHF",
  "EURGBP", "EURJPY", "GBPJPY", "AUDJPY", "EURCHF",
] as const;

export const CURRENCY_FLAGS: Record<Ccy, string> = {
  USD: "🇺🇸", EUR: "🇪🇺", GBP: "🇬🇧", JPY: "🇯🇵", AUD: "🇦🇺", NZD: "🇳🇿", CAD: "🇨🇦", CHF: "🇨🇭",
};

export interface RateDay {
  date: string; // YYYY-MM-DD
  rates: Record<Ccy, number>;
}

/** Parse a Frankfurter time series ({ rates: { "2026-01-02": { USD: 1.1, … } } }, base EUR). */
export function parseRates(json: unknown): RateDay[] {
  const rates = (json as { rates?: Record<string, Record<string, number>> } | null)?.rates;
  if (!rates || typeof rates !== "object") return [];
  const days: RateDay[] = [];
  for (const [date, row] of Object.entries(rates)) {
    const full = { ...row, EUR: 1 } as Record<string, number>;
    if (MAJORS.every((c) => typeof full[c] === "number" && full[c] > 0)) {
      days.push({ date, rates: Object.fromEntries(MAJORS.map((c) => [c, full[c]])) as Record<Ccy, number> });
    }
  }
  return days.sort((a, b) => a.date.localeCompare(b.date));
}

export const price = (day: RateDay, base: Ccy, quote: Ccy) => day.rates[quote] / day.rates[base];

export function splitPair(pair: string): [Ccy, Ccy] {
  return [pair.slice(0, 3) as Ccy, pair.slice(3, 6) as Ccy];
}

export const pairPrice = (day: RateDay, pair: string) => {
  const [b, q] = splitPair(pair);
  return price(day, b, q);
};

export interface Strength {
  ccy: Ccy;
  /** Average % change against the other seven majors over the lookback. */
  change: number;
  /** 0..10, 5 = neutral. */
  score: number;
  /** Per-counter currency % change, for the detail view. */
  vs: { ccy: Ccy; change: number }[];
}

/** Strength of each major over the last `lookback` days, strongest first. */
export function currencyStrength(days: RateDay[], lookback: number): Strength[] {
  if (days.length < 2) return [];
  const end = days[days.length - 1];
  const start = days[Math.max(0, days.length - 1 - lookback)];
  const rows = MAJORS.map((ccy) => {
    const vs = MAJORS.filter((x) => x !== ccy).map((x) => ({ ccy: x, change: (price(end, ccy, x) / price(start, ccy, x) - 1) * 100 }));
    return { ccy, change: vs.reduce((a, v) => a + v.change, 0) / vs.length, vs };
  });
  const maxAbs = Math.max(1e-9, ...rows.map((r) => Math.abs(r.change)));
  return rows
    .map((r) => ({ ...r, score: Math.round((5 + (r.change / maxAbs) * 5) * 10) / 10 }))
    .sort((a, b) => b.change - a.change);
}

/**
 * Equal-weight currency index: the geometric mean of the currency against the
 * other seven majors, rebased to 100 at the start of the window (like a DXY for every currency).
 */
export function currencyIndex(days: RateDay[], window: number): { dates: string[]; series: Record<Ccy, number[]> } {
  const slice = days.slice(-window - 1);
  const series = {} as Record<Ccy, number[]>;
  for (const ccy of MAJORS) {
    const others = MAJORS.filter((x) => x !== ccy);
    const first = slice[0];
    series[ccy] = slice.map((d) => {
      const logSum = others.reduce((a, x) => a + Math.log(price(d, ccy, x) / price(first, ccy, x)), 0);
      return 100 * Math.exp(logSum / others.length);
    });
  }
  return { dates: slice.map((d) => d.date), series };
}

export function logReturns(xs: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < xs.length; i++) out.push(Math.log(xs[i] / xs[i - 1]));
  return out;
}

/** Pearson correlation, -1..1. Null when either series is flat or too short. */
export function pearson(a: number[], b: number[]): number | null {
  const n = Math.min(a.length, b.length);
  if (n < 3) return null;
  const ma = a.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const mb = b.slice(0, n).reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < n; i++) {
    cov += (a[i] - ma) * (b[i] - mb);
    va += (a[i] - ma) ** 2;
    vb += (b[i] - mb) ** 2;
  }
  if (va < 1e-18 || vb < 1e-18) return null;
  return cov / Math.sqrt(va * vb);
}

/** Correlation of daily returns between every pair over the last `lookback` days. */
export function correlationMatrix(days: RateDay[], pairs: readonly string[], lookback: number): (number | null)[][] {
  const slice = days.slice(-lookback - 1);
  const rets = pairs.map((p) => logReturns(slice.map((d) => pairPrice(d, p))));
  return pairs.map((_, i) => pairs.map((__, j) => (i === j ? 1 : pearson(rets[i], rets[j]))));
}

export function correlationLabel(r: number | null): string {
  if (r == null) return "No data";
  const a = Math.abs(r);
  const dir = r >= 0 ? "positive" : "negative";
  if (a >= 0.8) return `Very strong ${dir}`;
  if (a >= 0.6) return `Strong ${dir}`;
  if (a >= 0.4) return `Moderate ${dir}`;
  if (a >= 0.2) return `Weak ${dir}`;
  return "No correlation";
}

/** % change of a pair over the lookback, for the pair table. */
export function pairChange(days: RateDay[], pair: string, lookback: number): number | null {
  if (days.length < 2) return null;
  const end = days[days.length - 1];
  const start = days[Math.max(0, days.length - 1 - lookback)];
  return (pairPrice(end, pair) / pairPrice(start, pair) - 1) * 100;
}
