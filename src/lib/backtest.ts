// Manual bar-by-bar replay backtesting: instruments, candles and trade maths.

export interface Candle { t: number; o: number; h: number; l: number; c: number }

export interface BtInstrument { id: string; label: string; yahoo: string; pip: number; digits: number; group: string }

export const BT_INSTRUMENTS: BtInstrument[] = [
  ...["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDCAD", "USDCHF", "EURGBP", "EURCHF", "EURAUD", "GBPAUD", "AUDCAD", "AUDNZD"].map((p) => ({ id: p, label: `${p.slice(0, 3)}/${p.slice(3)}`, yahoo: `${p}=X`, pip: 0.0001, digits: 5, group: "Forex" })),
  ...["USDJPY", "EURJPY", "GBPJPY", "AUDJPY", "CADJPY", "CHFJPY"].map((p) => ({ id: p, label: `${p.slice(0, 3)}/${p.slice(3)}`, yahoo: `${p}=X`, pip: 0.01, digits: 3, group: "Forex" })),
  { id: "XAUUSD", label: "Gold (XAU/USD)", yahoo: "GC=F", pip: 0.1, digits: 2, group: "Commodities" },
  { id: "XAGUSD", label: "Silver (XAG/USD)", yahoo: "SI=F", pip: 0.01, digits: 3, group: "Commodities" },
  { id: "USOIL", label: "WTI crude oil", yahoo: "CL=F", pip: 0.01, digits: 2, group: "Commodities" },
  { id: "SPX500", label: "S&P 500", yahoo: "^GSPC", pip: 1, digits: 2, group: "Indices" },
  { id: "NAS100", label: "Nasdaq 100", yahoo: "^NDX", pip: 1, digits: 2, group: "Indices" },
  { id: "US30", label: "Dow Jones", yahoo: "^DJI", pip: 1, digits: 2, group: "Indices" },
  { id: "GER40", label: "DAX", yahoo: "^GDAXI", pip: 1, digits: 2, group: "Indices" },
  { id: "BTCUSD", label: "Bitcoin", yahoo: "BTC-USD", pip: 1, digits: 2, group: "Crypto" },
];
export const BT_BY_ID = new Map(BT_INSTRUMENTS.map((i) => [i.id, i]));

/**
 * Chart timeframes. `interval` is what Yahoo is asked for; with `agg` those bars are merged into
 * `seconds`-long bars (aligned to UTC midnight). `maxAgeDays` is how far back Yahoo keeps that
 * interval, `spanDays` how much the replay loads at once after the start. Weekly and monthly
 * bars come as they are (a month's `seconds` is only an average).
 */
