// Live chart: which markets, how much history per timeframe, and journal trades drawn on it.
import { BT_BY_ID, BT_TIMEFRAMES, type BtInstrument, type BtTimeframe, type BtTrade } from "./backtest";

const DAY = 86400;

/** History loaded per timeframe (about 1,500–3,000 bars) and how often it refreshes. */
export const LIVE_TF: Record<BtTimeframe, { lookbackDays: number; refreshMs: number; cacheSeconds: number }> = {
  M1: { lookbackDays: 2, refreshMs: 10_000, cacheSeconds: 5 },
  M3: { lookbackDays: 4, refreshMs: 10_000, cacheSeconds: 5 },
  M5: { lookbackDays: 8, refreshMs: 15_000, cacheSeconds: 10 },
  M15: { lookbackDays: 21, refreshMs: 30_000, cacheSeconds: 20 },
  M30: { lookbackDays: 40, refreshMs: 30_000, cacheSeconds: 20 },
  M45: { lookbackDays: 55, refreshMs: 30_000, cacheSeconds: 20 },
  H1: { lookbackDays: 110, refreshMs: 30_000, cacheSeconds: 20 },
  H2: { lookbackDays: 220, refreshMs: 45_000, cacheSeconds: 30 },
  H3: { lookbackDays: 330, refreshMs: 45_000, cacheSeconds: 30 },
  H4: { lookbackDays: 450, refreshMs: 60_000, cacheSeconds: 45 },
  D1: { lookbackDays: 3650, refreshMs: 60_000, cacheSeconds: 60 },
  W1: { lookbackDays: 365 * 20, refreshMs: 300_000, cacheSeconds: 300 },
  MN: { lookbackDays: 365 * 30, refreshMs: 600_000, cacheSeconds: 600 },
};
export const LIVE_TFS = Object.keys(LIVE_TF) as BtTimeframe[];

/** A market for the chart: a backtest instrument, or any 6-letter forex pair Yahoo quotes. */
/**
 * Whether the market's trading hours say it is open now (New York time): forex runs from Sunday
 * 17:00 to Friday 17:00; metals, oil and futures from Sunday 18:00 to Friday 17:00 with a daily
 * break 17:00–18:00; crypto never closes. null for markets with exchange hours (stocks, indices),
 * where the latest candle tells.
 */
export function sessionOpen(inst: BtInstrument, nowSec: number): boolean | null {
  const g = inst.group;
  if (g === "Crypto" || g === "Memecoins") return true;
  const fx = g === "Forex";
  if (!fx && g !== "Commodities" && g !== "Futures") return null;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(nowSec * 1000));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const mins = Number(get("hour")) * 60 + Number(get("minute"));
  if (day < 0 || !Number.isFinite(mins)) return null;
  if (day === 6) return false;
  if (day === 5) return mins < 17 * 60;
  if (day === 0) return mins >= (fx ? 17 : 18) * 60;
  return fx || mins < 17 * 60 || mins >= 18 * 60;
}

export function chartInstrument(symbol: string): BtInstrument | null {
  const id = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const known = BT_BY_ID.get(id);
  if (known) return known;
  if (!/^[A-Z]{6}$/.test(id)) return null;
  const jpy = id.endsWith("JPY");
  return { id, label: `${id.slice(0, 3)}/${id.slice(3)}`, yahoo: `${id}=X`, pip: jpy ? 0.01 : 0.0001, digits: jpy ? 3 : 5, group: "Forex" };
}

/** Start of the history to load: the timeframe's usual window, reaching back to `focus` when asked (whole days, so URLs cache). */
export function historyFrom(tf: BtTimeframe, nowSec: number, focusSec?: number | null): number {
  const oldest = nowSec - BT_TIMEFRAMES[tf].maxAgeDays * DAY;
  let from = nowSec - LIVE_TF[tf].lookbackDays * DAY;
  if (focusSec != null && focusSec - 2 * DAY < from) from = focusSec - Math.max(2, LIVE_TF[tf].lookbackDays / 4) * DAY;
  return Math.max(oldest, Math.floor(from / DAY) * DAY);
}

/**
 * Fold the latest 1-minute candle into the chart's bars, so the last candle moves between full
 * refreshes: it extends the current bar, or starts the next one when its minute is past it.
 */
