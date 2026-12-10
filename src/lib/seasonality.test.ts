import { describe, expect, it } from "vitest";
import {
  SEASONAL_PAIRS,
  completeYears,
  dayIndex,
  indexLabel,
  monthlyReturns,
  patternStats,
  seasonalCurve,
  upcomingPatterns,
  yearGrid,
  type Series,
} from "./seasonality";
import { dailyReturns, volatilityRatio, weekdayStats, windowMonths, windowRisk } from "./seasonality";

/** Synthetic daily series: price rises through March and falls in September, every year. */
function synthetic(years: number[]): Series {
  const dates: string[] = [];
  const closes: number[] = [];
  let p = 100;
  for (const y of years) {
    for (let d = new Date(Date.UTC(y, 0, 1)); d.getUTCFullYear() === y; d.setUTCDate(d.getUTCDate() + 1)) {
      const wd = d.getUTCDay();
      if (wd === 0 || wd === 6) continue;
      const m = d.getUTCMonth();
      p *= m === 2 ? 1.004 : m === 8 ? 0.996 : 1;
      dates.push(d.toISOString().slice(0, 10));
      closes.push(p);
    }
  }
  return { dates, closes };
}

describe("calendar indexing", () => {
  it("maps dates to fixed day slots", () => {
    expect(dayIndex("2026-01-01")).toBe(0);
    expect(dayIndex("2026-03-01")).toBe(59);
    expect(dayIndex("2024-02-29")).toBe(58);
    expect(dayIndex("2026-12-31")).toBe(364);
    expect(indexLabel(59)).toBe("Mar 1");
  });
  it("lists the 28 major crosses in quoting order", () => {
    expect(SEASONAL_PAIRS.length).toBe(28);
    expect(SEASONAL_PAIRS.slice(0, 3)).toEqual(["EURGBP", "EURAUD", "EURNZD"]);
    expect(SEASONAL_PAIRS).toContain("USDJPY");
    expect(SEASONAL_PAIRS).not.toContain("JPYUSD");
  });
});

describe("seasonal patterns", () => {
  const s = synthetic([2019, 2020, 2021, 2022, 2023]);
  const grid = yearGrid(s);
  const years = completeYears(grid);
  it("finds complete years", () => {
    expect(years).toEqual([2019, 2020, 2021, 2022, 2023]);
  });
  it("builds a curve that rises in March and falls in September", () => {
    const c = seasonalCurve(grid, years);
    expect(c[0]).toBeCloseTo(0);
    expect(c[dayIndex("2026-03-31")] - c[dayIndex("2026-03-01")]).toBeGreaterThan(5);
    expect(c[dayIndex("2026-09-30")] - c[dayIndex("2026-09-01")]).toBeLessThan(-5);
  });
  it("scores a March window as bullish every year", () => {
    const p = patternStats(grid, years, dayIndex("2026-03-02"), dayIndex("2026-03-27"))!;
    expect(p.direction).toBe("bullish");
    expect(p.winRate).toBe(1);
    expect(p.hitRate).toBe(1);
    expect(p.years.length).toBe(5);
    expect(patternStats(grid, years, 100, 90)).toBeNull();
  });
  it("finds the September decline as an upcoming bearish pattern", () => {
    const found = upcomingPatterns(grid, years, dayIndex("2026-08-25"), { lookaheadDays: 20 });
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((p) => p.direction === "bearish")).toBe(true);
  });
  it("runs windows across the new year", () => {
    const p = patternStats(grid, years, dayIndex("2026-12-20"), 365 + dayIndex("2027-01-10"))!;
    expect(p.years.length).toBe(4); // the last year has no following January
    expect(p.winRate).toBe(0); // flat price in Dec/Jan in this synthetic series
    const found = upcomingPatterns(grid, years, dayIndex("2026-12-20"), { lookaheadDays: 90, minHit: 0.9 });
    expect(found.some((f) => f.start >= dayIndex("2027-02-01") && f.direction === "bullish")).toBe(true);
  });
  it("computes monthly returns and win rates", () => {
    const m = monthlyReturns(s);
    expect(m.avg[2]!).toBeGreaterThan(5);
    expect(m.winRate[2]).toBe(1);
    expect(m.winRate[8]).toBe(0);
    expect(m.cells.find((c) => c.year === 2019 && c.month === 0)?.ret).toBeNull();
  });
});

describe("seasonality analytics", () => {
  // Two years of weekday closes: up 0.1% every Monday, flat otherwise.
  const dates: string[] = [];
  const closes: number[] = [];
  let px = 1;
  for (let t = Date.UTC(2024, 0, 1); t <= Date.UTC(2025, 11, 31); t += 86_400_000) {
    const d = new Date(t);
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    if (wd === 1) px *= 1.001;
    dates.push(d.toISOString().slice(0, 10));
    closes.push(px);
  }
  const s = { dates, closes };

  it("finds the weekday edge", () => {
    const w = weekdayStats(dailyReturns(s, [2024, 2025]));
    expect(w[0].day).toBe("Mon");
    expect(w[0].avg).toBeCloseTo(0.1, 6);
    expect(w[0].win).toBeGreaterThan(0.9);
    expect(w[2].avg).toBeCloseTo(0, 9);
  });

  it("keeps only days in the window, including across New Year", () => {
    const inside = dailyReturns(s, [2024], 355, 375); // ~Dec 22 → Jan 11
    expect(inside.every((r) => r.date >= "2024-12-21" && r.date <= "2025-01-11")).toBe(true);
    expect(inside.some((r) => r.date.startsWith("2025-01"))).toBe(true);
  });

  it("measures volatility ratio and window risk", () => {
    const all = dailyReturns(s, [2024, 2025]);
    expect(volatilityRatio(all, all)).toBeCloseTo(1, 9);
    const risk = windowRisk({ start: 0, end: 10, years: [{ year: 2020, ret: 2 }, { year: 2021, ret: -1 }, { year: 2022, ret: 3 }], avg: 4 / 3, median: 2, winRate: 2 / 3, direction: "bullish", hitRate: 2 / 3, best: 3, worst: -1, stdev: 0 });
    expect(risk.compounded).toBeCloseTo((1.02 * 0.99 * 1.03 - 1) * 100, 6);
    expect(risk.maxDrawdown).toBeCloseTo(-1, 6);
    expect(risk.returnRisk).toBeGreaterThan(0);
  });

  it("lists the months a window touches", () => {
    expect([...windowMonths(350, 380)].sort((a, b) => a - b)).toEqual([0, 11]);
  });
});
