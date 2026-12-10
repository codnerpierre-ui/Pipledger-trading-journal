/**
 * Seasonality in the style of Seasonax: how a market has behaved over the
 * calendar year, on average, across many years. Pure functions over a daily
 * close series so they run in the browser and in tests.
 *
 * Days are indexed 0..364 on a fixed non-leap calendar (Feb 29 folds into Feb 28),
 * so every year lines up.
 */

const ORDER = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "JPY"] as const;

/** All 28 crosses of the majors, in market quoting order (EURUSD, not USDEUR). */
export const SEASONAL_PAIRS: string[] = ORDER.flatMap((a, i) => ORDER.slice(i + 1).map((b) => `${a}${b}`));

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

/** 0..364 for a YYYY-MM-DD date. */
export function dayIndex(date: string): number {
  const m = Number(date.slice(5, 7)) - 1;
  const d = Math.min(Number(date.slice(8, 10)), m === 1 ? 28 : 31);
  return MONTH_START[m] + d - 1;
}

export function indexToDate(i: number): { month: number; day: number } {
  let m = 11;
  while (m > 0 && MONTH_START[m] > i) m--;
  return { month: m, day: i - MONTH_START[m] + 1 };
}

export const indexLabel = (i: number) => {
  const { month, day } = indexToDate(((Math.round(i) % 365) + 365) % 365);
  return `${MONTHS[month]} ${day}`;
};

export interface Series {
  dates: string[];
  closes: number[];
}

/** Per-year closes forward-filled onto 365 calendar slots (null before the year's first quote). */
export function yearGrid(s: Series): Map<number, (number | null)[]> {
  const byYear = new Map<number, (number | null)[]>();
  for (let k = 0; k < s.dates.length; k++) {
    const y = Number(s.dates[k].slice(0, 4));
    const row = byYear.get(y) ?? new Array<number | null>(365).fill(null);
    row[dayIndex(s.dates[k])] = s.closes[k];
    byYear.set(y, row);
  }
  for (const row of byYear.values()) {
    let last: number | null = null;
    for (let i = 0; i < 365; i++) {
      if (row[i] != null) last = row[i];
      else row[i] = last;
    }
  }
  return byYear;
}

/** Years with quotes from January through December (at least to mid-December). */
export function completeYears(grid: Map<number, (number | null)[]>): number[] {
  return [...grid.entries()]
    .filter(([, row]) => row[10] != null && row[345] != null)
    .map(([y]) => y)
    .sort((a, b) => a - b);
}

/** Cumulative % path of one year, from its first close. */
export function yearPath(row: (number | null)[]): (number | null)[] {
  const first = row.find((v) => v != null) ?? null;
  return row.map((v) => (v == null || first == null ? null : (v / first - 1) * 100));
}

