/**
 * Pure trading statistics for PipLedger.
 *
 * These functions take plain trade objects (no Prisma or React imports), so they
 * can run on the server, in the browser, or in tests.
 */

import { evaluateChecklist, type ChecklistAnswers } from "./checklist";

export type Direction = "LONG" | "SHORT" | "long" | "short";

/** The fields stats need. A Prisma Trade row satisfies this shape. */
export interface StatsTrade {
  id: string | number;
  direction: Direction | string;
  entryPrice: number;
  exitPrice?: number | null;
  stopLoss?: number | null;
  /** Realized P&L in account currency, already net of fees. */
  pnl?: number | null;
  /** Initial risk in account currency. When set, R = pnl / initialRisk. */
  initialRisk?: number | null;
  closedAt?: Date | string | null;
  /** True if the trader followed their plan, false if broken, null if not tagged. */
  followedPlan?: boolean | null;
  /** Broken-rule reasons, e.g. "moved-stop". */
  ruleBreaks?: string[] | null;
  /** Pre-trade checklist answers saved with the trade, if any. */
  checklist?: unknown;
}

export interface Summary {
  totalTrades: number;
  closedTrades: number;
  wins: number;
  losses: number;
  breakevens: number;
  /** Wins / closed trades, 0..1. Null when there are no closed trades. */
  winRate: number | null;
  netPnl: number;
  avgWin: number | null;
  avgLoss: number | null;
  /** Gross profit / gross loss. Null when there are no losses. */
  profitFactor: number | null;
  /** Average R across closed trades that have a measurable risk. */
  avgR: number | null;
  /** Expectancy in R per trade: winRate * avgWinR - lossRate * avgLossR. */
  expectancyR: number | null;
  /** Expectancy in account currency per trade (equals mean P&L). */
  expectancyUsd: number | null;
  /** Closed trades that contributed to the R figures. */
  tradesWithR: number;
}

export interface EquityPoint {
  tradeId: string | number;
  date: string;
  pnl: number;
  equity: number;
  /** Distance below the running peak, always <= 0. */
  drawdown: number;
}

export interface EquityCurve {
  points: EquityPoint[];
  startingBalance: number;
  finalEquity: number;
  /** Largest peak-to-trough drop in account currency, as a positive number. */
  maxDrawdown: number;
}

export interface DisciplineBreakdown {
  tagged: number;
  untagged: number;
  followed: number;
  broken: number;
  /** Followed / tagged, 0..1. Null when nothing is tagged. */
  adherenceRate: number | null;
  followedSummary: Summary;
  brokenSummary: Summary;
  /** Net P&L lost (or gained) on trades where rules were broken. */
  costOfBrokenRules: number;
  /** How often each broken-rule reason was tagged, most common first. */
  topRuleBreaks: { reason: string; count: number; netPnl: number }[];
}

const EPSILON = 1e-9;

export function isClosed(t: StatsTrade): boolean {
  return t.closedAt != null && (t.pnl != null || t.exitPrice != null);
}

function toTime(d: Date | string | null | undefined): number {
  if (d == null) return 0;
  return (d instanceof Date ? d : new Date(d)).getTime();
}

function toIso(d: Date | string | null | undefined): string {
  if (d == null) return "";
  return (d instanceof Date ? d : new Date(d)).toISOString();
}

