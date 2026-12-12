/**
 * Hedge fund positioning from the CFTC Commitments of Traders reports (free, no key).
 * Currencies and the dollar index come from the Traders in Financial Futures report
 * ("Leveraged Funds": hedge funds and CTAs; "Asset Managers": pension and mutual funds).
 * Gold comes from the Disaggregated report ("Managed Money"). Positions are as of
 * Tuesday and published the following Friday. Everything is from the currency's side:
 * long the yen future = bullish JPY.
 */

export const FUND_MARKETS = [
  { key: "USD", code: "098662", name: "US dollar index", report: "tff" },
  { key: "EUR", code: "099741", name: "Euro FX", report: "tff" },
  { key: "GBP", code: "096742", name: "British pound", report: "tff" },
  { key: "JPY", code: "097741", name: "Japanese yen", report: "tff" },
  { key: "CHF", code: "092741", name: "Swiss franc", report: "tff" },
  { key: "CAD", code: "090741", name: "Canadian dollar", report: "tff" },
  { key: "AUD", code: "232741", name: "Australian dollar", report: "tff" },
  { key: "NZD", code: "112741", name: "New Zealand dollar", report: "tff" },
  { key: "XAU", code: "088691", name: "Gold", report: "disagg" },
] as const;

export type FundKey = (typeof FUND_MARKETS)[number]["key"];

/** Public reporting datasets: Traders in Financial Futures and Disaggregated, futures only. */
export const TFF_DATASET = "gpe5-46if";
export const DISAGG_DATASET = "72hh-3qpy";

export interface FundWeek {
  date: string; // report date (Tuesday), YYYY-MM-DD
  long: number; // hedge funds' long contracts
  short: number;
  /** Asset managers' net (long - short); null for gold. */
  assetNet: number | null;
  openInterest: number;
}

export interface FundRow {
  key: FundKey;
  name: string;
  /** Oldest first. */
  weeks: FundWeek[];
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? NaN));
const ok = (...v: number[]) => v.every((x) => Number.isFinite(x));

/** Parse rows of either report into one series per market, oldest week first, at most `weeks` long. */
export function parseFunds(tff: unknown, disagg: unknown, weeks = 52): FundRow[] {
  const out: FundRow[] = [];
  for (const m of FUND_MARKETS) {
    const src = m.report === "tff" ? tff : disagg;
    if (!Array.isArray(src)) continue;
    const list: FundWeek[] = (src as Record<string, unknown>[])
      .filter((r) => String(r.cftc_contract_market_code ?? "").trim() === m.code)
      .map((r) => {
        const date = String(r.report_date_as_yyyy_mm_dd ?? "").slice(0, 10);
        if (m.report === "tff") {
          const am = num(r.asset_mgr_positions_long) - num(r.asset_mgr_positions_short);
          return { date, long: num(r.lev_money_positions_long), short: num(r.lev_money_positions_short), assetNet: Number.isFinite(am) ? am : null, openInterest: num(r.open_interest_all) };
        }
        return { date, long: num(r.m_money_positions_long_all), short: num(r.m_money_positions_short_all), assetNet: null, openInterest: num(r.open_interest_all) };
      })
      .filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w.date) && ok(w.long, w.short))
      .sort((a, b) => a.date.localeCompare(b.date));
    const unique = list.filter((w, i) => i === 0 || w.date !== list[i - 1].date);
    if (unique.length) out.push({ key: m.key, name: m.name, weeks: unique.slice(-weeks) });
  }
  return out;
}

export const net = (w: FundWeek) => w.long - w.short;
export const longShare = (w: FundWeek) => (w.long + w.short > 0 ? (w.long / (w.long + w.short)) * 100 : 50);

/**
 * Where this week's net position sits in its range over the period (0 = most short,
 * 100 = most long): the classic COT index. Null with fewer than 8 weeks or a flat range.
 */
export function cotIndex(weeks: FundWeek[]): number | null {
  if (weeks.length < 8) return null;
  const nets = weeks.map(net);
  const lo = Math.min(...nets);
  const hi = Math.max(...nets);
  if (hi === lo) return null;
  return ((nets[nets.length - 1] - lo) / (hi - lo)) * 100;
}

export interface FundSummary {
  net: number;
  change: number | null; // net vs the week before
  longPct: number;
  index: number | null;
  /** Crowded when the index is in the top or bottom fifth of the year's range. */
  extreme: "long" | "short" | null;
  date: string;
}

export function summarize(row: FundRow): FundSummary | null {
  const w = row.weeks.at(-1);
  if (!w) return null;
  const prev = row.weeks.at(-2);
  const index = cotIndex(row.weeks);
  return {
    net: net(w),
    change: prev ? net(w) - net(prev) : null,
    longPct: longShare(w),
    index,
    extreme: index == null ? null : index >= 80 ? "long" : index <= 20 ? "short" : null,
    date: w.date,
  };
}

/** Query string for one dataset: the markets' last `weeks` reports, newest first. */
export function fundsQuery(report: "tff" | "disagg", weeks = 54): string {
  const markets = FUND_MARKETS.filter((m) => m.report === report);
  const fields =
    report === "tff"
      ? "cftc_contract_market_code,report_date_as_yyyy_mm_dd,open_interest_all,lev_money_positions_long,lev_money_positions_short,asset_mgr_positions_long,asset_mgr_positions_short"
      : "cftc_contract_market_code,report_date_as_yyyy_mm_dd,open_interest_all,m_money_positions_long_all,m_money_positions_short_all";
  return new URLSearchParams({
    $select: fields,
    $where: `cftc_contract_market_code in(${markets.map((m) => `'${m.code}'`).join(",")})`,
    $order: "report_date_as_yyyy_mm_dd DESC",
    $limit: String(markets.length * weeks),
  }).toString();
}