export const BT_TIMEFRAMES = {
  M1: { interval: "1m", seconds: 60, maxAgeDays: 28, spanDays: 3, agg: false },
  M3: { interval: "1m", seconds: 180, maxAgeDays: 28, spanDays: 6, agg: true },
  M5: { interval: "5m", seconds: 300, maxAgeDays: 59, spanDays: 6, agg: false },
  M15: { interval: "15m", seconds: 900, maxAgeDays: 59, spanDays: 12, agg: false },
  M30: { interval: "30m", seconds: 1800, maxAgeDays: 59, spanDays: 20, agg: false },
  M45: { interval: "15m", seconds: 2700, maxAgeDays: 59, spanDays: 25, agg: true },
  H1: { interval: "60m", seconds: 3600, maxAgeDays: 729, spanDays: 60, agg: false },
  H2: { interval: "60m", seconds: 7200, maxAgeDays: 729, spanDays: 120, agg: true },
  H3: { interval: "60m", seconds: 10800, maxAgeDays: 729, spanDays: 160, agg: true },
  H4: { interval: "60m", seconds: 14400, maxAgeDays: 729, spanDays: 200, agg: true },
  D1: { interval: "1d", seconds: 86400, maxAgeDays: 365 * 25, spanDays: 900, agg: true },
  W1: { interval: "1wk", seconds: 604800, maxAgeDays: 365 * 25, spanDays: 3000, agg: false },
  MN: { interval: "1mo", seconds: 2_629_800, maxAgeDays: 365 * 30, spanDays: 9000, agg: false },
} as const;
export type BtTimeframe = keyof typeof BT_TIMEFRAMES;
export const isTimeframe = (v: unknown): v is BtTimeframe => typeof v === "string" && v in BT_TIMEFRAMES;
/** Timeframes the replay offers (the live chart has them all). */
export const REPLAY_TFS: BtTimeframe[] = ["M1", "M5", "M15", "M30", "H1", "H4", "D1"];
/** Daily and longer bars: shown by date, in UTC days. */
export const isDayTf = (tf: BtTimeframe) => tf === "D1" || tf === "W1" || tf === "MN";
/** Short labels, TradingView style: 1m, 45m, 2h, 1D, 1W, 1M. */
export const TF_LABEL: Record<BtTimeframe, string> = { M1: "1m", M3: "3m", M5: "5m", M15: "15m", M30: "30m", M45: "45m", H1: "1h", H2: "2h", H3: "3h", H4: "4h", D1: "1D", W1: "1W", MN: "1M" };
/** Yahoo bars to a timeframe's bars. */
export function toTimeframe(candles: Candle[], tf: BtTimeframe): Candle[] {
  const spec = BT_TIMEFRAMES[tf];
  return spec.agg ? aggregate(candles, spec.seconds) : candles;
}

/** Bars of history shown before the start date, so the chart has context. */
export const CONTEXT_BARS = 150;

/** Open/high/low/close bars from a Yahoo chart response, skipping empty bars. */
/** Seconds in a Yahoo interval ("1m", "60m", "1d"…), or 0 if unknown. */
export function intervalSeconds(interval: string): number {
  const m = /^(\d+)(m|h|d)$/.exec(interval);
  if (!m) return 0;
  return Number(m[1]) * (m[2] === "m" ? 60 : m[2] === "h" ? 3600 : 86400);
}

/**
 * Candles from Yahoo's chart JSON. With the bar size (`step`, seconds) for intraday data, the
 * bars are made to match a broker's / TradingView's chart:
 * - the still-forming last bar Yahoo stamps with its quote time (e.g. 19:59 on an hourly
 *   chart) is folded into its own bar (19:00) instead of showing as an extra flat candle;
 * - each bar opens where the bar before it closed when they follow each other with no gap,
 *   as forex and other round-the-clock markets do (Yahoo's own intraday opens are often
 *   stale, which leaves thin bodies and long wicks). Gaps between sessions are kept.
 */
export function parseYahooOhlc(json: unknown, step = 0): Candle[] {
  const r = (json as { chart?: { result?: unknown[] } } | null)?.chart?.result?.[0] as
    | { timestamp?: number[]; indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[] }[] } }
    | undefined;
  const ts = r?.timestamp;
  const q = r?.indicators?.quote?.[0];
  if (!Array.isArray(ts) || !q) return [];
  const out: Candle[] = [];
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
  const intraday = step > 0 && step < 86400;
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (!ok(o) || !ok(h) || !ok(l) || !ok(c) || !Number.isFinite(ts[i])) continue;
    const t = intraday ? Math.floor(ts[i] / step) * step : ts[i];
    const last = out[out.length - 1];
    if (last && t < last.t) continue;
    if (last && t === last.t) {
      if (!intraday) continue;
      // A later quote inside the same bar: it extends that bar.
      last.h = Math.max(last.h, h, c);
      last.l = Math.min(last.l, l, c);
      last.c = c;
      continue;
    }
    const open = intraday && last && t - last.t === step ? last.c : o;
    out.push({ t, o: open, h: Math.max(h, o, c, open), l: Math.min(l, o, c, open), c });
  }
  return trimSpikes(out);
}

/**
 * Bad ticks: the free feed sometimes reports a high or low far outside the bar (a wick
 * 20 times the usual bar range and over 2% away), which squashes the chart's price scale
 * and can trigger alerts. Such wicks are cut back to the bar's body.
 */