export function mergeTick<C extends { t: number; o: number; h: number; l: number; c: number }>(cs: C[], k: C | undefined, step: number): C[] {
  const last = cs[cs.length - 1];
  if (!last || !k) return cs;
  // step <= 0 (weekly, monthly bars): only the current bar moves; the full refresh starts new ones.
  const t = step > 0 ? Math.floor(k.t / step) * step : Math.max(last.t, k.t);
  if (t < last.t) return cs;
  if (t === last.t || step <= 0) {
    if (k.c === last.c && k.h <= last.h && k.l >= last.l) return cs;
    return [...cs.slice(0, -1), { ...last, c: k.c, h: Math.max(last.h, k.h, k.c), l: Math.min(last.l, k.l, k.c) }];
  }
  return [...cs, { ...k, t, o: last.c, h: Math.max(k.h, last.c), l: Math.min(k.l, last.c), c: k.c }];
}

/** A timeframe that shows a trade well and still has data that far back. */
export function pickTimeframe(openSec: number, closeSec: number | null, nowSec: number): BtTimeframe {
  const span = Math.max(60, (closeSec ?? nowSec) - openSec);
  const age = nowSec - openSec;
  const fits = (tf: BtTimeframe) => age < (BT_TIMEFRAMES[tf].maxAgeDays - 1) * DAY;
  const wanted: BtTimeframe = span < 2 * 3600 ? "M5" : span < DAY ? "M15" : span < 5 * DAY ? "H1" : span < 30 * DAY ? "H4" : "D1";
  const order: BtTimeframe[] = ["M1", "M5", "M15", "H1", "H4", "D1"];
  for (const tf of order.slice(order.indexOf(wanted))) if (fits(tf)) return tf;
  return "D1";
}

export interface JournalTradeLite {
  id: string;
  pair: string;
  direction: "LONG" | "SHORT";
  status: "OPEN" | "CLOSED";
  entryPrice: number;
  exitPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: string;
  closedAt: string | null;
  pnl: number | null;
}

/** A journal trade in the chart's trade shape. With no stop, a 10-pip stand-in keeps win/loss colours right. */
export function toChartTrade(t: JournalTradeLite, pip: number): BtTrade {
  const side = t.direction === "LONG" ? "buy" : "sell";
  const dir = side === "buy" ? 1 : -1;
  const sl = t.stopLoss ?? +(t.entryPrice - dir * pip * 10).toFixed(8);
  const closed = t.status === "CLOSED" && t.exitPrice != null && t.closedAt != null;
  return {
    id: t.id,
    side,
    entry: t.entryPrice,
    sl,
    sl0: sl,
    tp: t.takeProfit,
    risk: 0,
    openT: Math.floor(Date.parse(t.openedAt) / 1000),
    ...(closed ? { exit: t.exitPrice!, closeT: Math.floor(Date.parse(t.closedAt!) / 1000) } : {}),
  };
}

/* ── TradingView widget ────────────────────────────────────────────── */

/** TradingView ticker for a chart market (the feed its free widget can show). */
export const tvSymbol = (id: string) => BT_BY_ID.get(id)?.tv ?? `OANDA:${id}`;
export const TV_INTERVAL: Record<BtTimeframe, string> = { M1: "1", M3: "3", M5: "5", M15: "15", M30: "30", M45: "45", H1: "60", H2: "120", H3: "180", H4: "240", D1: "D", W1: "W", MN: "M" };

/**
 * A full refresh of the candles, keeping what the live ticks already built: a forming bar the
 * refresh doesn't have yet (the feed lags a little) stays, and the same bar keeps its live close.
 */
export function keepLive<C extends { t: number; o: number; h: number; l: number; c: number }>(fetched: C[], prev: C[]): C[] {
  const lf = fetched[fetched.length - 1];
  const lp = prev[prev.length - 1];
  if (!lf || !lp) return fetched.length ? fetched : prev;
  if (lp.t > lf.t) return [...fetched, ...prev.filter((k) => k.t > lf.t)];
  if (lp.t === lf.t) return [...fetched.slice(0, -1), { ...lf, h: Math.max(lf.h, lp.h), l: Math.min(lf.l, lp.l), c: lp.c }];
  return fetched;
}
