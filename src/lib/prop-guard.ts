/**
 * Prop firm rule guardian: from an account's rules and its trades, how much room is
 * left today and overall, how much the next trade may risk, and the lot size for a stop.
 * Pure, so pages, the pre-trade check, alerts and tests share it.
 */
import { pipSize, pipValueUsd } from "./pips";

export const DRAWDOWN_MODES = ["static", "trailing"] as const;
export type DrawdownMode = (typeof DRAWDOWN_MODES)[number];

/** When the "day" of the daily loss limit starts. Most prop firms use midnight in Central Europe. */
export const RESET_ZONES = [
  { id: "Europe/Prague", label: "Midnight Central Europe (most prop firms)" },
  { id: "UTC", label: "Midnight UTC" },
  { id: "America/New_York", label: "Midnight New York" },
  { id: "NY5PM", label: "5 PM New York (forex day)" },
] as const;
export type ResetZone = (typeof RESET_ZONES)[number]["id"];
export const isResetZone = (v: unknown): v is ResetZone => RESET_ZONES.some((z) => z.id === v);

export interface GuardRules {
  startingBalance: number;
  profitTarget: number | null;
  /** Overall loss allowed, USD. */
  maxDrawdown: number | null;
  /** Loss allowed in one day, USD. */
  dailyLossLimit: number | null;
  drawdownMode: DrawdownMode;
  resetZone: ResetZone;
  /** Risk per trade as % of balance (e.g. 1 for 1%). */
  riskPercent: number | null;
}

export interface GuardTrade {
  pnl: number | null;
  openedAt: string;
  closedAt: string | null;
  /** USD between entry and stop, for open trades. */
  initialRisk: number | null;
}

export type GuardLevel = "none" | "ok" | "caution" | "danger" | "breached";