/** Average seasonal path (in %) over the given years: the Seasonax "seasonal chart". */
export function seasonalCurve(grid: Map<number, (number | null)[]>, years: number[]): number[] {
  const paths = years.map((y) => yearPath(grid.get(y)!));
  return Array.from({ length: 365 }, (_, i) => {
    const vals = paths.map((p) => p[i]).filter((v): v is number => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  });
}

export interface PatternStats {
  start: number;
  end: number;
  years: { year: number; ret: number }[];
  avg: number;
  median: number;
  winRate: number; // share of years up
  direction: "bullish" | "bearish";
  /** Win rate in the pattern's direction. */
  hitRate: number;
  best: number;
  worst: number;
  stdev: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Return from day `start` to day `end` in each of `years`. `end` past 364 runs into
 * the next calendar year (e.g. Dec 20 → Jan 10).
 */
export function patternStats(grid: Map<number, (number | null)[]>, years: number[], start: number, end: number): PatternStats | null {
  if (end <= start || start < 0 || start > 364) return null;
  const rets: { year: number; ret: number }[] = [];
  for (const y of years) {
    const row = grid.get(y);
    const a = row?.[start] ?? row?.find((v) => v != null) ?? null;
    const b = end <= 364 ? (row?.[end] ?? null) : (grid.get(y + 1)?.[end - 365] ?? null);
    if (a != null && b != null) rets.push({ year: y, ret: (b / a - 1) * 100 });
  }
  if (rets.length === 0) return null;
  const xs = rets.map((r) => r.ret);
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
  const winRate = xs.filter((x) => x > 0).length / xs.length;
  const direction = avg >= 0 ? "bullish" : "bearish";
  return {
    start,
    end,
    years: rets,
    avg,
    median: median(xs),
    winRate,
    direction,
    hitRate: direction === "bullish" ? winRate : 1 - winRate,
    best: Math.max(...xs),
    worst: Math.min(...xs),
    stdev: Math.sqrt(xs.reduce((a, x) => a + (x - avg) ** 2, 0) / xs.length),
  };
}

export interface MonthCell {
  year: number;
  month: number;
  ret: number | null;
}

/** % return of every calendar month in every year (last close of month vs last close of the previous month). */
export function monthlyReturns(s: Series): { years: number[]; cells: MonthCell[]; avg: (number | null)[]; winRate: (number | null)[] } {
  const lastByMonth = new Map<string, number>();
  for (let k = 0; k < s.dates.length; k++) lastByMonth.set(s.dates[k].slice(0, 7), s.closes[k]);
  const years = [...new Set(s.dates.map((d) => Number(d.slice(0, 4))))].sort((a, b) => a - b);
  const cells: MonthCell[] = [];
  for (const y of years) {
    for (let m = 0; m < 12; m++) {
      const key = `${y}-${String(m + 1).padStart(2, "0")}`;
      const prevKey = m === 0 ? `${y - 1}-12` : `${y}-${String(m).padStart(2, "0")}`;
      const a = lastByMonth.get(prevKey);
      const b = lastByMonth.get(key);
      cells.push({ year: y, month: m, ret: a != null && b != null ? (b / a - 1) * 100 : null });
    }
  }
  const avg: (number | null)[] = [];
  const winRate: (number | null)[] = [];
  for (let m = 0; m < 12; m++) {
    const xs = cells.filter((c) => c.month === m && c.ret != null).map((c) => c.ret!);
    avg.push(xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    winRate.push(xs.length ? xs.filter((x) => x > 0).length / xs.length : null);
  }
  return { years, cells, avg, winRate };
}

/**
 * Strongest seasonal windows starting in the next `lookaheadDays`, for windows of
 * the given lengths. Ranked by directional hit rate, then size of the average move.
 */
export function upcomingPatterns(
  grid: Map<number, (number | null)[]>,
  years: number[],
  fromIndex: number,
  { lookaheadDays = 30, lengths = [7, 10, 14, 21, 30], minHit = 0.7, limit = 8 } = {},
): PatternStats[] {
  const found: PatternStats[] = [];
  for (let k = fromIndex; k < fromIndex + lookaheadDays; k++) {
    // Starts past Dec 31 wrap to early January.
    const s = k % 365;
    for (const len of lengths) {
      const e = s + len;
      const p = patternStats(grid, years, s, e);
      if (p && p.years.length >= Math.min(5, years.length) && p.hitRate >= minHit) found.push(p);
    }
  }
  found.sort((a, b) => b.hitRate - a.hitRate || Math.abs(b.avg) - Math.abs(a.avg));
  // Keep patterns that don't overlap a better one already chosen.
  const chosen: PatternStats[] = [];
  for (const p of found) {
    if (chosen.some((c) => p.start < c.end && c.start < p.end)) continue;
    chosen.push(p);
    if (chosen.length >= limit) break;
  }
  return chosen.sort((a, b) => a.start - b.start);
}

const inWindow = (idx: number, start: number, end: number) => (end <= 364 ? idx >= start && idx <= end : idx >= start || idx <= end - 365);

export interface DailyRet {
  date: string;
  ret: number; // % change from the previous close
}

/** Daily % returns in the selected years (a window that crosses New Year counts its January days in the next year). */
export function dailyReturns(s: Series, years: number[], start?: number, end?: number): DailyRet[] {
  const set = new Set(years);
  const out: DailyRet[] = [];
  for (let k = 1; k < s.dates.length; k++) {
    const d = s.dates[k];
    const idx = dayIndex(d);
    const y = Number(d.slice(0, 4));
    const owner = start != null && end != null && end > 364 && idx <= end - 365 ? y - 1 : y;
    if (!set.has(owner)) continue;
    if (start != null && end != null && !inWindow(idx, start, end)) continue;
    out.push({ date: d, ret: (s.closes[k] / s.closes[k - 1] - 1) * 100 });
  }
  return out;
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

/** Average daily return and share of up days for each weekday. */
export function weekdayStats(rets: DailyRet[]): { day: string; avg: number; win: number; n: number }[] {
  return WEEKDAYS.map((day, i) => {
    const xs = rets.filter((r) => new Date(`${r.date}T12:00:00Z`).getUTCDay() === i + 1).map((r) => r.ret);
    const n = xs.length;
    return { day, n, avg: n ? xs.reduce((a, b) => a + b, 0) / n : 0, win: n ? xs.filter((x) => x > 0).length / n : 0 };
  });
}

const stdev = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length);
};

/** How lively the window is: daily volatility inside it vs. across the whole year. 1 = normal. */
export function volatilityRatio(inside: DailyRet[], all: DailyRet[]): number | null {
  const a = stdev(inside.map((r) => r.ret));
  const b = stdev(all.map((r) => r.ret));
  return a > 0 && b > 0 ? a / b : null;
}

export interface WindowRisk {
  /** Trading the window every year, compounded, %. */
  compounded: number;
  /** Spread of the yearly window returns, %. */
  volatility: number;
  /** Average return divided by its spread (higher = steadier). */
  returnRisk: number | null;
  /** Deepest fall of the compounded result from a previous high, %. */
  maxDrawdown: number;
}

/** Risk of trading the window in its direction every year (oldest year first). */
export function windowRisk(stats: PatternStats): WindowRisk {
  const sign = stats.direction === "bullish" ? 1 : -1;
  const xs = [...stats.years].sort((a, b) => a.year - b.year).map((r) => sign * r.ret);
  let eq = 1;
  let peak = 1;
  let dd = 0;
  for (const x of xs) {
    eq *= 1 + x / 100;
    peak = Math.max(peak, eq);
    dd = Math.min(dd, eq / peak - 1);
  }
  const vol = stdev(xs);
  const avg = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  return { compounded: (eq - 1) * 100, volatility: vol, returnRisk: vol > 0 ? avg / vol : null, maxDrawdown: dd * 100 };
}

/** Calendar months (0–11) that the window touches. */
export function windowMonths(start: number, end: number): Set<number> {
  const out = new Set<number>();
  for (let i = start; i <= end; i++) out.add(indexToDate(i % 365).month);
  return out;
}
