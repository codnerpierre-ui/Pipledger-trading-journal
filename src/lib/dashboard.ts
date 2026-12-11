/**
 * Analytics behind the PipLedger dashboard.
 *
 * Pure functions over plain, serializable trades (dates as ISO strings), so the
 * dashboard can compute everything in the browser, in the viewer's time zone,
 * and tests can run them directly. Day/hour buckets use local time; forex
 * sessions use UTC.
 */

import { equityCurve, rMultiple, summarize, type StatsTrade } from "./stats";

export interface DashTrade {
  id: string;
  pair: string;
  direction: "LONG" | "SHORT";
  entryPrice: number;
  exitPrice: number | null;
  stopLoss: number | null;
  lotSize: number;
  openedAt: string;
  closedAt: string | null;
  /** Net of fees, USD. */
  pnl: number | null;
  initialRisk: number | null;
  fees: number;
  setup: string | null;
  followedPlan: boolean | null;
  emotion: string | null;
  ruleBreaks: string[];
  /** True/false when a pre-trade checklist was recorded, null otherwise. */
  checklistPassed: boolean | null;
  account: string | null;
}

export interface DashAccount {
  name: string;
  /** "prop", "personal", "funded", "crypto"… free text. */
  kind: string;
  startingBalance: number;
  profitTarget: number | null;
  /** Max drawdown allowed, USD (prop firm rule). */
  maxDrawdown: number | null;
}

const EPS = 1e-9;
const pad = (n: number) => String(n).padStart(2, "0");
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Monday = 0 … Sunday = 6. */
export const weekdayIndex = (d: Date) => (d.getDay() + 6) % 7;
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export function isClosedTrade(t: DashTrade): t is DashTrade & { closedAt: string } {
  return t.closedAt != null && t.pnl != null;
}

const pnlOf = (t: DashTrade) => t.pnl ?? 0;
const closeDate = (t: DashTrade) => new Date(t.closedAt ?? t.openedAt);

/** Closed trades, oldest close first. */
export function closedByTime(trades: DashTrade[]): (DashTrade & { closedAt: string })[] {
  return trades.filter(isClosedTrade).sort((a, b) => Date.parse(a.closedAt) - Date.parse(b.closedAt));
}

function toStats(t: DashTrade): StatsTrade {
  return { ...t };
}

// ---------------------------------------------------------------------------
// Performance

export interface Kpis {
  netPnl: number;
  closedTrades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRate: number | null;
  profitFactor: number | null;
  /** Average result per closed trade, USD. */
  expectancy: number | null;
  /** Largest peak-to-trough drop, as a positive number. */
  maxDrawdown: number;
  tradesToday: number;
  mtdPnl: number;
  grossProfit: number;
  grossLoss: number;
}

export function kpis(trades: DashTrade[], now: Date): Kpis {
  const s = summarize(trades.map(toStats));
  const curve = equityCurve(trades.map(toStats));
  const today = dayKey(now);
  const closed = closedByTime(trades);
  const sameMonth = (d: Date) => d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  const grossProfit = closed.filter((t) => pnlOf(t) > 0).reduce((a, t) => a + pnlOf(t), 0);
  const grossLoss = Math.abs(closed.filter((t) => pnlOf(t) < 0).reduce((a, t) => a + pnlOf(t), 0));
  return {
    netPnl: s.netPnl,
    closedTrades: s.closedTrades,
    wins: s.wins,
    losses: s.losses,
    breakevens: s.breakevens,
    winRate: s.winRate,
    profitFactor: s.profitFactor ?? (s.wins > 0 ? Infinity : null),
    expectancy: s.expectancyUsd,
    maxDrawdown: curve.maxDrawdown,
    tradesToday: trades.filter((t) => dayKey(new Date(t.openedAt)) === today).length,
    mtdPnl: closed.filter((t) => sameMonth(closeDate(t))).reduce((a, t) => a + pnlOf(t), 0),
    grossProfit,
    grossLoss,
  };
}

/** Running equity after each closed trade, starting at 0. */
export function equityCurveValues(trades: DashTrade[]): number[] {
  let eq = 0;
  return [0, ...closedByTime(trades).map((t) => (eq += pnlOf(t)))];
}

export interface DayPnl {
  day: string; // YYYY-MM-DD local
  pnl: number;
  trades: number;
  wins: number;
}