export function trimSpikes(c: Candle[]): Candle[] {
  if (c.length < 20) return c;
  const ranges = c.map((k) => k.h - k.l).filter((r) => r > 0).sort((a, b) => a - b);
  const typical = ranges[Math.floor(ranges.length / 2)] ?? 0;
  if (typical <= 0) return c;
  for (const k of c) {
    const top = Math.max(k.o, k.c);
    const bottom = Math.min(k.o, k.c);
    if (k.h - top > Math.max(20 * typical, 0.02 * top)) k.h = top;
    if (bottom - k.l > Math.max(20 * typical, 0.02 * bottom)) k.l = bottom;
  }
  return c;
}

/** Merge bars into bigger buckets (e.g. H1 into H4), aligned to UTC midnight. */
export function aggregate(candles: Candle[], seconds: number): Candle[] {
  const out: Candle[] = [];
  for (const k of candles) {
    const t = Math.floor(k.t / seconds) * seconds;
    const last = out[out.length - 1];
    if (last && last.t === t) {
      last.h = Math.max(last.h, k.h);
      last.l = Math.min(last.l, k.l);
      last.c = k.c;
    } else out.push({ ...k, t });
  }
  return out;
}

export type Side = "buy" | "sell";

export interface BtTrade {
  id: string;
  side: Side;
  entry: number;
  sl: number; // current stop (can move to break-even)
  sl0: number; // stop when opened; 1R is measured from it
  tp: number | null;
  risk: number; // money at risk when opened
  openT: number;
  closeT?: number;
  exit?: number;
  result?: "tp" | "sl" | "be" | "manual";
  note?: string;
  /** Set while the order waits for price to reach `entry` (placed at `openT`). */
  pending?: "limit" | "stop";
  /** Live chart practice positions: drawn without a stop when none is set, with their $ P&L and size. */
  noStop?: boolean;
  usd?: number;
  lots?: number;
}

/**
 * Does this bar fill a pending order? Limits fill when price trades back to
 * the entry, stops when it breaks through it; a gap fills at the bar's open
 * (better for a limit, worse for a stop). Returns the fill price.
 */
export function fillInBar(tr: Pick<BtTrade, "side" | "entry" | "pending">, k: Candle): number | null {
  if (!tr.pending) return null;
  const buyLike = (tr.side === "buy") === (tr.pending === "limit"); // buy limit / sell stop fill on a dip
  if (buyLike) return k.l <= tr.entry ? Math.min(k.o, tr.entry) : null;
  return k.h >= tr.entry ? Math.max(k.o, tr.entry) : null;
}

/** Order type for a price: at the market, or a limit/stop waiting for price. */
export function orderKind(side: Side, entry: number, price: number, pip: number): "market" | "limit" | "stop" {
  if (Math.abs(entry - price) <= pip / 2) return "market";
  const below = entry < price;
  return side === "buy" ? (below ? "limit" : "stop") : below ? "stop" : "limit";
}

/** R multiple of a price move for a trade (1R = distance to the original stop). */
export function rMultiple(tr: Pick<BtTrade, "side" | "entry" | "sl0">, price: number): number {
  const dist = Math.abs(tr.entry - tr.sl0);
  if (dist === 0) return 0;
  return ((tr.side === "buy" ? price - tr.entry : tr.entry - price) / dist);
}

/** Pips gained by a price move. */
export function pipsOf(tr: Pick<BtTrade, "side" | "entry">, price: number, pip: number): number {
  return (tr.side === "buy" ? price - tr.entry : tr.entry - price) / pip;
}

/**
 * Does this bar close the trade? The stop is checked before the target when a
 * bar touches both, and a gap through a level fills at the bar's open.
 */