export interface Guard {
  balance: number;
  net: number;
  /** Highest closed balance (trailing drawdown follows it). */
  peak: number;
  pnlToday: number;
  /** Room before the daily limit is hit (null without a daily limit). */
  dailyRoom: number | null;
  /** Share of the daily limit used, 0..1+. */
  dailyUsed: number | null;
  /** Balance the account must stay above overall (null without a max drawdown). */
  floor: number | null;
  totalRoom: number | null;
  totalUsed: number | null;
  /** USD at risk on open trades with a stop. */
  openRisk: number;
  openTrades: number;
  /** Smallest room left after open risk (null without limits). */
  room: number | null;
  /** What the next trade should risk at most: the plan's % of balance, capped by the room. */
  riskBudget: number | null;
  targetLeft: number | null;
  targetProgress: number | null;
  level: GuardLevel;
  message: string;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** The day (YYYY-MM-DD) an instant falls in, for the account's reset time. */
export function guardDay(iso: string | Date, zone: ResetZone): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  // The forex day rolls at 5 PM New York: shift by 7 hours and read the New York date.
  const at = zone === "NY5PM" ? new Date(d.getTime() + 7 * 3_600_000) : d;
  const tz = zone === "NY5PM" ? "America/New_York" : zone;
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function propGuard(rules: GuardRules, trades: GuardTrade[], now: Date): Guard {
  const closed = trades.filter((t) => t.closedAt).sort((a, b) => Date.parse(a.closedAt!) - Date.parse(b.closedAt!));
  const open = trades.filter((t) => !t.closedAt);
  let balance = rules.startingBalance;
  let peak = balance;
  for (const t of closed) {
    balance += t.pnl ?? 0;
    peak = Math.max(peak, balance);
  }
  const today = guardDay(now, rules.resetZone);
  const pnlToday = closed.filter((t) => guardDay(t.closedAt!, rules.resetZone) === today).reduce((a, t) => a + (t.pnl ?? 0), 0);
  const openRisk = open.reduce((a, t) => a + Math.max(0, t.initialRisk ?? 0), 0);

  const dailyRoom = rules.dailyLossLimit ? rules.dailyLossLimit + Math.min(0, pnlToday) : null;
  const dailyUsed = rules.dailyLossLimit ? Math.max(0, -pnlToday) / rules.dailyLossLimit : null;
  const floor = rules.maxDrawdown ? (rules.drawdownMode === "trailing" ? peak : rules.startingBalance) - rules.maxDrawdown : null;
  const totalRoom = floor != null ? balance - floor : null;
  const totalUsed = floor != null && rules.maxDrawdown ? Math.max(0, rules.maxDrawdown - totalRoom!) / rules.maxDrawdown : null;
  const rooms = [dailyRoom, totalRoom].filter((x): x is number => x != null);
  const room = rooms.length ? Math.min(...rooms) - openRisk : null;
  const planned = rules.riskPercent ? (balance * rules.riskPercent) / 100 : null;
  const riskBudget = room == null ? planned : Math.max(0, planned == null ? room : Math.min(planned, room));
  const net = balance - rules.startingBalance;
  const targetLeft = rules.profitTarget ? Math.max(0, rules.profitTarget - net) : null;
  const targetProgress = rules.profitTarget ? net / rules.profitTarget : null;

  // How close to a limit: the worse of the daily and overall rooms, after open risk.
  const shares: number[] = [];
  if (dailyRoom != null && rules.dailyLossLimit) shares.push((dailyRoom - openRisk) / rules.dailyLossLimit);
  if (totalRoom != null && rules.maxDrawdown) shares.push((totalRoom - openRisk) / rules.maxDrawdown);
  const left = shares.length ? Math.min(...shares) : null;
  const breached = (dailyRoom != null && dailyRoom <= 0) || (totalRoom != null && totalRoom <= 0);
  const level: GuardLevel = left == null ? "none" : breached ? "breached" : left < 0.25 ? "danger" : left < 0.5 ? "caution" : "ok";
  const which = dailyRoom != null && (totalRoom == null || dailyRoom <= totalRoom) ? "daily" : "max";
  const message =
    level === "none"
      ? "Add a daily loss limit or max drawdown to guard this account."
      : level === "breached"
        ? which === "daily" ? "Daily loss limit reached. Stop trading this account today." : "Max drawdown reached. This account has hit its loss limit."
        : level === "danger"
          ? which === "daily" ? "Very close to the daily loss limit. Stop for today or trade the smallest size." : "Very close to the max drawdown. Cut size hard."
          : level === "caution"
            ? which === "daily" ? "Half the daily loss room is gone. Slow down." : "Half the max drawdown room is gone. Reduce size."
            : "Inside the rules. Keep risk steady.";

  return {
    balance: round2(balance),
    net: round2(net),
    peak: round2(peak),
    pnlToday: round2(pnlToday),
    dailyRoom: dailyRoom == null ? null : round2(dailyRoom),
    dailyUsed,
    floor: floor == null ? null : round2(floor),
    totalRoom: totalRoom == null ? null : round2(totalRoom),
    totalUsed,
    openRisk: round2(openRisk),
    openTrades: open.length,
    room: room == null ? null : round2(room),
    riskBudget: riskBudget == null ? null : round2(riskBudget),
    targetLeft: targetLeft == null ? null : round2(targetLeft),
    targetProgress,
    level,
    message,
  };
}

/**
 * Lots that risk `riskUsd` with a stop from `entry` to `stop`. Null when the pip value
 * is unknown (cross pairs need `quoteToUsd`, the USD value of one unit of the quote currency).
 */
export function lotsFor(pair: string, riskUsd: number, entry: number, stop: number, quoteToUsd?: number): { lots: number; stopPips: number; perLotPip: number } | null {
  const dist = Math.abs(entry - stop);
  if (!(riskUsd > 0) || !(entry > 0) || !(dist > 0)) return null;
  const perLotPip = pipValueUsd(pair, 1, entry, quoteToUsd);
  if (!perLotPip) return null;
  const stopPips = Math.round((dist / pipSize(pair)) * 10) / 10;
  if (!(stopPips > 0)) return null;
  // Round down to 0.01 lots (never risk more than asked); the epsilon absorbs float noise.
  const lots = Math.floor((riskUsd / (stopPips * perLotPip)) * 100 + 1e-6) / 100;
  return { lots, stopPips, perLotPip };
}
