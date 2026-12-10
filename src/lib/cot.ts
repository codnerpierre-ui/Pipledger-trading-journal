/**
 * CFTC Commitments of Traders (legacy, futures only) for the currency futures,
 * from the CFTC's free public reporting API (no key). "Small traders" are the
 * non-reportable positions, the closest public stand-in for retail; "Speculators"
 * are the large non-commercial traders (funds). Published Fridays for Tuesday.
 */

export const COT_MARKETS = [
  { key: "EUR", code: "099741", pair: "EUR/USD", invert: false, name: "Euro FX" },
  { key: "GBP", code: "096742", pair: "GBP/USD", invert: false, name: "British pound" },
  { key: "JPY", code: "097741", pair: "USD/JPY", invert: true, name: "Japanese yen" },
  { key: "AUD", code: "232741", pair: "AUD/USD", invert: false, name: "Australian dollar" },
  { key: "NZD", code: "112741", pair: "NZD/USD", invert: false, name: "New Zealand dollar" },
  { key: "CAD", code: "090741", pair: "USD/CAD", invert: true, name: "Canadian dollar" },
  { key: "CHF", code: "092741", pair: "USD/CHF", invert: true, name: "Swiss franc" },
  { key: "USD", code: "098662", pair: "US Dollar Index", invert: false, name: "US dollar index" },
  { key: "XAU", code: "088691", pair: "XAU/USD", invert: false, name: "Gold" },
] as const;

export type CotKey = (typeof COT_MARKETS)[number]["key"];

export interface CotWeek {
  date: string; // report date (Tuesday)
  smallLong: number; // % of small traders' positions that are long the currency
  specLong: number; // same for speculators (non-commercials)
  openInterest: number;
}

export interface CotRow {
  key: CotKey;
  name: string;
  pair: string;
  /** Long the currency future = short the pair when the pair is quoted USD/XXX. */
  invert: boolean;
  weeks: CotWeek[]; // oldest first
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? NaN));
const share = (long: number, short: number) => (long + short > 0 ? (long / (long + short)) * 100 : NaN);

/** Rows from publicreporting.cftc.gov (dataset 6dca-aqww), grouped per market, oldest week first. */
export function parseCot(json: unknown, weeks = 12): CotRow[] {
  if (!Array.isArray(json)) return [];
  const out: CotRow[] = [];
  for (const m of COT_MARKETS) {
    const list = (json as Record<string, unknown>[])
      .filter((r) => String(r.cftc_contract_market_code ?? "").trim() === m.code)
      .map((r) => ({
        date: String(r.report_date_as_yyyy_mm_dd ?? "").slice(0, 10),
        smallLong: share(num(r.nonrept_positions_long_all), num(r.nonrept_positions_short_all)),
        specLong: share(num(r.noncomm_positions_long_all), num(r.noncomm_positions_short_all)),
        openInterest: num(r.open_interest_all),
      }))
      .filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w.date) && Number.isFinite(w.smallLong) && Number.isFinite(w.specLong))
      .sort((a, b) => a.date.localeCompare(b.date));
    const unique = list.filter((w, i) => i === 0 || w.date !== list[i - 1].date);
    if (unique.length) out.push({ key: m.key, name: m.name, pair: m.pair, invert: m.invert, weeks: unique.slice(-weeks) });
  }
  return out;
}

/** Share of small traders long the pair as quoted (USD/JPY etc. flip the yen future). */
export function pairLong(row: CotRow, w: CotWeek, who: "small" | "spec" = "small"): number {
  const v = who === "small" ? w.smallLong : w.specLong;
  return row.invert ? 100 - v : v;
}

/** Contrarian reading of a crowded small-trader side, or null when it isn't crowded. */
export function crowdHint(row: CotRow, threshold = 60): { side: "long" | "short"; pct: number; bias: "bearish" | "bullish" } | null {
  const w = row.weeks[row.weeks.length - 1];
  if (!w) return null;
  const long = pairLong(row, w);
  if (long >= threshold) return { side: "long", pct: long, bias: "bearish" };
  if (100 - long >= threshold) return { side: "short", pct: 100 - long, bias: "bullish" };
  return null;
}
