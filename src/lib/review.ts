// Daily plan and weekly review: what can be saved, and the numbers for a week.
import { summarize, type StatsTrade } from "./stats";

export type EntryKind = "day" | "week";

export const MOODS = ["calm", "focused", "confident", "tired", "anxious", "frustrated", "overconfident"] as const;
export type Mood = (typeof MOODS)[number];
export const GRADES = ["A", "B", "C", "D", "F"] as const;

export interface DayEntry {
  mood?: Mood;
  bias?: string;
  levels?: string;
  news?: string;
  plan?: string;
  went?: string;
  mistakes?: string;
  lessons?: string;
  grade?: (typeof GRADES)[number];
}
export interface WeekEntry {
  worked?: string;
  didnt?: string;
  lessons?: string;
  focus?: string;
  rating?: number; // 1–5
}

const TEXT_MAX = 4000;
const DAY_TEXT = ["bias", "levels", "news", "plan", "went", "mistakes", "lessons"] as const;
const WEEK_TEXT = ["worked", "didnt", "lessons", "focus"] as const;

export const isEntryKind = (v: unknown): v is EntryKind => v === "day" || v === "week";
export const isDateKey = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** Keep only known fields, trimmed and capped. Empty fields are dropped. */
export function cleanEntry(kind: EntryKind, raw: unknown): DayEntry | WeekEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const text = (k: string) => {
    if (typeof r[k] === "string" && r[k].trim()) out[k] = (r[k] as string).slice(0, TEXT_MAX);
  };
  if (kind === "day") {
    DAY_TEXT.forEach(text);
    if ((MOODS as readonly string[]).includes(r.mood as string)) out.mood = r.mood;
    if ((GRADES as readonly string[]).includes(r.grade as string)) out.grade = r.grade;
  } else {
    WEEK_TEXT.forEach(text);
    if (typeof r.rating === "number" && Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5) out.rating = r.rating;
  }
  return out;
}

/* ── Dates (keys are calendar days in the trader's time zone) ────────── */

/** "2026-12-10" for this instant in the time zone. */
export function dayKey(at: Date | string | number, timeZone: string): string {
  const d = new Date(at);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(key: string, n: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing this day. */
export function weekStart(key: string): string {
  const dow = new Date(`${key}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(key, -((dow + 6) % 7));
}

export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

/* ── Trades in a period ──────────────────────────────────────────────── */

export interface ReviewTrade extends StatsTrade {
  id: string;
  pair: string;
  status: string;
  openedAt: string;
  closedAt: string | null;
  setup?: string | null;
  emotion?: string | null;
}

/** The day a trade counts for: when it closed, or when it opened if still open. */
export const tradeDay = (t: ReviewTrade, timeZone: string) => dayKey(t.closedAt ?? t.openedAt, timeZone);

export interface WeekStats {
  summary: ReturnType<typeof summarize>;
  byDay: { day: string; net: number; trades: number }[];
  byPair: { pair: string; net: number; trades: number }[];
  best: ReviewTrade | null;
  worst: ReviewTrade | null;
  followedPlan: number | null; // share of tagged trades that followed the plan
  ruleBreaks: { slug: string; count: number }[];
}

export function weekStats(trades: ReviewTrade[], monday: string, timeZone: string): WeekStats {
  const days = weekDays(monday);
  const inWeek = trades.filter((t) => days.includes(tradeDay(t, timeZone)));
  const closed = inWeek.filter((t) => t.status === "CLOSED");
  const net = (t: ReviewTrade) => t.pnl ?? 0;
  const byDay = days.map((day) => {
    const ts = closed.filter((t) => tradeDay(t, timeZone) === day);
    return { day, net: round2(ts.reduce((a, t) => a + net(t), 0)), trades: ts.length };
  });
  const pairs = new Map<string, { net: number; trades: number }>();
  for (const t of closed) {
    const p = pairs.get(t.pair) ?? { net: 0, trades: 0 };
    pairs.set(t.pair, { net: p.net + net(t), trades: p.trades + 1 });
  }
  const byPair = [...pairs.entries()].map(([pair, v]) => ({ pair, net: round2(v.net), trades: v.trades })).sort((a, b) => b.net - a.net);
  const sorted = [...closed].sort((a, b) => net(b) - net(a));
  const tagged = inWeek.filter((t) => t.followedPlan != null);
  const breaks = new Map<string, number>();
  for (const t of inWeek) for (const r of t.ruleBreaks ?? []) breaks.set(r, (breaks.get(r) ?? 0) + 1);
  return {
    summary: summarize(inWeek),
    byDay,
    byPair,
    best: sorted.length && net(sorted[0]) > 0 ? sorted[0] : null,
    worst: sorted.length && net(sorted[sorted.length - 1]) < 0 ? sorted[sorted.length - 1] : null,
    followedPlan: tagged.length ? tagged.filter((t) => t.followedPlan).length / tagged.length : null,
    ruleBreaks: [...breaks.entries()].map(([slug, count]) => ({ slug, count })).sort((a, b) => b.count - a.count),
  };
}

const round2 = (v: number) => Math.round(v * 100) / 100;
