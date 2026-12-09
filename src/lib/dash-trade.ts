import { evaluateChecklist, type ChecklistAnswers } from "./checklist";
import type { DashTrade } from "./dashboard";

/** The Trade columns the dashboard reads. A Prisma Trade row satisfies this. */
export interface TradeRow {
  id: string;
  pair: string;
  direction: "LONG" | "SHORT";
  entryPrice: number;
  exitPrice: number | null;
  stopLoss: number | null;
  lotSize: number;
  openedAt: Date;
  closedAt: Date | null;
  pnl: number | null;
  initialRisk: number | null;
  fees: number;
  setup: string | null;
  followedPlan: boolean | null;
  emotion: string | null;
  ruleBreaks: string[];
  checklist: unknown;
  account: string | null;
}

/** Convert a database trade to the plain, serializable shape the dashboard uses. */
export function toDashTrade(t: TradeRow): DashTrade {
  const answers =
    t.checklist != null && typeof t.checklist === "object" && !Array.isArray(t.checklist) ? (t.checklist as ChecklistAnswers) : null;
  return {
    id: t.id,
    pair: t.pair,
    direction: t.direction,
    entryPrice: t.entryPrice,
    exitPrice: t.exitPrice,
    stopLoss: t.stopLoss,
    lotSize: t.lotSize,
    openedAt: t.openedAt.toISOString(),
    closedAt: t.closedAt?.toISOString() ?? null,
    pnl: t.pnl,
    initialRisk: t.initialRisk,
    fees: t.fees,
    setup: t.setup,
    followedPlan: t.followedPlan,
    emotion: t.emotion,
    ruleBreaks: t.ruleBreaks,
    checklistPassed: answers ? evaluateChecklist(answers).passed : null,
    account: t.account,
  };
}
