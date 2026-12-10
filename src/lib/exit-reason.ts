// How a trade closed: take profit hit, stop loss hit, break-even or closed by hand.
import { pipSize } from "./pips";

export const EXIT_REASONS = ["TP", "SL", "BE", "MANUAL"] as const;
export type ExitReason = (typeof EXIT_REASONS)[number];
export const isExitReason = (v: unknown): v is ExitReason => typeof v === "string" && (EXIT_REASONS as readonly string[]).includes(v);

export const EXIT_LABELS: Record<ExitReason, string> = {
  TP: "Take profit hit",
  SL: "Stop loss hit",
  BE: "Break-even",
  MANUAL: "Closed manually",
};
export const EXIT_SHORT: Record<ExitReason, string> = { TP: "TP", SL: "SL", BE: "BE", MANUAL: "Manual" };

/** Best guess from the prices when the trader didn't say: within a pip of TP, SL or entry. */
export function inferExitReason(t: { pair: string; entryPrice: number; exitPrice: number; stopLoss: number | null; takeProfit: number | null }): ExitReason {
  const tol = pipSize(t.pair) * 1.01;
  const near = (a: number | null) => a != null && Math.abs(t.exitPrice - a) <= tol;
  if (near(t.takeProfit)) return "TP";
  if (near(t.entryPrice)) return "BE";
  if (near(t.stopLoss)) return "SL";
  return "MANUAL";
}

export interface ExitBreakdownRow { reason: ExitReason; count: number; share: number; netPnl: number }

/** How closed trades ended, with the P&L of each group. */
export function exitBreakdown(trades: { status: string; exitReason?: string | null; pnl: number | null }[]): { total: number; rows: ExitBreakdownRow[] } {
  const closed = trades.filter((t) => t.status === "CLOSED" && isExitReason(t.exitReason));
  const rows = EXIT_REASONS.map((reason) => {
    const group = closed.filter((t) => t.exitReason === reason);
    return { reason, count: group.length, share: closed.length ? group.length / closed.length : 0, netPnl: Math.round(group.reduce((a, t) => a + (t.pnl ?? 0), 0) * 100) / 100 };
  });
  return { total: closed.length, rows };
}
