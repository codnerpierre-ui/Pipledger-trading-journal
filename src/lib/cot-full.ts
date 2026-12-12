/**
 * The full Commitments of Traders picture for the Macro page, from the CFTC's free
 * public reports (futures only), three years of weekly data:
 *  - Legacy: large speculators (non-commercial), commercials and small traders (non-reportable), for every market.
 *  - Traders in Financial Futures (currencies, indices, bitcoin): dealers, asset managers,
 *    leveraged funds, other reportables, non-reportables.
 *  - Disaggregated (gold, silver, oil): producers/merchants, swap dealers, managed money,
 *    other reportables, non-reportables.
 * Positions are as of Tuesday, published the following Friday at 3:30 pm New York time.
 */

export type CotGroup = "Currencies" | "Commodities" | "Indices" | "Crypto";
export type DetailReport = "tff" | "disagg";

export interface CotMarketDef {
  key: string;
  code: string;
  name: string;
  group: CotGroup;
  report: DetailReport;
  /** Yahoo symbol for the price line; invert for quotes like USD/JPY so the line follows the currency. */
  price: { symbol: string; invert?: boolean };
}

export const COT_MARKETS: CotMarketDef[] = [
  { key: "EUR", code: "099741", name: "Euro", group: "Currencies", report: "tff", price: { symbol: "EURUSD=X" } },
  { key: "GBP", code: "096742", name: "British pound", group: "Currencies", report: "tff", price: { symbol: "GBPUSD=X" } },
  { key: "JPY", code: "097741", name: "Japanese yen", group: "Currencies", report: "tff", price: { symbol: "JPY=X", invert: true } },
  { key: "CHF", code: "092741", name: "Swiss franc", group: "Currencies", report: "tff", price: { symbol: "CHF=X", invert: true } },
  { key: "CAD", code: "090741", name: "Canadian dollar", group: "Currencies", report: "tff", price: { symbol: "CAD=X", invert: true } },
  { key: "AUD", code: "232741", name: "Australian dollar", group: "Currencies", report: "tff", price: { symbol: "AUDUSD=X" } },
  { key: "NZD", code: "112741", name: "New Zealand dollar", group: "Currencies", report: "tff", price: { symbol: "NZDUSD=X" } },
  { key: "USD", code: "098662", name: "US dollar index", group: "Currencies", report: "tff", price: { symbol: "DX-Y.NYB" } },
  { key: "XAU", code: "088691", name: "Gold", group: "Commodities", report: "disagg", price: { symbol: "GC=F" } },
  { key: "XAG", code: "084691", name: "Silver", group: "Commodities", report: "disagg", price: { symbol: "SI=F" } },
  { key: "WTI", code: "067651", name: "Crude oil (WTI)", group: "Commodities", report: "disagg", price: { symbol: "CL=F" } },
  { key: "SPX", code: "13874A", name: "S&P 500", group: "Indices", report: "tff", price: { symbol: "ES=F" } },
  { key: "NDX", code: "209742", name: "Nasdaq 100", group: "Indices", report: "tff", price: { symbol: "NQ=F" } },
  { key: "DJI", code: "124603", name: "Dow Jones", group: "Indices", report: "tff", price: { symbol: "YM=F" } },
  { key: "BTC", code: "133741", name: "Bitcoin", group: "Crypto", report: "tff", price: { symbol: "BTC-USD" } },
];

export const LEGACY_DATASET = "6dca-aqww";
export const TFF_DATASET = "gpe5-46if";
export const DISAGG_DATASET = "72hh-3qpy";

/** Detailed trader categories of each report (non-reportables are the legacy small traders). */
export const TFF_CATS = ["dealer", "asset", "lev", "other", "small"] as const;
export const DISAGG_CATS = ["prod", "swap", "mm", "other", "small"] as const;
export type CatKey = (typeof TFF_CATS)[number] | (typeof DISAGG_CATS)[number];

export const CAT_LABEL: Record<CatKey, string> = {
  dealer: "Dealers (banks)",
  asset: "Asset managers",
  lev: "Leveraged funds (hedge funds)",
  other: "Other reportables",
  small: "Small traders (retail)",
  prod: "Producers & merchants",
  swap: "Swap dealers",
  mm: "Managed money (hedge funds)",
};

/** Long and short contracts. */
export type LS = [number, number];

