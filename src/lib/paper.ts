// Paper trading by PipLedger: simulated orders on the live chart, filled at market prices.
// Pure rules here (sizes, fills, stops, P&L); the database and prices are in paper-run.ts.
import { instrument } from "./instruments";
import type { Candle } from "./backtest";

export type PaperSide = "buy" | "sell";
export type PaperType = "market" | "limit" | "stop";
export type PaperStatus = "pending" | "open" | "closed" | "cancelled";

export interface PaperPos {
  id: string;
  symbol: string;
  side: PaperSide;
  lots: number;
  type: PaperType;
  price: number | null; // limit / stop trigger
  entry: number | null; // fill price
  sl: number | null;
  tp: number | null;
  status: PaperStatus;
  createdAt: number; // unix seconds
  openedAt: number | null;
  closedAt: number | null;
  exit: number | null;
  pnl: number | null; // USD, once closed
  reason: "tp" | "sl" | "manual" | null;
}

export const START_BALANCES = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 1_000_000];
export const DEFAULT_BALANCE = 100_000;
export const MAX_ACCOUNTS = 5;
export const MAX_OPEN = 50;
export const MIN_LOTS = 0.01;
export const MAX_LOTS = 100;

/** Lots rounded to 0.01, or null when out of range. */
export function cleanLots(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n * 100) / 100;
  return r >= MIN_LOTS && r <= MAX_LOTS ? r : null;
}

/** Can this market be paper traded (a known contract size)? */
export const tradable = (symbol: string) => instrument(symbol).contract != null;

/** Currency the market is quoted in, when a USD rate is needed for its P&L (null: none needed). */
export function quoteNeedingRate(symbol: string): string | null {
  const ins = instrument(symbol);
  if (ins.quote === "USD") return null;
  if (ins.kind === "forex" && ins.symbol.startsWith("USD")) return null; // priced from the pair itself
  return ins.quote;
}

/**
 * USD profit or loss of `lots` from `entry` to `exit`. `quoteToUsd` is the USD price of one unit
 * of the quote currency (needed for EURGBP, GER40…); null when it can't be valued.
 */
export function pnlUsd(symbol: string, side: PaperSide, lots: number, entry: number, exit: number, quoteToUsd?: number | null): number | null {
  const ins = instrument(symbol);
  if (ins.contract == null) return null;
  const move = (side === "buy" ? exit - entry : entry - exit) * ins.contract * lots; // in the quote currency
  let rate: number | null | undefined;
  if (ins.quote === "USD") rate = 1;
  else if (ins.kind === "forex" && ins.symbol.startsWith("USD")) rate = exit > 0 ? 1 / exit : null;
  else rate = quoteToUsd;
  if (!rate || !Number.isFinite(rate)) return null;
  return Math.round(move * rate * 100) / 100;
}

/** Are stop and target on the right side of a price for this side? */
export function levelsOk(side: PaperSide, at: number, sl: number | null, tp: number | null): string | null {
  if (sl != null && (side === "buy" ? sl >= at : sl <= at)) return side === "buy" ? "The stop loss must be below the entry." : "The stop loss must be above the entry.";
  if (tp != null && (side === "buy" ? tp <= at : tp >= at)) return side === "buy" ? "The take profit must be above the entry." : "The take profit must be below the entry.";
  return null;
}

/**
 * A pending order at this price, the way platforms place it from the chart:
 * a buy below the market (or a sell above it) waits as a limit, the other side as a stop.
 */
export function pendingType(side: PaperSide, price: number, now: number): "limit" | "stop" {
  if (price === now) return "limit";
  return (side === "buy" ? price < now : price > now) ? "limit" : "stop";
}

/** For a limit or stop order: is the trigger on the right side of the current price? */
export function triggerOk(side: PaperSide, type: PaperType, price: number, now: number): string | null {
  if (type === "limit" && (side === "buy" ? price >= now : price <= now)) return side === "buy" ? "A buy limit goes below the current price." : "A sell limit goes above the current price.";
  if (type === "stop" && (side === "buy" ? price <= now : price >= now)) return side === "buy" ? "A buy stop goes above the current price." : "A sell stop goes below the current price.";
  return null;
}

/**
 * Walk a pending or open position through the 1-minute candles that closed after `since`:
 * a pending order fills when price reaches its trigger, then the stop or target closes it.
 * A candle that touches both the stop and the target counts as the stop (the cautious read).
 * Returns the position as it stands after those candles.
 */
export function advance(p: PaperPos, candles: Candle[], since: number): PaperPos {
  let q = { ...p };
  for (const k of candles) {
    if (k.t < since) continue;
    if (q.status === "pending" && q.price != null) {
      const hit = q.type === "limit"
        ? (q.side === "buy" ? k.l <= q.price : k.h >= q.price)
        : (q.side === "buy" ? k.h >= q.price : k.l <= q.price);
      if (!hit) continue;
      // A gap through a stop order fills at the open; otherwise at the trigger.
      const gap = q.type === "stop" && (q.side === "buy" ? k.o > q.price : k.o < q.price);
      q = { ...q, status: "open", entry: gap ? k.o : q.price, openedAt: k.t };
    }
    if (q.status === "open" && q.entry != null) {
      const hitSl = q.sl != null && (q.side === "buy" ? k.l <= q.sl : k.h >= q.sl);
      const hitTp = q.tp != null && (q.side === "buy" ? k.h >= q.tp : k.l <= q.tp);
      if (hitSl) return { ...q, status: "closed", exit: q.sl, closedAt: k.t + 60, reason: "sl" };
      if (hitTp) return { ...q, status: "closed", exit: q.tp, closedAt: k.t + 60, reason: "tp" };
    }
  }
  return q;
}

/** Balance, equity and open P&L of an account from its positions and the latest prices. */
export function summary(balance: number, positions: PaperPos[], price: (symbol: string) => number | null, rate: (symbol: string) => number | null, todayStart: number) {
  let open = 0;
  let today = 0;
  for (const p of positions) {
    if (p.status === "open" && p.entry != null) {
      const now = price(p.symbol);
      const v = now == null ? null : pnlUsd(p.symbol, p.side, p.lots, p.entry, now, rate(p.symbol));
      if (v != null) { open += v; today += v; }
    }
    if (p.status === "closed" && p.pnl != null && (p.closedAt ?? 0) >= todayStart) today += p.pnl;
  }
  return { balance, equity: Math.round((balance + open) * 100) / 100, open: Math.round(open * 100) / 100, today: Math.round(today * 100) / 100 };
}

/** Lots that risk `riskUsd` between `entry` and `sl` (rounded down to 0.01), or null. */
export function lotsForRisk(symbol: string, side: PaperSide, entry: number, sl: number, riskUsd: number, quoteToUsd?: number | null): number | null {
  const per = pnlUsd(symbol, side, 1, entry, sl, quoteToUsd);
  if (per == null || per >= 0) return null;
  const lots = Math.floor((riskUsd / -per) * 100) / 100;
  return lots >= MIN_LOTS ? Math.min(lots, MAX_LOTS) : null;
}
