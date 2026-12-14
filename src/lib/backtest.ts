// Manual bar-by-bar replay backtesting: instruments, candles and trade maths.

/** A price bar; `v` is its volume when the feed has one (Yahoo has none for forex). */
export interface Candle { t: number; o: number; h: number; l: number; c: number; v?: number }

export interface BtInstrument { id: string; label: string; yahoo: string; pip: number; digits: number; group: string; tv?: string }

const fx = (pairs: string[], pip: number, digits: number): BtInstrument[] =>
  pairs.map((p) => ({ id: p, label: `${p.slice(0, 3)}/${p.slice(3)}`, yahoo: `${p}=X`, pip, digits, group: "Forex", tv: `OANDA:${p}` }));
const stocks = (list: [string, string][], group: "Stocks" | "ETFs"): BtInstrument[] =>
  list.map(([id, label]) => ({ id, label, yahoo: id, pip: 0.01, digits: 2, group, tv: id }));
const coin = (id: string, label: string, yahoo: string, pip: number, digits: number, group = "Crypto"): BtInstrument =>
  ({ id, label, yahoo, pip, digits, group, tv: `COINBASE:${id}` });

/** Markets for the live chart and the replay (Yahoo symbols; TradingView tickers for its widget). */
export const BT_INSTRUMENTS: BtInstrument[] = [
  ...fx(["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDCAD", "USDCHF", "EURGBP", "EURCHF", "EURAUD", "EURNZD", "EURCAD", "GBPAUD", "GBPCAD", "GBPCHF", "GBPNZD",
    "AUDCAD", "AUDCHF", "AUDNZD", "NZDCAD", "NZDCHF", "CADCHF", "USDSGD", "USDNOK", "USDSEK", "EURNOK", "EURSEK", "USDPLN", "EURPLN", "USDZAR", "USDMXN", "USDTRY"], 0.0001, 5),
  ...fx(["USDJPY", "EURJPY", "GBPJPY", "AUDJPY", "NZDJPY", "CADJPY", "CHFJPY"], 0.01, 3),
  { id: "DXY", label: "US Dollar Index", yahoo: "DX-Y.NYB", pip: 0.01, digits: 3, group: "Indices", tv: "TVC:DXY" },
  { id: "SPX500", label: "S&P 500", yahoo: "^GSPC", pip: 1, digits: 2, group: "Indices", tv: "OANDA:SPX500USD" },
  { id: "NAS100", label: "Nasdaq 100", yahoo: "^NDX", pip: 1, digits: 2, group: "Indices", tv: "OANDA:NAS100USD" },
  { id: "US30", label: "Dow Jones", yahoo: "^DJI", pip: 1, digits: 2, group: "Indices", tv: "OANDA:US30USD" },
  { id: "US2000", label: "Russell 2000", yahoo: "^RUT", pip: 1, digits: 2, group: "Indices", tv: "TVC:RUT" },
  { id: "VIX", label: "Volatility Index (VIX)", yahoo: "^VIX", pip: 0.01, digits: 2, group: "Indices", tv: "TVC:VIX" },
  { id: "GER40", label: "DAX", yahoo: "^GDAXI", pip: 1, digits: 2, group: "Indices", tv: "OANDA:DE30EUR" },
  { id: "UK100", label: "FTSE 100", yahoo: "^FTSE", pip: 1, digits: 2, group: "Indices", tv: "OANDA:UK100GBP" },
  { id: "FRA40", label: "CAC 40", yahoo: "^FCHI", pip: 1, digits: 2, group: "Indices", tv: "OANDA:FR40EUR" },
  { id: "EU50", label: "Euro Stoxx 50", yahoo: "^STOXX50E", pip: 1, digits: 2, group: "Indices", tv: "OANDA:EU50EUR" },
  { id: "JP225", label: "Nikkei 225", yahoo: "^N225", pip: 1, digits: 2, group: "Indices", tv: "OANDA:JP225USD" },
  { id: "HK50", label: "Hang Seng", yahoo: "^HSI", pip: 1, digits: 2, group: "Indices", tv: "OANDA:HK33HKD" },
  { id: "AUS200", label: "ASX 200", yahoo: "^AXJO", pip: 1, digits: 2, group: "Indices", tv: "OANDA:AU200AUD" },
  { id: "XAUUSD", label: "Gold (XAU/USD)", yahoo: "GC=F", pip: 0.1, digits: 2, group: "Commodities", tv: "OANDA:XAUUSD" },
  { id: "XAGUSD", label: "Silver (XAG/USD)", yahoo: "SI=F", pip: 0.01, digits: 3, group: "Commodities", tv: "OANDA:XAGUSD" },
  { id: "XPTUSD", label: "Platinum", yahoo: "PL=F", pip: 0.1, digits: 2, group: "Commodities", tv: "OANDA:XPTUSD" },
  { id: "USOIL", label: "WTI crude oil", yahoo: "CL=F", pip: 0.01, digits: 2, group: "Commodities", tv: "TVC:USOIL" },
  { id: "UKOIL", label: "Brent crude oil", yahoo: "BZ=F", pip: 0.01, digits: 2, group: "Commodities", tv: "TVC:UKOIL" },
  { id: "NATGAS", label: "Natural gas", yahoo: "NG=F", pip: 0.001, digits: 3, group: "Commodities", tv: "OANDA:NATGASUSD" },
  { id: "COPPER", label: "Copper", yahoo: "HG=F", pip: 0.001, digits: 4, group: "Commodities", tv: "OANDA:XCUUSD" },
  coin("BTCUSD", "Bitcoin", "BTC-USD", 1, 2),
  coin("ETHUSD", "Ethereum", "ETH-USD", 0.1, 2),
  coin("SOLUSD", "Solana", "SOL-USD", 0.01, 2),
  coin("XRPUSD", "XRP", "XRP-USD", 0.0001, 4),
  coin("BNBUSD", "BNB", "BNB-USD", 0.1, 2),
  coin("ADAUSD", "Cardano", "ADA-USD", 0.0001, 4),
  coin("LTCUSD", "Litecoin", "LTC-USD", 0.01, 2),
  coin("AVAXUSD", "Avalanche", "AVAX-USD", 0.01, 2),
  coin("LINKUSD", "Chainlink", "LINK-USD", 0.001, 3),
  coin("DOTUSD", "Polkadot", "DOT-USD", 0.001, 3),
  coin("DOGEUSD", "Dogecoin", "DOGE-USD", 0.00001, 5, "Memecoins"),
  coin("SHIBUSD", "Shiba Inu", "SHIB-USD", 0.00000001, 8, "Memecoins"),
  coin("PEPEUSD", "Pepe", "PEPE24478-USD", 0.000000001, 9, "Memecoins"),
  ...stocks([["AAPL", "Apple"], ["MSFT", "Microsoft"], ["NVDA", "NVIDIA"], ["AMZN", "Amazon"], ["GOOGL", "Alphabet (Google)"], ["META", "Meta Platforms"],
    ["TSLA", "Tesla"], ["NFLX", "Netflix"], ["AMD", "AMD"], ["INTC", "Intel"], ["AVGO", "Broadcom"], ["PLTR", "Palantir"], ["COIN", "Coinbase"],
    ["JPM", "JPMorgan Chase"], ["BAC", "Bank of America"], ["V", "Visa"], ["MA", "Mastercard"], ["DIS", "Walt Disney"], ["KO", "Coca-Cola"],
    ["PEP", "PepsiCo"], ["WMT", "Walmart"], ["BA", "Boeing"], ["NKE", "Nike"], ["XOM", "Exxon Mobil"]], "Stocks"),
  ...stocks([["SPY", "SPDR S&P 500 ETF"], ["QQQ", "Invesco QQQ (Nasdaq 100)"], ["VOO", "Vanguard S&P 500 ETF"], ["IVV", "iShares Core S&P 500 ETF"],
    ["DIA", "SPDR Dow Jones ETF"], ["IWM", "iShares Russell 2000 ETF"], ["GLD", "SPDR Gold Shares"], ["SLV", "iShares Silver Trust"],
    ["USO", "United States Oil Fund"], ["TLT", "iShares 20+ Year Treasury Bond"], ["EEM", "iShares MSCI Emerging Markets"], ["ARKK", "ARK Innovation ETF"]], "ETFs"),
  { id: "ES", label: "E-mini S&P 500 future", yahoo: "ES=F", pip: 0.25, digits: 2, group: "Futures", tv: "CME_MINI:ES1!" },
  { id: "NQ", label: "E-mini Nasdaq 100 future", yahoo: "NQ=F", pip: 0.25, digits: 2, group: "Futures", tv: "CME_MINI:NQ1!" },
  { id: "YM", label: "E-mini Dow future", yahoo: "YM=F", pip: 1, digits: 0, group: "Futures", tv: "CBOT_MINI:YM1!" },
  { id: "RTY", label: "E-mini Russell 2000 future", yahoo: "RTY=F", pip: 0.1, digits: 1, group: "Futures", tv: "CME_MINI:RTY1!" },
  { id: "GC", label: "Gold future", yahoo: "GC=F", pip: 0.1, digits: 1, group: "Futures", tv: "COMEX:GC1!" },
  { id: "SI", label: "Silver future", yahoo: "SI=F", pip: 0.005, digits: 3, group: "Futures", tv: "COMEX:SI1!" },
  { id: "CL", label: "Crude oil future", yahoo: "CL=F", pip: 0.01, digits: 2, group: "Futures", tv: "NYMEX:CL1!" },
  { id: "NG", label: "Natural gas future", yahoo: "NG=F", pip: 0.001, digits: 3, group: "Futures", tv: "NYMEX:NG1!" },
];
export const BT_BY_ID = new Map(BT_INSTRUMENTS.map((i) => [i.id, i]));

