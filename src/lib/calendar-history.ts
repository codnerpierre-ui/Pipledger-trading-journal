/**
 * Economic events of past dates, for the backtest replay:
 *  - PipLedger's own record of every weekly calendar (kept by the cron from Dec 2026 on);
 *  - central bank rate changes for the eight currencies (BIS daily policy rates, the day each took effect);
 *  - the main US releases with the figure first published and the day it came out
 *    (ALFRED real-time data from the St. Louis Fed; needs a free FRED_API_KEY).
 * Pure helpers here; fetching is in calendar-history-fetch.ts.
 */
import type { CalEvent } from "./econ-calendar";
import { fromZonedInput } from "./drawings";
import { AREAS, MACRO_CCYS, type MacroCcy, type Point } from "./macro";

const fmt = (v: number, d = 2) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d);

/** Rate changes from daily policy rates: one event on each day the rate moved. */
export function rateChangeEvents(byArea: Map<string, Point[]>): CalEvent[] {
  const out: CalEvent[] = [];
  for (const c of MACRO_CCYS) {
    const pts = byArea.get(AREAS[c].bis) ?? [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (Math.abs(b.value - a.value) < 0.001 || !/^\d{4}-\d{2}-\d{2}$/.test(b.period)) continue;
      out.push({
        id: `${c}-rate-change-${b.period}`,
        title: `${AREAS[c].bank}${c === "EUR" ? " refinancing" : ""} rate ${b.value > a.value ? "hike" : "cut"} (in effect)`,
        currency: c,
        time: `${b.period}T00:00:00.000Z`,
        allDay: true,
        impact: "high",
        actual: `${fmt(b.value)}%`,
        forecast: null,
        previous: `${fmt(a.value)}%`,
        unit: "%",
        url: null,
      });
    }
  }
  return out;
}

/* ── ALFRED (real-time US data) ── */

/** One version of one observation: its period, value, and the days that version was current. */
export interface Vintage { date: string; value: number; from: string; to: string }

/** Read FRED's series/observations JSON with output_type=1 (every version of every observation). */
export function parseAlfred(raw: unknown): Vintage[] {
  const obs = ((raw ?? {}) as { observations?: unknown }).observations;
  if (!Array.isArray(obs)) return [];
  const out: Vintage[] = [];
  for (const o of obs as Record<string, unknown>[]) {
    const v = Number(o.value);
    if (typeof o.date !== "string" || typeof o.realtime_start !== "string" || typeof o.realtime_end !== "string" || o.value === "." || !Number.isFinite(v)) continue;
    out.push({ date: o.date, value: v, from: o.realtime_start, to: o.realtime_end });
  }
  return out;
}

/** The value of `date` as people saw it on `day` (null if not published yet). */
export function asOf(rows: Vintage[], date: string, day: string): number | null {
  for (const r of rows) if (r.date === date && r.from <= day && day <= r.to) return r.value;
  return null;
}

/** When each observation was first published, oldest first. */
export function firstReleases(rows: Vintage[]): { date: string; day: string }[] {
  const first = new Map<string, string>();
  for (const r of rows) if (!first.has(r.date) || r.from < first.get(r.date)!) first.set(r.date, r.from);
  return [...first].map(([date, day]) => ({ date, day })).sort((a, b) => a.date.localeCompare(b.date));
}

const shift = (date: string, months: number) => {
  const [y, m] = date.split("-").map(Number);
  const i = y * 12 + (m - 1) + months;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`;
};

export type UsKind = "level" | "mom" | "yoy" | "diffK";
/** A US release worked out from one ALFRED series. */
export interface UsSpec { series: string; title: string; kind: UsKind; impact: "high" | "medium"; decimals?: number; quarterly?: boolean }

export const US_RELEASES: UsSpec[] = [
  { series: "PAYEMS", title: "Non-Farm Employment Change", kind: "diffK", impact: "high", decimals: 0 },
  { series: "UNRATE", title: "Unemployment Rate", kind: "level", impact: "high", decimals: 1 },
  { series: "CPIAUCNS", title: "CPI y/y", kind: "yoy", impact: "high", decimals: 1 },
  { series: "CPIAUCSL", title: "CPI m/m", kind: "mom", impact: "high", decimals: 1 },
  { series: "CPILFESL", title: "Core CPI m/m", kind: "mom", impact: "high", decimals: 1 },
  { series: "RSAFS", title: "Retail Sales m/m", kind: "mom", impact: "high", decimals: 1 },
  { series: "PCEPILFE", title: "Core PCE Price Index m/m", kind: "mom", impact: "medium", decimals: 1 },
  { series: "A191RL1Q225SBEA", title: "GDP q/q (annualized)", kind: "level", impact: "high", decimals: 1, quarterly: true },
];

/** US release events from a series' versions: the figure first published, and the one before it as known that day. */
export function usReleaseEvents(spec: UsSpec, rows: Vintage[], since: string): CalEvent[] {
  const out: CalEvent[] = [];
  const d = spec.decimals ?? 1;
  const step = spec.quarterly ? 3 : 1;
  const figure = (date: string, day: string): number | null => {
    const v = asOf(rows, date, day);
    if (v == null) return null;
    if (spec.kind === "level") return v;
    if (spec.kind === "diffK") { const p = asOf(rows, shift(date, -step), day); return p == null ? null : v - p; }
    const back = asOf(rows, shift(date, spec.kind === "yoy" ? -12 : -step), day);
    return back ? (v / back - 1) * 100 : null;
  };
  const unit = spec.kind === "diffK" ? "K" : "%";
  const show = (v: number) => (spec.kind === "diffK" ? `${Math.round(v)}K` : `${fmt(v, d)}%`);
  for (const { date, day } of firstReleases(rows)) {
    if (day < since) continue;
    const actual = figure(date, day);
    if (actual == null) continue;
    const previous = figure(shift(date, -step), day);
    const t = fromZonedInput(`${day}T08:30`, "America/New_York");
    if (t == null) continue;
    out.push({
      id: `USD-${spec.series}-${day}`,
      title: spec.title,
      currency: "USD",
      time: new Date(t * 1000).toISOString(),
      allDay: false,
      impact: spec.impact,
      actual: show(actual),
      forecast: null,
      previous: previous == null ? null : show(previous),
      unit,
      url: null,
    });
  }
  return out;
}

/**
 * The events of a window for some currencies. Events after `revealUntil` (the replay's time)
 * keep their schedule but not their figure, so a backtest can't peek at results.
 * Rebuilt sources (rate changes, US releases) only fill days before PipLedger's own record starts.
 */
export function historyWindow(parts: { archive: CalEvent[]; rebuilt: CalEvent[] }, from: number, to: number, ccys: MacroCcy[] | null, revealUntil: number): CalEvent[] {
  const recordStart = parts.archive.reduce((m, e) => Math.min(m, Date.parse(e.time)), Infinity);
  const inside = (e: CalEvent) => { const t = Date.parse(e.time); return t >= from * 1000 && t < to * 1000 && (!ccys || (ccys as string[]).includes(e.currency)); };
  const list = [...parts.archive.filter(inside), ...parts.rebuilt.filter((e) => inside(e) && Date.parse(e.time) < recordStart)];
  return list
    .map((e) => (Date.parse(e.time) > revealUntil * 1000 ? { ...e, actual: null } : e))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.currency.localeCompare(b.currency));
}