/** Realized P&L per local trading day, oldest first. */
export function dailyPnl(trades: DashTrade[]): DayPnl[] {
  const map = new Map<string, DayPnl>();
  for (const t of closedByTime(trades)) {
    const day = dayKey(closeDate(t));
    const row = map.get(day) ?? { day, pnl: 0, trades: 0, wins: 0 };
    row.pnl += pnlOf(t);
    row.trades += 1;
    if (pnlOf(t) > EPS) row.wins += 1;
    map.set(day, row);
  }
  return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export type RangeKey = "30D" | "90D" | "6M" | "All";
const RANGE_DAYS: Record<RangeKey, number> = { "30D": 30, "90D": 90, "6M": 182, All: Infinity };

export function filterDays(days: DayPnl[], range: RangeKey, now: Date): DayPnl[] {
  if (range === "All") return days;
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - RANGE_DAYS[range] + 1);
  const fromKey = dayKey(from);
  return days.filter((d) => d.day >= fromKey);
}

export interface CalendarCell {
  day: string;
  date: number;
  inMonth: boolean;
  pnl: number | null;
  trades: number;
}

/** A Monday-first month grid (always whole weeks) with daily P&L. */
export function monthCalendar(year: number, month: number, days: DayPnl[]): { cells: CalendarCell[]; total: number; tradingDays: number } {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const first = new Date(year, month, 1);
  const start = new Date(first);
  start.setDate(1 - weekdayIndex(first));
  const last = new Date(year, month + 1, 0);
  const end = new Date(last);
  end.setDate(last.getDate() + (6 - weekdayIndex(last)));
  const cells: CalendarCell[] = [];
  let total = 0;
  let tradingDays = 0;
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const key = dayKey(d);
    const row = byDay.get(key);
    const inMonth = d.getMonth() === month;
    if (inMonth && row) {
      total += row.pnl;
      tradingDays += 1;
    }
    cells.push({ day: key, date: d.getDate(), inMonth, pnl: row ? row.pnl : null, trades: row?.trades ?? 0 });
  }
  return { cells, total, tradingDays };
}

export interface GroupStat {
  key: string;
  trades: number;
  wins: number;
  winRate: number;
  net: number;
  profitFactor: number | null;
  avgR: number | null;
  share: number; // of all closed trades, 0..1
}

export function groupStats(trades: DashTrade[], keyOf: (t: DashTrade) => string | null): GroupStat[] {
  const closed = closedByTime(trades);
  const map = new Map<string, DashTrade[]>();
  for (const t of closed) {
    const k = keyOf(t);
    if (k == null) continue;
    map.set(k, [...(map.get(k) ?? []), t]);
  }
  return [...map.entries()].map(([key, ts]) => {
    const s = summarize(ts.map(toStats));
    return {
      key,
      trades: ts.length,
      wins: s.wins,
      winRate: s.winRate ?? 0,
      net: s.netPnl,
      profitFactor: s.profitFactor ?? (s.wins > 0 ? Infinity : null),
      avgR: s.avgR,
      share: closed.length ? ts.length / closed.length : 0,
    };
  });
}

export const byPair = (trades: DashTrade[]) => groupStats(trades, (t) => t.pair).sort((a, b) => b.net - a.net);
export const bySetup = (trades: DashTrade[]) =>
  groupStats(trades, (t) => t.setup?.trim() || "No setup").sort((a, b) => b.net - a.net);

export const SESSIONS = ["London", "New York", "Asia"] as const;
export type Session = (typeof SESSIONS)[number];

/** Forex session by UTC open hour. */
export function sessionOf(d: Date): Session {
  const h = d.getUTCHours();
  if (h >= 7 && h < 13) return "London";
  if (h >= 13 && h < 22) return "New York";
  return "Asia";
}

export function bySession(trades: DashTrade[]): GroupStat[] {
  const rows = groupStats(trades, (t) => sessionOf(new Date(t.openedAt)));
  return SESSIONS.map(
    (s) => rows.find((r) => r.key === s) ?? { key: s, trades: 0, wins: 0, winRate: 0, net: 0, profitFactor: null, avgR: null, share: 0 },
  );
}

export function byWeekday(trades: DashTrade[]): GroupStat[] {
  const rows = groupStats(trades, (t) => WEEKDAYS[weekdayIndex(new Date(t.openedAt))]);
  return WEEKDAYS.map(
    (d) => rows.find((r) => r.key === d) ?? { key: d, trades: 0, wins: 0, winRate: 0, net: 0, profitFactor: null, avgR: null, share: 0 },
  );
}

// ---------------------------------------------------------------------------
// Setup / edge proof

export type Grade = "A+" | "A" | "B" | "C" | "D";
export type SetupStatus = "READY" | "DEVELOPING" | "EARLY" | "NEEDS WORK";