export interface CotWeek {
  d: string; // report date (Tuesday)
  oi: number;
  spec: LS; // large speculators (non-commercial)
  comm: LS; // commercials
  small: LS; // non-reportable
  cats?: Partial<Record<CatKey, LS>>;
}

export interface CotMarketData {
  key: string;
  weeks: CotWeek[]; // oldest first
  /** Number of traders in the latest week, long and short, per group. */
  traders: Partial<Record<CatKey | "spec" | "comm", LS>>;
  total: number | null; // total traders
}

const num = (v: unknown) => (v == null || v === "" ? NaN : Number(v));
const ls = (r: Record<string, unknown>, l: string, s: string): LS | null => {
  const a = num(r[l]);
  const b = num(r[s]);
  return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null;
};

export const LEGACY_FIELDS = {
  spec: ["noncomm_positions_long_all", "noncomm_positions_short_all"],
  comm: ["comm_positions_long_all", "comm_positions_short_all"],
  small: ["nonrept_positions_long_all", "nonrept_positions_short_all"],
  tspec: ["traders_noncomm_long_all", "traders_noncomm_short_all"],
  tcomm: ["traders_comm_long_all", "traders_comm_short_all"],
} as const;

export const TFF_FIELDS: Record<(typeof TFF_CATS)[number], readonly [string, string]> = {
  dealer: ["dealer_positions_long_all", "dealer_positions_short_all"],
  asset: ["asset_mgr_positions_long", "asset_mgr_positions_short"],
  lev: ["lev_money_positions_long", "lev_money_positions_short"],
  other: ["other_rept_positions_long", "other_rept_positions_short"],
  small: ["nonrept_positions_long_all", "nonrept_positions_short_all"],
};
export const TFF_TRADERS: Partial<Record<CatKey, readonly [string, string]>> = {
  dealer: ["traders_dealer_long_all", "traders_dealer_short_all"],
  asset: ["traders_asset_mgr_long_all", "traders_asset_mgr_short_all"],
  lev: ["traders_lev_money_long_all", "traders_lev_money_short_all"],
  other: ["traders_other_rept_long_all", "traders_other_rept_short"],
};
export const DISAGG_FIELDS: Record<(typeof DISAGG_CATS)[number], readonly [string, string]> = {
  prod: ["prod_merc_positions_long", "prod_merc_positions_short"],
  swap: ["swap_positions_long_all", "swap__positions_short_all"],
  mm: ["m_money_positions_long_all", "m_money_positions_short_all"],
  other: ["other_rept_positions_long", "other_rept_positions_short"],
  small: ["nonrept_positions_long_all", "nonrept_positions_short_all"],
};
export const DISAGG_TRADERS: Partial<Record<CatKey, readonly [string, string]>> = {
  prod: ["traders_prod_merc_long_all", "traders_prod_merc_short_all"],
  swap: ["traders_swap_long_all", "traders_swap_short_all"],
  mm: ["traders_m_money_long_all", "traders_m_money_short_all"],
  other: ["traders_other_rept_long_all", "traders_other_rept_short"],
};

/** Socrata query for one report: the markets' rows since `since` (YYYY-MM-DD), newest first. */
export function cotQuery(report: "legacy" | DetailReport, since: string): string {
  const markets = report === "legacy" ? COT_MARKETS : COT_MARKETS.filter((m) => m.report === report);
  const base = ["cftc_contract_market_code", "report_date_as_yyyy_mm_dd", "open_interest_all", "traders_tot_all"];
  const fields =
    report === "legacy"
      ? Object.values(LEGACY_FIELDS).flat()
      : report === "tff"
        ? [...Object.values(TFF_FIELDS).flat(), ...Object.values(TFF_TRADERS).flat()]
        : [...Object.values(DISAGG_FIELDS).flat(), ...Object.values(DISAGG_TRADERS).flat()];
  return new URLSearchParams({
    $select: [...new Set([...base, ...fields])].join(","),
    $where: `report_date_as_yyyy_mm_dd >= '${since}' AND cftc_contract_market_code in(${markets.map((m) => `'${m.code}'`).join(",")})`,
    $order: "report_date_as_yyyy_mm_dd DESC",
    $limit: "8000",
  }).toString();
}

type Row = Record<string, unknown>;
const code = (r: Row) => String(r.cftc_contract_market_code ?? "").trim();
const day = (r: Row) => String(r.report_date_as_yyyy_mm_dd ?? "").slice(0, 10);

