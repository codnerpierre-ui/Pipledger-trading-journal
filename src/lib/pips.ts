// Pip and P&L helpers for any instrument: forex, metals, energy, indices, crypto, futures.
// Sizes come from the instrument catalogue (lib/instruments).
import { instrument } from "./instruments";

export type Direction = "LONG" | "SHORT";

/** The symbol stored on a trade: "eur/usd" → "EURUSD", "crude oil" → "USOIL", "US100.cash" → "NAS100". */
export function normalizePair(pair: string): string {
  return instrument(pair).symbol;
}

/** One pip: 0.0001 for most FX, 0.01 for JPY pairs, 0.1 for gold, a point for indices. */
export function pipSize(pair: string): number {
  return instrument(pair).pip;
}

/** Signed pip distance from `entry` to `exit`, positive when in the trade's favour. */
export function pipsBetween(pair: string, direction: Direction, entry: number, exit: number): number {
  const diff = direction === "LONG" ? exit - entry : entry - exit;
  return round(diff / pipSize(pair), 1);
}

/**
 * USD value of one pip for `lots` lots, for a USD account.
 * Exact when the price is in USD (EURUSD, XAUUSD, USOIL, NAS100, BTCUSD) or USD is
 * the base (USDJPY, using `price`). Otherwise (EURGBP, GER40) pass `quoteToUsd`, the
 * USD price of one unit of the quote currency; without it, or for a symbol we don't
 * know the contract size of, the value is unknown and null is returned.
 */
export function pipValueUsd(pair: string, lots: number, price: number, quoteToUsd?: number): number | null {
  const ins = instrument(pair);
  if (ins.contract == null) return null; // unknown contract size: the trader types the P&L
  const perLotInQuote = ins.contract * ins.pip;
  let rate: number | undefined;
  if (ins.quote === "USD") rate = 1;
  else if (ins.kind === "forex" && ins.symbol.startsWith("USD")) rate = price > 0 ? 1 / price : undefined;
  else rate = quoteToUsd;
  if (!rate || !Number.isFinite(rate)) return null;
  return perLotInQuote * lots * rate;
}

export interface PnlInput {
  pair: string;
  direction: Direction;
  entryPrice: number;
  exitPrice?: number | null;
  stopLoss?: number | null;
  lotSize: number;
  quoteToUsd?: number;
}

/** Gross P&L (before fees) in pips and USD. Nulls while the trade is open. */
export function computePnl(t: PnlInput): { pnlPips: number | null; pnlUsd: number | null } {
  if (t.exitPrice == null) return { pnlPips: null, pnlUsd: null };
  const pnlPips = pipsBetween(t.pair, t.direction, t.entryPrice, t.exitPrice);
  const pv = pipValueUsd(t.pair, t.lotSize, t.exitPrice, t.quoteToUsd);
  return { pnlPips, pnlUsd: pv == null ? null : round(pnlPips * pv, 2) };
}

/** Money at risk from entry to stop loss, in USD (positive), or null if unknown. */
export function riskUsd(t: PnlInput): number | null {
  if (t.stopLoss == null) return null;
  const pips = Math.abs(pipsBetween(t.pair, t.direction, t.entryPrice, t.stopLoss));
  const pv = pipValueUsd(t.pair, t.lotSize, t.entryPrice, t.quoteToUsd);
  return pv == null ? null : round(pips * pv, 2);
}

export function round(n: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}
