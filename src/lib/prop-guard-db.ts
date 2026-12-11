// Glue between database rows and the prop guard (keeps prop-guard.ts free of Prisma types).
import { isResetZone, propGuard, type Guard, type GuardRules } from "./prop-guard";

export interface AccountRules {
  name: string;
  startingBalance: number;
  profitTarget: number | null;
  maxDrawdown: number | null;
  dailyLossLimit: number | null;
  drawdownMode: string;
  resetZone: string;
  riskPercent: number | null;
}

export interface AccountTradeRow {
  account: string | null;
  pnl: number | null;
  openedAt: Date;
  closedAt: Date | null;
  initialRisk: number | null;
}

export function rulesOf(a: AccountRules): GuardRules {
  return {
    startingBalance: a.startingBalance,
    profitTarget: a.profitTarget,
    maxDrawdown: a.maxDrawdown,
    dailyLossLimit: a.dailyLossLimit,
    drawdownMode: a.drawdownMode === "trailing" ? "trailing" : "static",
    resetZone: isResetZone(a.resetZone) ? a.resetZone : "Europe/Prague",
    riskPercent: a.riskPercent,
  };
}

/** The guard for one account from all of the user's trades (only that account's count). */
export function guardFor(a: AccountRules, trades: AccountTradeRow[], now: Date): Guard {
  const mine = trades
    .filter((t) => (t.account ?? "").trim() === a.name)
    .map((t) => ({ pnl: t.pnl, openedAt: t.openedAt.toISOString(), closedAt: t.closedAt?.toISOString() ?? null, initialRisk: t.initialRisk }));
  return propGuard(rulesOf(a), mine, now);
}