/**
 * Oldest replay start (unix seconds) for a timeframe. Yahoo keeps 1-hour bars for about two years
 * and smaller ones for weeks; with a linked broker (`deep`), intraday replays can start in 2015.
 */
export function historyOldest(tf: BtTimeframe, deep = false, now = Date.now() / 1000): number {
  const spec = BT_TIMEFRAMES[tf];
  const yahoo = Math.floor(now) - spec.maxAgeDays * 86400;
  if (spec.seconds >= 86400 || !deep) return yahoo;
  return Math.min(yahoo, Date.UTC(2015, 0, 1) / 1000);
}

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
 * With `chain` (forex), daily, weekly and monthly bars also open at the previous bar's close:
 * Yahoo's daily forex bars often carry the close as their open, which draws every candle as a
 * flat dash instead of the body a broker's chart shows.
 */
export function parseYahooOhlc(json: unknown, step = 0, chain = false): Candle[] {
  const r = (json as { chart?: { result?: unknown[] } } | null)?.chart?.result?.[0] as
    | { timestamp?: number[]; indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[]; volume?: (number | null)[] }[] } }
    | undefined;
  const ts = r?.timestamp;
  const q = r?.indicators?.quote?.[0];
  if (!Array.isArray(ts) || !q) return [];
  const out: Candle[] = [];
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
  const intraday = step > 0 && step < 86400;
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    const vol = q.volume?.[i];
    const v = typeof vol === "number" && Number.isFinite(vol) && vol > 0 ? vol : 0;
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
      if (v) last.v = (last.v ?? 0) + v;
      continue;
    }
    const open = last && (intraday ? t - last.t === step : chain) ? last.c : o;
    out.push({ t, o: open, h: Math.max(h, o, c, open), l: Math.min(l, o, c, open), c, ...(v ? { v } : {}) });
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
      if (k.v) last.v = (last.v ?? 0) + k.v;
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
  /** Share of the original position this record holds after partial closes (0–1; absent = all of it). */
  part?: number;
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

/**
 * Close `pct` percent of an open trade at `price`: the closed piece becomes its own record (with
 * that share of the risk), the rest stays open. 100% (or what would leave a sliver) closes it all.
 */
export function splitTrade(t: BtTrade, pct: number, price: number, time: number, id: string): BtTrade[] {
  if (t.exit != null || t.pending || !(pct > 0)) return [t];
  const f = Math.min(1, pct / 100);
  const whole = t.part ?? 1;
  if (f >= 0.995 || whole * (1 - f) < 0.005) return [{ ...t, exit: price, closeT: time, result: "manual" }];
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const share = (v: number) => Math.round(v * 10000) / 10000;
  const closed: BtTrade = { ...t, id, risk: r2(t.risk * f), part: share(whole * f), exit: price, closeT: time, result: "manual" };
  const rest: BtTrade = { ...t, risk: r2(t.risk - closed.risk), part: share(whole * (1 - f)) };
  return [rest, closed];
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
    if (num(r.part) && (r.part as number) > 0 && (r.part as number) < 1) t.part = r.part as number;
    if ((r.pending === "limit" || r.pending === "stop") && t.exit == null) t.pending = r.pending;
    out.push(t);
  }
  return out;
}