export interface StrategyGrade extends GroupStat {
  grade: Grade;
  score: number; // 0..100
  status: SetupStatus;
  edgeLabel: string;
}

function pfScore(pf: number | null): number {
  if (pf == null) return 0;
  if (!Number.isFinite(pf)) return 100;
  return clamp((pf - 0.8) / (2.5 - 0.8)) * 100;
}
const winScore = (wr: number) => clamp((wr - 0.3) / (0.7 - 0.3)) * 100;

export function gradeFor(score: number): Grade {
  if (score >= 85) return "A+";
  if (score >= 72) return "A";
  if (score >= 58) return "B";
  if (score >= 45) return "C";
  return "D";
}

export function edgeLabel(pf: number | null): string {
  if (pf == null) return "No data";
  if (pf >= 2.5) return "Elite edge";
  if (pf >= 1.8) return "Strong edge";
  if (pf >= 1.3) return "Above average";
  if (pf >= 1) return "Break-even";
  return "Leaking";
}

export function strategyGrades(trades: DashTrade[]): StrategyGrade[] {
  return bySetup(trades)
    .map((g) => {
      const score = Math.round(0.5 * pfScore(g.profitFactor) + 0.3 * winScore(g.winRate) + 0.2 * clamp(g.trades / 30) * 100);
      const leaking = g.profitFactor != null && g.profitFactor < 1 && g.trades >= 5;
      const status: SetupStatus = leaking ? "NEEDS WORK" : g.trades >= 20 ? "READY" : g.trades >= 5 ? "DEVELOPING" : "EARLY";
      return { ...g, score, grade: gradeFor(score), status, edgeLabel: edgeLabel(g.profitFactor) };
    })
    .sort((a, b) => b.score - a.score || b.net - a.net);
}

export interface EdgeScore {
  score: number; // 0..100
  grade: Grade;
  label: string;
  parts: { label: string; value: number }[];
  best: StrategyGrade | null;
  weakest: StrategyGrade | null;
  graded: number;
  totalSetups: number;
  netPnl: number;
  winRate: number | null;
  profitFactor: number | null;
}

export function edgeScore(trades: DashTrade[]): EdgeScore {
  const k = kpis(trades, new Date(0));
  const days = dailyPnl(trades);
  const greenDays = days.filter((d) => d.pnl > 0).length;
  const consistency = days.length ? (greenDays / days.length) * 100 : 0;
  const ddRecovery = k.maxDrawdown > EPS ? clamp(k.netPnl / (k.maxDrawdown * 3)) * 100 : k.netPnl > 0 ? 100 : 0;
  const parts = [
    { label: "Profit factor", value: Math.round(pfScore(k.profitFactor)) },
    { label: "Win rate", value: Math.round(winScore(k.winRate ?? 0)) },
    { label: "Consistency", value: Math.round(consistency) },
    { label: "Recovery", value: Math.round(ddRecovery) },
  ];
  const score = k.closedTrades
    ? Math.round(0.35 * parts[0].value + 0.25 * parts[1].value + 0.2 * parts[2].value + 0.2 * parts[3].value)
    : 0;
  const grades = strategyGrades(trades);
  const meaningful = grades.filter((g) => g.trades >= 3);
  const pool = meaningful.length ? meaningful : grades;
  const label = score >= 80 ? "Elite edge" : score >= 65 ? "Strong edge" : score >= 50 ? "Developing edge" : score > 0 ? "Edge not proven" : "No data yet";
  return {
    score,
    grade: gradeFor(score),
    label,
    parts,
    best: pool.length ? pool.reduce((a, b) => (b.net > a.net ? b : a)) : null,
    weakest: pool.length > 1 ? pool.reduce((a, b) => (b.net < a.net ? b : a)) : null,
    graded: grades.filter((g) => g.status === "READY" || g.status === "DEVELOPING").length,
    totalSetups: grades.length,
    netPnl: k.netPnl,
    winRate: k.winRate,
    profitFactor: k.profitFactor,
  };
}

// ---------------------------------------------------------------------------
// Consistency archive

export interface ConsistencyCell {
  day: string;
  weekday: number;
  trades: number;
  pnl: number;
  future: boolean;
}

export interface ConsistencyMap {
  weeks: ConsistencyCell[][]; // columns, Monday-first
  monthLabels: { index: number; label: string }[];
  activeDays: number;
  trades: number;
  currentStreak: number;
  bestStreak: number;
  maxTrades: number;
  maxAbsPnl: number;
}

