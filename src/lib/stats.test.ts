import { describe, expect, it } from "vitest";
import { disciplineBreakdown, equityCurve, rMultiple, summarize, type StatsTrade } from "./stats";

const t = (o: Partial<StatsTrade> & { id: number }): StatsTrade => ({
  direction: "LONG",
  entryPrice: 1.1,
  closedAt: `2026-01-0${o.id}T12:00:00Z`,
  ...o,
});

describe("rMultiple", () => {
  it("uses pnl / initialRisk when available", () => {
    expect(rMultiple(t({ id: 1, pnl: 150, initialRisk: 50 }))).toBe(3);
  });
  it("derives R from prices for longs and shorts", () => {
    expect(rMultiple(t({ id: 1, entryPrice: 1.1, stopLoss: 1.099, exitPrice: 1.102 }))).toBeCloseTo(2);
    expect(rMultiple(t({ id: 1, direction: "SHORT", entryPrice: 1.1, stopLoss: 1.101, exitPrice: 1.1015 }))).toBeCloseTo(-1.5);
  });
  it("returns null without a valid risk", () => {
    expect(rMultiple(t({ id: 1, exitPrice: 1.2 }))).toBeNull();
    expect(rMultiple(t({ id: 1, stopLoss: 1.2, exitPrice: 1.2 }))).toBeNull(); // stop on wrong side
  });
});

const sample: StatsTrade[] = [
  t({ id: 1, pnl: 200, initialRisk: 100, followedPlan: true }),
  t({ id: 2, pnl: -100, initialRisk: 100, followedPlan: true }),
  t({ id: 3, pnl: -300, initialRisk: 100, followedPlan: false }),
  t({ id: 4, pnl: 300, initialRisk: 100 }),
  t({ id: 5, pnl: 0, initialRisk: 100, followedPlan: true }),
  { id: 6, direction: "LONG", entryPrice: 1.1, closedAt: null }, // open
];

describe("summarize", () => {
  const s = summarize(sample);
  it("counts outcomes and ignores open trades", () => {
    expect(s).toMatchObject({ totalTrades: 6, closedTrades: 5, wins: 2, losses: 2, breakevens: 1 });
    expect(s.winRate).toBeCloseTo(0.4);
  });
  it("computes P&L stats", () => {
    expect(s.netPnl).toBe(100);
    expect(s.avgWin).toBe(250);
    expect(s.avgLoss).toBe(-200);
    expect(s.profitFactor).toBeCloseTo(500 / 400);
    expect(s.expectancyUsd).toBe(20);
  });
  it("computes expectancy in R", () => {
    // R values: 2, -1, -3, 3, 0 -> 0.4*2.5 - 0.4*2 = 0.2
    expect(s.expectancyR).toBeCloseTo(0.2);
    expect(s.avgR).toBeCloseTo(0.2);
  });
  it("subtracts fees", () => {
    const f = summarize([t({ id: 1, pnl: 100, fees: 10, initialRisk: 50 })]);
    expect(f.netPnl).toBe(90);
    expect(f.expectancyR).toBeCloseTo(1.8);
  });
  it("handles no trades", () => {
    expect(summarize([])).toMatchObject({ winRate: null, expectancyR: null, netPnl: 0 });
  });
});

describe("equityCurve", () => {
  it("accumulates by close date and tracks max drawdown", () => {
    const shuffled = [sample[3], sample[0], sample[2], sample[1], sample[4], sample[5]];
    const c = equityCurve(shuffled, 1000);
    expect(c.points.map((p) => p.equity)).toEqual([1200, 1100, 800, 1100, 1100]);
    expect(c.finalEquity).toBe(1100);
    expect(c.maxDrawdown).toBe(400);
  });
});

describe("disciplineBreakdown", () => {
  it("splits followed vs broken", () => {
    const d = disciplineBreakdown(sample);
    expect(d).toMatchObject({ tagged: 4, untagged: 2, followed: 3, broken: 1, costOfBrokenRules: -300 });
    expect(d.adherenceRate).toBeCloseTo(0.75);
    expect(d.followedSummary.netPnl).toBe(100);
  });
});
