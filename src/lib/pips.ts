// Pip and P&L helpers.
// Pip size: 0.01 for JPY-quoted pairs, 0.1 for gold, 0.01 for silver, otherwise 0.0001.

export type Direction = "LONG" | "SHORT";

export function normalizePair(pair: string): string {
  return pair.replace(/[^A-Za-z]/g, "").toUpperCase();
}

export function pipSize(pair: string): number {
  const p = normalizePair(pair);
  if (p.endsWith("JPY")) return 0.01;
  if (p.startsWith("XAU")) return 0.1;
  if (p.startsWith("XAG")) return 0.01;
  return 0.0001;
}

// Units per 1.0 standard lot. FX is 100,000 units; metals use ounces.
const CONTRACT_SIZE: Record<string, number> = { XAU: 100, XAG: 5000 };

function contractSize(pair: string): number {
  return CONTRACT_SIZE[normalizePair(pair).slice(0, 3)] ?? 100_000;
}

/** Signed pip distance from `entry` to `exit`, positive when in the trade's favour. */
export function pipsBetween(pair: string, direction: Direction, entry: number, exit: number): number {
  const diff = direction === "LONG" ? exit - entry : entry - exit;
  return round(diff / pipSize(pair), 1);
}

/**
 * USD value of one pip for `lots` lots, for a USD account.
 * Exact when USD is the quote currency (EURUSD) or the base (USDJPY, using `price`).
 * For crosses (EURGBP) pass `quoteToUsd`, the USD price of one unit of the quote
 * currency; without it the value is unknown and null is returned.
 */
export function pipValueUsd(pair: string, lots: number, price: number, quoteToUsd?: number): number | null {
  const p = normalizePair(pair);
  const perLotInQuote = contractSize(p) * pipSize(p);
  const base = p.slice(0, 3);
  const quote = p.slice(3, 6);
  let rate: number | undefined;
  if (quote === "USD") rate = 1;
  else if (base === "USD") rate = price > 0 ? 1 / price : undefined;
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
