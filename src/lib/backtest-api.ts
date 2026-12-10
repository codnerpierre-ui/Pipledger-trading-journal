import { getUser } from "./auth";
import { isPremium } from "./plan";

export const MAX_BACKTEST_SESSIONS = 50;

export function fail(status: number, error: string) {
  return Response.json({ error }, { status });
}

/** The signed-in Premium user, or an error response. */
export async function backtestUser() {
  const user = await getUser();
  if (!user) return { error: fail(401, "Please sign in again.") };
  if (!isPremium(user)) return { error: fail(403, "Backtesting is a Premium feature.") };
  return { user };
}

export const SESSION_SELECT = {
  id: true, name: true, symbol: true, timeframe: true, startAt: true, cursorT: true,
  startBalance: true, riskPct: true, trades: true, drawings: true, createdAt: true, updatedAt: true,
} as const;
