import { describe, expect, it } from "vitest";
import { guardDay, lotsFor, propGuard, type GuardRules, type GuardTrade } from "./prop-guard";

const rules: GuardRules = { startingBalance: 100_000, profitTarget: 10_000, maxDrawdown: 10_000, dailyLossLimit: 5_000, drawdownMode: "static", resetZone: "Europe/Prague", riskPercent: 1 };
const t = (pnl: number, closedAt: string | null, initialRisk: number | null = null): GuardTrade => ({ pnl, openedAt: closedAt ?? "2026-12-14T10:00:00Z", closedAt, initialRisk });
const NOW = new Date("2026-12-14T15:00:00Z"); // 16:00 in Prague

describe("prop guard", () => {
  it("counts the day from the reset time", () => {
    expect(guardDay("2026-12-13T23:30:00Z", "Europe/Prague")).toBe("2026-12-14"); // 00:30 Prague
    expect(guardDay("2026-12-13T23:30:00Z", "UTC")).toBe("2026-12-13");
    expect(guardDay("2026-12-14T22:30:00Z", "NY5PM")).toBe("2026-12-15"); // 17:30 New York
    expect(guardDay("2026-12-14T21:30:00Z", "NY5PM")).toBe("2026-12-14");
  });

  it("is ok with plenty of room and sizes the next trade by the plan", () => {
    const g = propGuard(rules, [t(2000, "2026-12-10T12:00:00Z"), t(-500, "2026-12-14T09:00:00Z")], NOW);
    expect(g).toMatchObject({ balance: 101_500, net: 1500, pnlToday: -500, dailyRoom: 4500, totalRoom: 11_500, room: 4500, level: "ok", targetLeft: 8500 });
    expect(g.riskBudget).toBe(1015); // 1% of balance
  });

  it("warns as the daily room shrinks, counting open risk", () => {
    const g = propGuard(rules, [t(-2800, "2026-12-14T09:00:00Z"), t(0, null, 500)], NOW);
    expect(g.dailyRoom).toBe(2200);
    expect(g.room).toBe(1700);
    expect(g.level).toBe("caution"); // (2200 - 500) / 5000 = 34% left
    expect(propGuard(rules, [t(-3900, "2026-12-14T09:00:00Z")], NOW).level).toBe("danger"); // 22% left
  });

  it("is breached at the daily limit", () => {
    const g = propGuard(rules, [t(-5200, "2026-12-14T09:00:00Z")], NOW);
    expect(g.level).toBe("breached");
    expect(g.riskBudget).toBe(0);
    expect(g.message).toContain("Daily loss limit reached");
  });

  it("yesterday's losses don't count against today", () => {
    const g = propGuard(rules, [t(-4800, "2026-12-13T12:00:00Z")], NOW);
    expect(g.dailyRoom).toBe(5000);
    expect(g.totalRoom).toBe(5200);
  });

  it("trails the drawdown from the peak", () => {
    const g = propGuard({ ...rules, drawdownMode: "trailing", dailyLossLimit: null }, [t(6000, "2026-12-10T12:00:00Z"), t(-3000, "2026-12-11T12:00:00Z")], NOW);
    expect(g.floor).toBe(96_000); // 106k peak - 10k
    expect(g.totalRoom).toBe(7000);
    expect(propGuard({ ...rules, dailyLossLimit: null, maxDrawdown: null, profitTarget: null }, [], NOW).level).toBe("none");
  });

  it("works out lots for a stop", () => {
    expect(lotsFor("EURUSD", 1000, 1.1, 1.098, undefined)).toMatchObject({ lots: 5, stopPips: 20, perLotPip: 10 });
    expect(lotsFor("XAUUSD", 500, 2650, 2640)!.lots).toBe(0.5); // 100 pips of $10
    expect(lotsFor("USDJPY", 1000, 150, 149.5)!.lots).toBe(3); // $6.67/pip, 50 pips
    expect(lotsFor("GBPJPY", 1000, 190, 189.5)).toBeNull(); // needs JPY→USD
    expect(lotsFor("GBPJPY", 1000, 190, 189.5, 1 / 150)!.lots).toBe(3);
  });
});