/** Merge the three reports into one series per market, oldest week first. */
export function buildCot(legacy: unknown, tff: unknown, disagg: unknown): CotMarketData[] {
  const rows = (x: unknown) => (Array.isArray(x) ? (x as Row[]) : []);
  const detail = new Map<string, Row>();
  for (const r of [...rows(tff), ...rows(disagg)]) detail.set(`${code(r)}|${day(r)}`, r);
  const out: CotMarketData[] = [];
  for (const m of COT_MARKETS) {
    const mine = rows(legacy).filter((r) => code(r) === m.code && /^\d{4}-\d{2}-\d{2}$/.test(day(r)));
    const byDay = new Map<string, Row>();
    for (const r of mine) byDay.set(day(r), r);
    const fields = m.report === "tff" ? TFF_FIELDS : DISAGG_FIELDS;
    const weeks: CotWeek[] = [];
    for (const [d, r] of [...byDay].sort((a, b) => a[0].localeCompare(b[0]))) {
      const spec = ls(r, ...LEGACY_FIELDS.spec);
      const comm = ls(r, ...LEGACY_FIELDS.comm);
      const small = ls(r, ...LEGACY_FIELDS.small);
      const oi = num(r.open_interest_all);
      if (!spec || !comm || !small || !Number.isFinite(oi)) continue;
      const w: CotWeek = { d, oi, spec, comm, small };
      const dr = detail.get(`${m.code}|${d}`);
      if (dr) {
        const cats: Partial<Record<CatKey, LS>> = {};
        for (const [k, [l, s]] of Object.entries(fields) as [CatKey, readonly [string, string]][]) {
          const v = ls(dr, l, s);
          if (v) cats[k] = v;
        }
        if (Object.keys(cats).length) w.cats = cats;
      }
      weeks.push(w);
    }
    if (weeks.length === 0) continue;
    const lastDay = weeks[weeks.length - 1].d;
    const lr = byDay.get(lastDay)!;
    const dr = detail.get(`${m.code}|${lastDay}`);
    const traders: CotMarketData["traders"] = {};
    const tSpec = ls(lr, ...LEGACY_FIELDS.tspec);
    const tComm = ls(lr, ...LEGACY_FIELDS.tcomm);
    if (tSpec) traders.spec = tSpec;
    if (tComm) traders.comm = tComm;
    if (dr) {
      for (const [k, [l, s]] of Object.entries(m.report === "tff" ? TFF_TRADERS : DISAGG_TRADERS) as [CatKey, readonly [string, string]][]) {
        const v = ls(dr, l, s);
        if (v) traders[k] = v;
      }
    }
    const total = num(lr.traders_tot_all);
    out.push({ key: m.key, weeks, traders, total: Number.isFinite(total) ? total : null });
  }
  return out;
}

export const net = (x: LS | undefined) => (x ? x[0] - x[1] : 0);

/** Where the last value sits in the range of the last `lookback` values (0–100); null if too few or flat. */
export function cotIndexOf(values: number[], lookback: number): number | null {
  const v = values.slice(-lookback);
  if (v.length < Math.min(8, lookback)) return null;
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  if (hi === lo) return null;
  return Math.round(((v[v.length - 1] - lo) / (hi - lo)) * 100);
}

export type CotSignal = "bull-setup" | "bear-risk" | "spec-ext-long" | "spec-ext-short" | "bullish" | "bearish" | "neutral";

export interface CotOverview {
  key: string;
  date: string;
  oi: number;
  oiChg: number | null;
  spec: number;
  specChg: number | null;
  comm: number;
  commChg: number | null;
  small: number;
  smallChg: number | null;
  specIdx: number | null;
  commIdx: number | null;
  signal: CotSignal;
}

/**
 * The market's latest week. Signals: large specs and commercials at opposite extremes
 * of their range is the classic reversal setup; specs alone at an extreme is crowded;
 * otherwise the direction specs are leaning and adding to.
 */