export function hitInBar(tr: BtTrade, k: Candle): { exit: number; result: "tp" | "sl" | "be" } | null {
  const slResult = tr.sl === tr.entry ? "be" : "sl";
  if (tr.side === "buy") {
    if (k.l <= tr.sl) return { exit: Math.min(k.o, tr.sl), result: slResult };
    if (tr.tp != null && k.h >= tr.tp) return { exit: Math.max(k.o, tr.tp), result: "tp" };
  } else {
    if (k.h >= tr.sl) return { exit: Math.max(k.o, tr.sl), result: slResult };
    if (tr.tp != null && k.l <= tr.tp) return { exit: Math.min(k.o, tr.tp), result: "tp" };
  }
  return null;
}

/** Money made or lost by a closed (or marked-to-price) trade. */
export function pnlOf(tr: BtTrade, price = tr.exit ?? tr.entry): number {
  return Math.round(rMultiple(tr, price) * tr.risk * 100) / 100;
}

export interface BtStats {
  trades: number;
  wins: number;
  losses: number;
  winRate: number; // 0..1
  net: number;
  balance: number;
  profitFactor: number | null;
  avgR: number;
  totalR: number;
  maxDrawdown: number; // 0..1 of peak balance
  best: number;
  worst: number;
  equity: { t: number; v: number }[];
}

/** Results of the closed trades, in the order they closed. */
export function backtestStats(trades: BtTrade[], startBalance: number): BtStats {
  const closed = trades.filter((t) => t.exit != null && t.closeT != null).sort((a, b) => a.closeT! - b.closeT!);
  let balance = startBalance;
  let peak = startBalance;
  let maxDd = 0;
  let gross = 0;
  let loss = 0;
  let totalR = 0;
  let wins = 0;
  let losses = 0;
  let best = 0;
  let worst = 0;
  const equity = [{ t: closed[0]?.openT ?? 0, v: startBalance }];
  for (const t of closed) {
    const p = pnlOf(t, t.exit!);
    totalR += rMultiple(t, t.exit!);
    balance += p;
    if (p > 0) { wins++; gross += p; } else if (p < 0) { losses++; loss -= p; }
    best = Math.max(best, p);
    worst = Math.min(worst, p);
    peak = Math.max(peak, balance);
    maxDd = Math.max(maxDd, peak > 0 ? (peak - balance) / peak : 0);
    equity.push({ t: t.closeT!, v: Math.round(balance * 100) / 100 });
  }
  const n = closed.length;
  return {
    trades: n,
    wins,
    losses,
    winRate: n ? wins / n : 0,
    net: Math.round((balance - startBalance) * 100) / 100,
    balance: Math.round(balance * 100) / 100,
    profitFactor: loss > 0 ? gross / loss : gross > 0 ? null : 0,
    avgR: n ? totalR / n : 0,
    totalR,
    maxDrawdown: maxDd,
    best,
    worst,
    equity,
  };
}

/** Keep only well-formed trades from a saved session (it comes back from the client). */
export function cleanTrades(raw: unknown): BtTrade[] | null {
  if (!Array.isArray(raw) || raw.length > 2000) return null;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const out: BtTrade[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== "object") return null;
    if (typeof r.id !== "string" || r.id.length > 40) return null;
    if (r.side !== "buy" && r.side !== "sell") return null;
    if (!num(r.entry) || !num(r.sl) || !num(r.risk) || !num(r.openT)) return null;
    if (r.tp != null && !num(r.tp)) return null;
    const t: BtTrade = { id: r.id, side: r.side, entry: r.entry as number, sl: r.sl as number, sl0: num(r.sl0) ? (r.sl0 as number) : (r.sl as number), tp: (r.tp as number | null) ?? null, risk: r.risk as number, openT: r.openT as number };
    if (r.exit != null) {
      if (!num(r.exit) || !num(r.closeT)) return null;
      t.exit = r.exit as number;
      t.closeT = r.closeT as number;
      t.result = (["tp", "sl", "be", "manual"] as const).find((x) => x === r.result) ?? "manual";
    }
    if (typeof r.note === "string") t.note = r.note.slice(0, 280);
    if ((r.pending === "limit" || r.pending === "stop") && t.exit == null) t.pending = r.pending;
    out.push(t);
  }
  return out;
}
