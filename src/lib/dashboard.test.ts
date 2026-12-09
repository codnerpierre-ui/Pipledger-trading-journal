import { describe, expect, it } from "vitest";
import {
  accountLenses,
  accountMoves,
  commissions,
  consistencyMap,
  dailyPnl,
  edgeScore,
  filterDays,
  kpis,
  monthCalendar,
  revengeIds,
  sessionOf,
  strategyGrades,
  streaks,
  tiltMeter,
  timeBetweenTrades,
  type DashTrade,
} from "./dashboard";

let seq = 0;
const trade = (o: Partial<DashTrade> & { openedAt: string; pnl: number | null }): DashTrade => ({
  id: `t${++seq}`,
  pair: "EURUSD",
  direction: "LONG",
  entryPrice: 1.1,
  exitPrice: o.pnl == null ? null : 1.101,
  stopLoss: 1.099,
  lotSize: 1,
  closedAt: o.pnl == null ? null : new Date(Date.parse(o.openedAt) + 30 * 60_000).toISOString(),
  initialRisk: 100,
  fees: 0,
  setup: null,
  followedPlan: null,
  emotion: null,
  ruleBreaks: [],
  checklistPassed: null,
  account: null,
  ...o,
});

// Local-time ISO helper so day buckets don't depend on the test machine's zone.
const at = (y: number, m: number, d: number, h = 10, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

describe("kpis", () => {
  const now = new Date(2026, 8, 18, 15);
  const trades = [
    trade({ openedAt: at(2026, 9, 17), pnl: -328 }),
    trade({ openedAt: at(2026, 9, 18), pnl: 506 }),
    trade({ openedAt: at(2026, 9, 18, 14), pnl: null }),
  ];
  it("matches the headline numbers", () => {
    const k = kpis(trades, now);
    expect(k.netPnl).toBe(178);
    expect(k.closedTrades).toBe(2);
    expect(k.winRate).toBe(0.5);
    expect(k.profitFactor).toBeCloseTo(506 / 328);
    expect(k.expectancy).toBe(89);
    expect(k.maxDrawdown).toBe(328);
    expect(k.tradesToday).toBe(2);
    expect(k.mtdPnl).toBe(178);
  });
});

describe("daily P&L and calendar", () => {
  const trades = [
    trade({ openedAt: at(2026, 9, 17), pnl: -100 }),
    trade({ openedAt: at(2026, 9, 17, 12), pnl: 40 }),
    trade({ openedAt: at(2026, 9, 18), pnl: 50 }),
    trade({ openedAt: at(2026, 6, 1), pnl: 10 }),
  ];
  it("sums per local day", () => {
    const days = dailyPnl(trades);
    expect(days.map((d) => [d.day, d.pnl, d.trades])).toEqual([
      ["2026-06-01", 10, 1],
      ["2026-09-17", -60, 2],
      ["2026-09-18", 50, 1],
    ]);
    expect(filterDays(days, "30D", new Date(2026, 8, 20)).length).toBe(2);
  });
  it("builds a Monday-first month grid", () => {
    const cal = monthCalendar(2026, 8, dailyPnl(trades));
    expect(cal.cells.length % 7).toBe(0);
    expect(cal.cells[0].day).toBe("2026-08-31"); // Sept 1 2026 is a Tuesday
    expect(cal.total).toBe(-10);
    expect(cal.tradingDays).toBe(2);
  });
});

describe("strategy grades and edge score", () => {
  const trades: DashTrade[] = [];
  for (let i = 0; i < 24; i++) trades.push(trade({ openedAt: at(2026, 3, 1 + (i % 27)), pnl: i % 3 === 0 ? -100 : 250, setup: "Trend continuation" }));
  for (let i = 0; i < 6; i++) trades.push(trade({ openedAt: at(2026, 4, 1 + i), pnl: i % 2 ? -150 : 60, setup: "Breaker block" }));
  it("ranks a proven setup above a leaking one", () => {
    const g = strategyGrades(trades);
    expect(g[0].key).toBe("Trend continuation");
    expect(g[0].status).toBe("READY");
    expect(["A+", "A"]).toContain(g[0].grade);
    const breaker = g.find((x) => x.key === "Breaker block")!;
    expect(breaker.status).toBe("NEEDS WORK");
    expect(breaker.edgeLabel).toBe("Leaking");
  });
  it("names best and weakest setups", () => {
    const e = edgeScore(trades);
    expect(e.best?.key).toBe("Trend continuation");
    expect(e.weakest?.key).toBe("Breaker block");
    expect(e.score).toBeGreaterThan(0);
    expect(e.score).toBeLessThanOrEqual(100);
  });
});

describe("streaks and consistency", () => {
  const pnls = [10, 20, -5, -5, -5, 30, 0, 40];
  const trades = pnls.map((p, i) => trade({ openedAt: at(2026, 9, 1 + i), pnl: p }));
  it("collapses runs and skips breakevens", () => {
    const s = streaks(trades);
    expect(s.runs).toEqual([
      { type: "win", length: 2 },
      { type: "loss", length: 3 },
      { type: "win", length: 2 },
    ]);
    expect(s.bestWin).toBe(2);
    expect(s.worstLoss).toBe(3);
  });
  it("counts active days and green-day streaks", () => {
    const m = consistencyMap(trades, new Date(2026, 8, 10), 4);
    expect(m.weeks.length).toBe(4);
    expect(m.weeks.every((w) => w.length === 7)).toBe(true);
    expect(m.activeDays).toBe(8);
    expect(m.bestStreak).toBe(2);
    expect(m.currentStreak).toBe(1); // the breakeven day reset the run
  });
});

describe("revenge, tilt and timing", () => {
  const loss = trade({ openedAt: at(2026, 9, 18, 9, 0), pnl: -200 }); // closes 9:30
  const quick = trade({ openedAt: at(2026, 9, 18, 9, 35), pnl: -150 }); // 5 min after a loss
  const tagged = trade({ openedAt: at(2026, 9, 18, 13, 0), pnl: 50, ruleBreaks: ["revenge-trade"] });
  const calm = trade({ openedAt: at(2026, 9, 18, 16, 0), pnl: 80 });
  const trades = [loss, quick, tagged, calm];
  it("flags trades taken right after a loss or tagged as revenge", () => {
    const ids = revengeIds(trades);
    expect([...ids].sort()).toEqual([quick.id, tagged.id].sort());
  });
  it("reads the session", () => {
    const t = tiltMeter(trades, new Date(2026, 8, 18, 18));
    expect(t.tradesToday).toBe(4);
    expect(t.lossesToday).toBe(2);
    expect(t.revengeToday).toBe(2);
    expect(t.pnlToday).toBe(-220);
    expect(t.state).not.toBe("CALM");
  });
  it("buckets the wait after the previous close", () => {
    const { buckets } = timeBetweenTrades(trades);
    expect(buckets.find((b) => b.label === "<5m")?.trades).toBe(0);
    expect(buckets.find((b) => b.label === "5-15m")?.trades).toBe(1);
    expect(buckets.find((b) => b.label === "60m+")?.trades).toBe(2);
  });
});

describe("sessions, commissions and accounts", () => {
  it("maps UTC hours to forex sessions", () => {
    expect(sessionOf(new Date("2026-09-18T08:00:00Z"))).toBe("London");
    expect(sessionOf(new Date("2026-09-18T14:00:00Z"))).toBe("New York");
    expect(sessionOf(new Date("2026-09-18T02:00:00Z"))).toBe("Asia");
  });
  it("tracks month-to-date fees", () => {
    const trades = [
      trade({ openedAt: at(2026, 9, 2), pnl: 95, fees: 5 }),
      trade({ openedAt: at(2026, 9, 3), pnl: -55, fees: 5 }),
      trade({ openedAt: at(2026, 8, 3), pnl: 10, fees: 7 }),
    ];
    const c = commissions(trades, new Date(2026, 8, 20));
    expect(c.mtdFees).toBe(10);
    expect(c.mtdTrades).toBe(2);
    expect(c.perTrade).toBe(5);
    expect(c.pctOfProfit).toBeCloseTo(10 / 50);
    expect(c.allTimeFees).toBe(17);
  });
  it("builds account lenses with target progress", () => {
    const trades = [
      trade({ openedAt: at(2026, 9, 2), pnl: 4000, account: "FTMO 100K" }),
      trade({ openedAt: at(2026, 9, 3), pnl: -500, account: "Personal" }),
      trade({ openedAt: at(2026, 9, 4), pnl: 100 }),
    ];
    const lenses = accountLenses(trades, [
      { name: "FTMO 100K", kind: "prop", startingBalance: 100000, profitTarget: 10000, maxDrawdown: 10000 },
    ]);
    const ftmo = lenses.find((l) => l.name === "FTMO 100K")!;
    expect(ftmo.balance).toBe(104000);
    expect(ftmo.targetProgress).toBeCloseTo(0.4);
    expect(lenses.map((l) => l.name)).toContain("Unassigned");
    expect(accountMoves(lenses).closestTarget?.name).toBe("FTMO 100K");
  });
});