export function overview(m: CotMarketData, lookback: number): CotOverview | null {
  const w = m.weeks.at(-1);
  if (!w) return null;
  const p = m.weeks.at(-2);
  const specIdx = cotIndexOf(m.weeks.map((x) => net(x.spec)), lookback);
  const commIdx = cotIndexOf(m.weeks.map((x) => net(x.comm)), lookback);
  const spec = net(w.spec);
  const specChg = p ? spec - net(p.spec) : null;
  let signal: CotSignal = "neutral";
  if (specIdx != null && commIdx != null && specIdx <= 20 && commIdx >= 80) signal = "bull-setup";
  else if (specIdx != null && commIdx != null && specIdx >= 80 && commIdx <= 20) signal = "bear-risk";
  else if (specIdx != null && specIdx >= 90) signal = "spec-ext-long";
  else if (specIdx != null && specIdx <= 10) signal = "spec-ext-short";
  else if (spec > 0 && (specChg ?? 0) >= 0) signal = "bullish";
  else if (spec < 0 && (specChg ?? 0) <= 0) signal = "bearish";
  return {
    key: m.key,
    date: w.d,
    oi: w.oi,
    oiChg: p ? w.oi - p.oi : null,
    spec,
    specChg,
    comm: net(w.comm),
    commChg: p ? net(w.comm) - net(p.comm) : null,
    small: net(w.small),
    smallChg: p ? net(w.small) - net(p.small) : null,
    specIdx,
    commIdx,
    signal,
  };
}

export interface CatRow {
  key: CatKey | "spec" | "comm";
  long: number;
  short: number;
  net: number;
  chg: number | null;
  pctLong: number; // % of open interest
  pctShort: number;
  longShare: number; // long / (long + short)
  traders: LS | null;
}

/** Every trader group's positions in the latest week: the legacy specs and commercials, then the detailed categories. */
export function categoryRows(m: CotMarketData): CatRow[] {
  const w = m.weeks.at(-1);
  if (!w) return [];
  const p = m.weeks.at(-2);
  const row = (key: CatRow["key"], x: LS | undefined, prev: LS | undefined): CatRow | null =>
    x
      ? {
          key,
          long: x[0],
          short: x[1],
          net: net(x),
          chg: prev ? net(x) - net(prev) : null,
          pctLong: w.oi > 0 ? Math.round((x[0] / w.oi) * 1000) / 10 : 0,
          pctShort: w.oi > 0 ? Math.round((x[1] / w.oi) * 1000) / 10 : 0,
          longShare: x[0] + x[1] > 0 ? Math.round((x[0] / (x[0] + x[1])) * 100) : 50,
          traders: m.traders[key] ?? null,
        }
      : null;
  const def = COT_MARKETS.find((d) => d.key === m.key);
  const cats = def?.report === "disagg" ? DISAGG_CATS : TFF_CATS;
  return [
    row("spec", w.spec, p?.spec),
    row("comm", w.comm, p?.comm),
    ...cats.map((k) => row(k, w.cats?.[k], p?.cats?.[k])),
  ].filter((r): r is CatRow => r != null);
}

/**
 * COT read for a pair: large speculators' index on each side (USD from the dollar index).
 * Specs favouring the base over the quote by 30+ points leans the pair up.
 */
export function pairCot(base: CotMarketData | undefined, quote: CotMarketData | undefined, lookback: number) {
  const b = base ? overview(base, lookback) : null;
  const q = quote ? overview(quote, lookback) : null;
  if (!b || !q || b.specIdx == null || q.specIdx == null) return null;
  const diff = b.specIdx - q.specIdx;
  return { base: b, quote: q, diff, bias: diff >= 30 ? ("bullish" as const) : diff <= -30 ? ("bearish" as const) : ("neutral" as const) };
}

/** Minutes New York is behind UTC at `d` (240 in summer, 300 in winter). */
function nyOffset(d: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"));
  return Math.round((d.getTime() - asUtc) / 60000);
}

/** The next regular COT release: Friday 3:30 pm New York time (holidays can push it back). */
export function nextCotRelease(now = new Date()): Date {
  for (let i = 0; i <= 8; i++) {
    const probe = new Date(now.getTime() + i * 86_400_000);
    const ny = new Date(probe.getTime() - nyOffset(probe) * 60000);
    if (ny.getUTCDay() !== 5) continue;
    const local = Date.UTC(ny.getUTCFullYear(), ny.getUTCMonth(), ny.getUTCDate(), 15, 30);
    const t = new Date(local + nyOffset(new Date(local)) * 60000);
    if (t > now) return t;
  }
  return new Date(now.getTime() + 7 * 86_400_000);
}