/** Contribution-style map of the last `weekCount` weeks, plus green-day streaks. */
export function consistencyMap(trades: DashTrade[], now: Date, weekCount = 26): ConsistencyMap {
  const days = dailyPnl(trades);
  const byDay = new Map(days.map((d) => [d.day, d]));
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(end.getDate() - weekdayIndex(end) - (weekCount - 1) * 7);
  const todayKey = dayKey(end);
  const weeks: ConsistencyCell[][] = [];
  const monthLabels: { index: number; label: string }[] = [];
  let activeDays = 0;
  let tradeCount = 0;
  let maxTrades = 0;
  let maxAbsPnl = 0;
  let lastMonth = -1;
  const cursor = new Date(start);
  for (let w = 0; w < weekCount; w++) {
    const col: ConsistencyCell[] = [];
    for (let d = 0; d < 7; d++) {
      const key = dayKey(cursor);
      const row = byDay.get(key);
      if (d === 0 && cursor.getMonth() !== lastMonth) {
        lastMonth = cursor.getMonth();
        monthLabels.push({ index: w, label: cursor.toLocaleString("en-US", { month: "short" }) });
      }
      if (row) {
        activeDays += 1;
        tradeCount += row.trades;
        maxTrades = Math.max(maxTrades, row.trades);
        maxAbsPnl = Math.max(maxAbsPnl, Math.abs(row.pnl));
      }
      col.push({ day: key, weekday: d, trades: row?.trades ?? 0, pnl: row?.pnl ?? 0, future: key > todayKey });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(col);
  }
  // Green-day streaks across all trading days (non-trading days don't break a streak).
  let best = 0;
  let run = 0;
  for (const d of days) {
    run = d.pnl > EPS ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { weeks, monthLabels, activeDays, trades: tradeCount, currentStreak: run, bestStreak: best, maxTrades, maxAbsPnl };
}

// ---------------------------------------------------------------------------
// Execution rhythm

export interface Streaks {
  runs: { type: "win" | "loss"; length: number }[]; // most recent last
  bestWin: number;
  worstLoss: number;
  current: { type: "win" | "loss"; length: number } | null;
}

export function streaks(trades: DashTrade[], keep = 16): Streaks {
  const runs: { type: "win" | "loss"; length: number }[] = [];
  for (const t of closedByTime(trades)) {
    const p = pnlOf(t);
    if (Math.abs(p) <= EPS) continue; // breakevens don't start or break a streak
    const type = p > 0 ? "win" : "loss";
    const last = runs[runs.length - 1];
    if (last && last.type === type) last.length += 1;
    else runs.push({ type, length: 1 });
  }
  return {
    runs: runs.slice(-keep),
    bestWin: Math.max(0, ...runs.filter((r) => r.type === "win").map((r) => r.length)),
    worstLoss: Math.max(0, ...runs.filter((r) => r.type === "loss").map((r) => r.length)),
    current: runs[runs.length - 1] ?? null,
  };
}

export interface HeatCell {
  weekday: number;
  hour: number;
  trades: number;
  pnl: number;
}

/** P&L by weekday × local hour the trade was opened. */
export function hourHeatmap(trades: DashTrade[]): { cells: HeatCell[]; maxAbsPnl: number; best: HeatCell | null; worst: HeatCell | null } {
  const cells: HeatCell[] = [];
  for (let weekday = 0; weekday < 7; weekday++) for (let hour = 0; hour < 24; hour++) cells.push({ weekday, hour, trades: 0, pnl: 0 });
  for (const t of closedByTime(trades)) {
    const d = new Date(t.openedAt);
    const c = cells[weekdayIndex(d) * 24 + d.getHours()];
    c.trades += 1;
    c.pnl += pnlOf(t);
  }
  const active = cells.filter((c) => c.trades > 0);
  return {
    cells,
    maxAbsPnl: Math.max(0, ...active.map((c) => Math.abs(c.pnl))),
    best: active.length ? active.reduce((a, b) => (b.pnl > a.pnl ? b : a)) : null,
    worst: active.length ? active.reduce((a, b) => (b.pnl < a.pnl ? b : a)) : null,
  };
}

export interface Commissions {
  mtdFees: number;
  mtdTrades: number;
  perTrade: number | null;
  /** MTD fees as a share of MTD gross (pre-fee) profit. Null when there is no gross profit. */
  pctOfProfit: number | null;
  allTimeFees: number;
  monthly: { month: string; fees: number }[]; // last 6 months
}

export function commissions(trades: DashTrade[], now: Date): Commissions {
  const closed = closedByTime(trades);
  const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const thisMonth = monthKey(now);
  const mtd = closed.filter((t) => monthKey(closeDate(t)) === thisMonth);
  const mtdFees = mtd.reduce((a, t) => a + (t.fees || 0), 0);
  const grossBeforeFees = mtd.reduce((a, t) => a + pnlOf(t) + (t.fees || 0), 0);
  const monthly: { month: string; fees: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKey(d);
    monthly.push({
      month: d.toLocaleString("en-US", { month: "short" }),
      fees: closed.filter((t) => monthKey(closeDate(t)) === key).reduce((a, t) => a + (t.fees || 0), 0),
    });
  }
  return {
    mtdFees,
    mtdTrades: mtd.length,
    perTrade: mtd.length ? mtdFees / mtd.length : null,
    pctOfProfit: grossBeforeFees > EPS ? mtdFees / grossBeforeFees : null,
    allTimeFees: closed.reduce((a, t) => a + (t.fees || 0), 0),
    monthly,
  };
}

// ---------------------------------------------------------------------------
// Revenge / timing

export const REVENGE_WINDOW_MIN = 15;

/**
 * Ids of revenge trades: tagged as revenge, or opened within `windowMin`
 * minutes of a losing trade closing.
 */
export function revengeIds(trades: DashTrade[], windowMin = REVENGE_WINDOW_MIN): Set<string> {
  const ids = new Set<string>();
  const losses = closedByTime(trades).filter((t) => pnlOf(t) < -EPS);
  for (const t of trades) {
    if (t.ruleBreaks.includes("revenge-trade") || t.emotion?.toLowerCase() === "revenge") {
      ids.add(t.id);
      continue;
    }
    const open = Date.parse(t.openedAt);
    const afterLoss = losses.some((l) => {
      if (l.id === t.id) return false;
      const gap = open - Date.parse(l.closedAt);
      return gap >= 0 && gap <= windowMin * 60_000;
    });
    if (afterLoss) ids.add(t.id);
  }
  return ids;
}

export interface Revenge {
  count: number;
  pct: number | null;
  revengeNet: number;
  revengeAvg: number | null;
  normalAvg: number | null;
  revengeWinRate: number | null;
  normalWinRate: number | null;
  /** How much revenge trades cost versus trading them at your normal average. */
  cost: number;
}

export function revengeStats(trades: DashTrade[]): Revenge {
  const ids = revengeIds(trades);
  const closed = closedByTime(trades);
  const rev = closed.filter((t) => ids.has(t.id));
  const normal = closed.filter((t) => !ids.has(t.id));
  const avg = (ts: DashTrade[]) => (ts.length ? ts.reduce((a, t) => a + pnlOf(t), 0) / ts.length : null);
  const wr = (ts: DashTrade[]) => (ts.length ? ts.filter((t) => pnlOf(t) > EPS).length / ts.length : null);
  const revengeNet = rev.reduce((a, t) => a + pnlOf(t), 0);
  const normalAvg = avg(normal);
  return {
    count: rev.length,
    pct: closed.length ? rev.length / closed.length : null,
    revengeNet,
    revengeAvg: avg(rev),
    normalAvg,
    revengeWinRate: wr(rev),
    normalWinRate: wr(normal),
    cost: rev.length ? revengeNet - (normalAvg ?? 0) * rev.length : 0,
  };
}

export type TiltState = "CALM" | "WARMING" | "TILT";

export interface Tilt {
  state: TiltState;
  /** 0..100, higher is hotter. */
  level: number;
  tradesToday: number;
  lossesToday: number;
  revengeToday: number;
  pnlToday: number;
  /** Average minutes between trade opens today. */
  paceMin: number | null;
  lossRun: number;
  message: string;
}

export function tiltMeter(trades: DashTrade[], now: Date): Tilt {
  const today = dayKey(now);
  const todays = trades
    .filter((t) => dayKey(new Date(t.openedAt)) === today || (t.closedAt && dayKey(new Date(t.closedAt)) === today))
    .sort((a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt));
  const closedToday = todays.filter(isClosedTrade);
  const ids = revengeIds(trades);
  const lossesToday = closedToday.filter((t) => pnlOf(t) < -EPS).length;
  const revengeToday = todays.filter((t) => ids.has(t.id)).length;
  let lossRun = 0;
  for (const t of closedByTime(closedToday).reverse()) {
    if (pnlOf(t) < -EPS) lossRun += 1;
    else break;
  }
  const opens = todays.map((t) => Date.parse(t.openedAt));
  const gaps = opens.slice(1).map((o, i) => (o - opens[i]) / 60_000);
  const paceMin = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;
  const fastPace = paceMin != null && paceMin < 10 ? 1 : 0;
  const pnlToday = closedToday.reduce((a, t) => a + pnlOf(t), 0);
  const level = Math.min(100, lossesToday * 10 + revengeToday * 22 + Math.max(0, lossRun - 1) * 15 + fastPace * 15 + (pnlToday < 0 ? 10 : 0));
  const state: TiltState = level >= 60 ? "TILT" : level >= 30 ? "WARMING" : "CALM";
  const message =
    state === "TILT"
      ? "Step away. Close the platform and review before the next trade."
      : state === "WARMING"
        ? revengeToday
          ? "A revenge trade was flagged. Slow down and recheck your plan."
          : "Losses are stacking. Take a 15 minute reset."
        : todays.length
          ? "Session is stable. Keep it up."
          : "No trades yet today. Start with your plan.";
  return {
    state,
    level,
    tradesToday: todays.length,
    lossesToday,
    revengeToday,
    pnlToday,
    paceMin,
    lossRun,
    message,
  };
}

export const GAP_BUCKETS = ["<5m", "5-15m", "15-30m", "30-60m", "60m+"] as const;

export interface GapBucket {
  label: (typeof GAP_BUCKETS)[number];
  trades: number;
  winRate: number | null;
  avgPnl: number | null;
  net: number;
}

/** Results grouped by how long you waited after the previous trade closed. */
export function timeBetweenTrades(trades: DashTrade[]): { buckets: GapBucket[]; best: GapBucket | null; worst: GapBucket | null } {
  const closed = closedByTime(trades);
  const byOpen = [...trades].sort((a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt));
  const rows = GAP_BUCKETS.map((label) => ({ label, pnls: [] as number[] }));
  for (const t of byOpen) {
    if (!isClosedTrade(t)) continue;
    const open = Date.parse(t.openedAt);
    let prevClose = -Infinity;
    for (const c of closed) {
      const ct = Date.parse(c.closedAt);
      if (c.id !== t.id && ct <= open && ct > prevClose) prevClose = ct;
    }
    if (!Number.isFinite(prevClose)) continue;
    const gap = (open - prevClose) / 60_000;
    const i = gap < 5 ? 0 : gap < 15 ? 1 : gap < 30 ? 2 : gap < 60 ? 3 : 4;
    rows[i].pnls.push(pnlOf(t));
  }
  const buckets: GapBucket[] = rows.map(({ label, pnls }) => ({
    label,
    trades: pnls.length,
    winRate: pnls.length ? pnls.filter((p) => p > EPS).length / pnls.length : null,
    avgPnl: pnls.length ? pnls.reduce((a, b) => a + b, 0) / pnls.length : null,
    net: pnls.reduce((a, b) => a + b, 0),
  }));
  const active = buckets.filter((b) => b.trades > 0);
  return {
    buckets,
    best: active.length ? active.reduce((a, b) => ((b.avgPnl ?? 0) > (a.avgPnl ?? 0) ? b : a)) : null,
    worst: active.length ? active.reduce((a, b) => ((b.avgPnl ?? 0) < (a.avgPnl ?? 0) ? b : a)) : null,
  };
}

// ---------------------------------------------------------------------------
// Behaviour

export type PulseState = "ZEN" | "STEADY" | "CHOPPY" | "COLD";

export interface Pulse {
  bars: { id: string; pnl: number; pair: string; closedAt: string }[];
  state: PulseState;
  net: number;
  winRate: number | null;
  avgWin: number | null;
  avgLoss: number | null;
}

export function tradingPulse(trades: DashTrade[], n = 30): Pulse {
  const bars = closedByTime(trades)
    .slice(-n)
    .map((t) => ({ id: t.id, pnl: pnlOf(t), pair: t.pair, closedAt: t.closedAt }));
  const wins = bars.filter((b) => b.pnl > EPS);
  const losses = bars.filter((b) => b.pnl < -EPS);
  const recent = bars.slice(-10);
  const recentWr = recent.length ? recent.filter((b) => b.pnl > EPS).length / recent.length : 0;
  let flips = 0;
  for (let i = 1; i < recent.length; i++) if (Math.sign(recent[i].pnl) !== Math.sign(recent[i - 1].pnl)) flips++;
  const net = bars.reduce((a, b) => a + b.pnl, 0);
  const state: PulseState = !bars.length
    ? "STEADY"
    : recentWr >= 0.6 && net > 0
      ? "ZEN"
      : recentWr < 0.3
        ? "COLD"
        : flips >= 7
          ? "CHOPPY"
          : "STEADY";
  return {
    bars,
    state,
    net,
    winRate: bars.length ? wins.length / bars.length : null,
    avgWin: wins.length ? wins.reduce((a, b) => a + b.pnl, 0) / wins.length : null,
    avgLoss: losses.length ? losses.reduce((a, b) => a + b.pnl, 0) / losses.length : null,
  };
}

export interface BehaviorMetric {
  key: "discipline" | "risk" | "strategy" | "consistency" | "profitFactor";
  label: string;
  score: number | null; // 0..100
  delta: number | null; // recent vs earlier
}

function behaviorScores(trades: DashTrade[]): Record<BehaviorMetric["key"], number | null> {
  const closed = closedByTime(trades);
  if (!closed.length) return { discipline: null, risk: null, strategy: null, consistency: null, profitFactor: null };
  const tagged = closed.filter((t) => t.followedPlan != null);
  const discipline = tagged.length ? (tagged.filter((t) => t.followedPlan).length / tagged.length) * 100 : null;
  const withStop = closed.filter((t) => t.stopLoss != null).length / closed.length;
  const risks = closed.map((t) => t.initialRisk).filter((r): r is number => r != null && r > 0);
  let riskConsistency = 0.5;
  if (risks.length >= 2) {
    const m = risks.reduce((a, b) => a + b, 0) / risks.length;
    const sd = Math.sqrt(risks.reduce((a, b) => a + (b - m) ** 2, 0) / risks.length);
    riskConsistency = 1 - clamp(sd / m);
  }
  const risk = (0.6 * withStop + 0.4 * riskConsistency) * 100;
  const withSetup = closed.filter((t) => t.setup?.trim()).length / closed.length;
  const checked = closed.filter((t) => t.checklistPassed != null);
  const checklist = checked.length ? checked.filter((t) => t.checklistPassed).length / checked.length : withSetup;
  const strategy = (0.5 * withSetup + 0.5 * checklist) * 100;
  const days = dailyPnl(closed);
  const consistency = days.length ? (days.filter((d) => d.pnl > 0).length / days.length) * 100 : null;
  const s = summarize(closed.map(toStats));
  const profitFactor = pfScore(s.profitFactor ?? (s.wins > 0 ? Infinity : null));
  return { discipline, risk, strategy, consistency, profitFactor };
}

export function behavioralMetrics(trades: DashTrade[], recentN = 20): BehaviorMetric[] {
  const closed = closedByTime(trades);
  const all = behaviorScores(closed);
  const recent = closed.length >= recentN + 5 ? behaviorScores(closed.slice(-recentN)) : null;
  const earlier = closed.length >= recentN + 5 ? behaviorScores(closed.slice(0, -recentN)) : null;
  const labels: Record<BehaviorMetric["key"], string> = {
    discipline: "Discipline",
    risk: "Risk management",
    strategy: "Strategy",
    consistency: "Consistency",
    profitFactor: "Profit factor",
  };
  return (Object.keys(labels) as BehaviorMetric["key"][]).map((key) => {
    const r = recent?.[key];
    const e = earlier?.[key];
    return {
      key,
      label: labels[key],
      score: all[key] == null ? null : Math.round(all[key]!),
      delta: r != null && e != null ? Math.round(r - e) : null,
    };
  });
}

export interface TradeQuality {
  score: number | null;
  label: string;
  avgRR: number | null; // avg win R / avg loss R
  winRate: number | null;
  planRate: number | null;
  parts: { label: string; value: number | null }[];
}

export function tradeQuality(trades: DashTrade[]): TradeQuality {
  const closed = closedByTime(trades);
  const rs = closed.map((t) => rMultiple(toStats(t))).filter((r): r is number => r != null);
  const winR = rs.filter((r) => r > EPS);
  const lossR = rs.filter((r) => r < -EPS).map(Math.abs);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const aw = avg(winR);
  const al = avg(lossR);
  const avgRR = aw != null && al != null && al > EPS ? aw / al : aw != null ? aw : null;
  const wr = closed.length ? closed.filter((t) => pnlOf(t) > EPS).length / closed.length : null;
  const tagged = closed.filter((t) => t.followedPlan != null);
  const planRate = tagged.length ? tagged.filter((t) => t.followedPlan).length / tagged.length : null;
  const parts = [
    { label: "Avg R:R", value: avgRR == null ? null : Math.round(clamp(avgRR / 2) * 100) },
    { label: "Win rate", value: wr == null ? null : Math.round(winScore(wr)) },
    { label: "Followed plan", value: planRate == null ? null : Math.round(planRate * 100) },
  ];
  const present = parts.filter((p) => p.value != null).map((p) => p.value!);
  const score = present.length ? Math.round(present.reduce((a, b) => a + b, 0) / present.length) : null;
  const label = score == null ? "No data yet" : score >= 75 ? "High quality" : score >= 50 ? "Mixed quality" : "Low quality";
  return { score, label, avgRR, winRate: wr, planRate, parts };
}

// ---------------------------------------------------------------------------
// Accounts

export interface AccountLens {
  name: string;
  kind: string;
  startingBalance: number;
  balance: number;
  net: number;
  trades: number;
  winRate: number | null;
  maxDrawdown: number;
  profitTarget: number | null;
  maxDrawdownLimit: number | null;
  /** net / profitTarget, can exceed 1. Null without a target. */
  targetProgress: number | null;
  /** maxDrawdown / limit, 0..1+. Null without a limit. */
  drawdownUsed: number | null;
  equity: number[];
  configured: boolean;
}

export const UNASSIGNED = "Unassigned";

export function accountLenses(trades: DashTrade[], accounts: DashAccount[]): AccountLens[] {
  const names = new Map<string, DashAccount | null>();
  for (const a of accounts) names.set(a.name, a);
  for (const t of trades) {
    const n = t.account?.trim() || (accounts.length ? UNASSIGNED : "All trades");
    if (!names.has(n)) names.set(n, null);
  }
  const lenses: AccountLens[] = [];
  for (const [name, cfg] of names) {
    const ts = trades.filter((t) => (t.account?.trim() || (accounts.length ? UNASSIGNED : "All trades")) === name);
    if (!cfg && ts.length === 0) continue;
    const start = cfg?.startingBalance ?? 0;
    const curve = equityCurve(ts.map(toStats), start);
    const s = summarize(ts.map(toStats));
    const net = curve.finalEquity - start;
    lenses.push({
      name,
      kind: cfg?.kind ?? (name === UNASSIGNED || name === "All trades" ? "journal" : "personal"),
      startingBalance: start,
      balance: curve.finalEquity,
      net,
      trades: s.closedTrades,
      winRate: s.winRate,
      maxDrawdown: curve.maxDrawdown,
      profitTarget: cfg?.profitTarget ?? null,
      maxDrawdownLimit: cfg?.maxDrawdown ?? null,
      targetProgress: cfg?.profitTarget ? net / cfg.profitTarget : null,
      drawdownUsed: cfg?.maxDrawdown ? curve.maxDrawdown / cfg.maxDrawdown : null,
      equity: [start, ...curve.points.map((p) => p.equity)],
      configured: cfg != null,
    });
  }
  return lenses.sort((a, b) => b.net - a.net);
}

export interface AccountMoves {
  closestTarget: AccountLens | null;
  needsAttention: AccountLens | null;
  best: AccountLens | null;
  nextMove: string;
}

export function accountMoves(lenses: AccountLens[]): AccountMoves {
  const withTarget = lenses.filter((l) => l.targetProgress != null && l.targetProgress < 1);
  const closestTarget = withTarget.length ? withTarget.reduce((a, b) => (b.targetProgress! > a.targetProgress! ? b : a)) : null;
  const risky = lenses.filter((l) => (l.drawdownUsed ?? 0) >= 0.5 || l.net < 0);
  const needsAttention = risky.length
    ? risky.reduce((a, b) => ((b.drawdownUsed ?? 0) - b.net / 1e6 > (a.drawdownUsed ?? 0) - a.net / 1e6 ? b : a))
    : null;
  const best = lenses.length ? lenses[0] : null;
  let nextMove = "Add your accounts with targets and drawdown limits to track every lens.";
  if (needsAttention && (needsAttention.drawdownUsed ?? 0) >= 0.7) {
    nextMove = `Cut size on ${needsAttention.name}: ${Math.round((needsAttention.drawdownUsed ?? 0) * 100)}% of its drawdown limit is used.`;
  } else if (closestTarget && closestTarget.profitTarget) {
    const left = closestTarget.profitTarget - closestTarget.net;
    nextMove = `${closestTarget.name} needs ${fmtUsd(left)} more to pass. Stay with A setups.`;
  } else if (needsAttention) {
    nextMove = `Review ${needsAttention.name}: it is down ${fmtUsd(Math.abs(needsAttention.net))}.`;
  } else if (best && best.net > 0) {
    nextMove = `${best.name} leads with ${fmtUsd(best.net)}. Keep risk steady.`;
  }
  return { closestTarget, needsAttention, best, nextMove };
}

function fmtUsd(v: number) {
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}