function mean(xs: number[]): number | null {
  if (xs.length === 0) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/**
 * The trade's result in R (multiples of initial risk).
 * Uses net pnl / initialRisk when both exist; otherwise derives it from prices.
 * Returns null when risk is unknown or zero.
 */
export function rMultiple(t: StatsTrade): number | null {
  if (t.pnl != null && t.initialRisk != null && Math.abs(t.initialRisk) > EPSILON) {
    return netPnl(t) / Math.abs(t.initialRisk);
  }
  if (t.exitPrice == null || t.stopLoss == null) return null;
  const short = String(t.direction).toLowerCase() === "short";
  const risk = short ? t.stopLoss - t.entryPrice : t.entryPrice - t.stopLoss;
  if (risk <= EPSILON) return null;
  const reward = short ? t.entryPrice - t.exitPrice : t.exitPrice - t.entryPrice;
  return reward / risk;
}

/** Realized P&L (net of fees) in account currency; 0 when not recorded. */
export function netPnl(t: StatsTrade): number {
  return t.pnl ?? 0;
}

/** Classify a closed trade by P&L, or by R when P&L is missing. */
function outcome(t: StatsTrade): "win" | "loss" | "breakeven" {
  const value = t.pnl != null ? netPnl(t) : (rMultiple(t) ?? 0);
  if (value > EPSILON) return "win";
  if (value < -EPSILON) return "loss";
  return "breakeven";
}

export function summarize(trades: StatsTrade[]): Summary {
  const closed = trades.filter(isClosed);
  const wins = closed.filter((t) => outcome(t) === "win");
  const losses = closed.filter((t) => outcome(t) === "loss");
  const breakevens = closed.length - wins.length - losses.length;

  const winPnls = wins.map(netPnl);
  const lossPnls = losses.map(netPnl);
  const grossProfit = winPnls.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(lossPnls.reduce((a, b) => a + b, 0));

  const withR = closed
    .map((t) => ({ t, r: rMultiple(t) }))
    .filter((x): x is { t: StatsTrade; r: number } => x.r != null);
  const winRs = withR.filter((x) => x.r > EPSILON).map((x) => x.r);
  const lossRs = withR.filter((x) => x.r < -EPSILON).map((x) => Math.abs(x.r));

  let expectancyR: number | null = null;
  if (withR.length > 0) {
    const pWin = winRs.length / withR.length;
    const pLoss = lossRs.length / withR.length;
    expectancyR = pWin * (mean(winRs) ?? 0) - pLoss * (mean(lossRs) ?? 0);
  }

  return {
    totalTrades: trades.length,
    closedTrades: closed.length,
    wins: wins.length,
    losses: losses.length,
    breakevens,
    winRate: closed.length ? wins.length / closed.length : null,
    netPnl: closed.reduce((a, t) => a + netPnl(t), 0),
    avgWin: mean(winPnls),
    avgLoss: lossPnls.length ? -grossLoss / lossPnls.length : null,
    profitFactor: grossLoss > EPSILON ? grossProfit / grossLoss : null,
    avgR: mean(withR.map((x) => x.r)),
    expectancyR,
    expectancyUsd: mean(closed.map(netPnl)),
    tradesWithR: withR.length,
  };
}

/** Cumulative equity after each closed trade, ordered by close time. */
export function equityCurve(trades: StatsTrade[], startingBalance = 0): EquityCurve {
  const closed = trades
    .filter(isClosed)
    .slice()
    .sort((a, b) => toTime(a.closedAt) - toTime(b.closedAt));

  let equity = startingBalance;
  let peak = startingBalance;
  let maxDrawdown = 0;
  const points: EquityPoint[] = closed.map((t) => {
    const pnl = netPnl(t);
    equity += pnl;
    peak = Math.max(peak, equity);
    const drawdown = equity - peak;
    maxDrawdown = Math.max(maxDrawdown, -drawdown);
    return { tradeId: t.id, date: toIso(t.closedAt), pnl, equity, drawdown };
  });

  return { points, startingBalance, finalEquity: equity, maxDrawdown };
}

/** Compare results when rules were followed against when they were broken. */
export function disciplineBreakdown(trades: StatsTrade[]): DisciplineBreakdown {
  const followed = trades.filter((t) => t.followedPlan === true);
  const broken = trades.filter((t) => t.followedPlan === false);
  const tagged = followed.length + broken.length;
  const brokenSummary = summarize(broken);
  return {
    tagged,
    untagged: trades.length - tagged,
    followed: followed.length,
    broken: broken.length,
    adherenceRate: tagged ? followed.length / tagged : null,
    followedSummary: summarize(followed),
    brokenSummary,
    costOfBrokenRules: brokenSummary.netPnl,
    topRuleBreaks: countRuleBreaks(broken),
  };
}

function countRuleBreaks(trades: StatsTrade[]) {
  const byReason = new Map<string, { reason: string; count: number; netPnl: number }>();
  for (const t of trades) {
    for (const reason of new Set(t.ruleBreaks ?? [])) {
      const row = byReason.get(reason) ?? { reason, count: 0, netPnl: 0 };
      row.count += 1;
      if (isClosed(t)) row.netPnl += netPnl(t);
      byReason.set(reason, row);
    }
  }
  return [...byReason.values()].sort((a, b) => b.count - a.count || a.netPnl - b.netPnl);
}

export interface ChecklistBreakdown {
  /** Trades that have checklist answers saved. */
  recorded: number;
  passed: number;
  /** Passed / recorded, 0..1. Null when no trade has a checklist. */
  passRate: number | null;
  passedSummary: Summary;
  skippedSummary: Summary;
}

function asAnswers(v: unknown): ChecklistAnswers | null {
  if (v == null || typeof v !== "object" || Array.isArray(v)) return null;
  return v as ChecklistAnswers;
}

/** Compare results when every required pre-trade check was ticked against when one was skipped. */
export function checklistBreakdown(trades: StatsTrade[]): ChecklistBreakdown {
  const passed: StatsTrade[] = [];
  const skipped: StatsTrade[] = [];
  for (const t of trades) {
    const answers = asAnswers(t.checklist);
    if (!answers) continue;
    (evaluateChecklist(answers).passed ? passed : skipped).push(t);
  }
  const recorded = passed.length + skipped.length;
  return {
    recorded,
    passed: passed.length,
    passRate: recorded ? passed.length / recorded : null,
    passedSummary: summarize(passed),
    skippedSummary: summarize(skipped),
  };
}
