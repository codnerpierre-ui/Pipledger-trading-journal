import type { BtTimeframe } from "./backtest";

/** The date-range buttons under the chart (as on most charting sites): each picks a timeframe and a span. */
export const RANGES = ["1D", "5D", "1M", "3M", "6M", "YTD", "1Y", "5Y", "All"] as const;
export type RangeId = (typeof RANGES)[number];

const RANGE_TF: Record<RangeId, BtTimeframe> = { "1D": "M5", "5D": "M15", "1M": "H1", "3M": "H4", "6M": "D1", YTD: "D1", "1Y": "D1", "5Y": "W1", All: "MN" };
export const rangeTf = (r: RangeId): BtTimeframe => RANGE_TF[r];
export const isRange = (v: unknown): v is RangeId => typeof v === "string" && (RANGES as readonly string[]).includes(v);

/**
 * Where a range starts, counted back from `end` (unix seconds): the last bar's time, so "1D" on a
 * weekend still shows Friday's session. Months and years go by the calendar (UTC); "All" goes back 30 years.
 */
export function rangeStart(r: RangeId, end: number): number {
  const d = new Date(end * 1000);
  const months = (n: number) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() - n); return Math.floor(x.getTime() / 1000); };
  switch (r) {
    case "1D": return end - 86_400;
    case "5D": return end - 5 * 86_400;
    case "1M": return months(1);
    case "3M": return months(3);
    case "6M": return months(6);
    case "YTD": return Math.floor(Date.UTC(d.getUTCFullYear(), 0, 1) / 1000);
    case "1Y": return months(12);
    case "5Y": return months(60);
    case "All": return months(360);
  }
}

/** "UTC-4", "UTC+5:30" or "UTC" for a time zone at a moment, for the clock under the chart. */
export function utcOffsetLabel(timeZone: string, at: Date = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
    const m = /^GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?$/.exec(part);
    if (!m) return "UTC";
    if (!m[1] || (Number(m[2]) === 0 && (!m[3] || m[3] === "00"))) return "UTC";
    return `UTC${m[1]}${Number(m[2])}${m[3] && m[3] !== "00" ? `:${m[3]}` : ""}`;
  } catch {
    return "UTC";
  }
}

/** Price scale modes under the chart: normal, logarithmic, or % from the first visible bar. */
export type ScaleMode = "normal" | "log" | "pct";
export const cleanScaleMode = (v: unknown): ScaleMode => (v === "log" || v === "pct" ? v : "normal");
