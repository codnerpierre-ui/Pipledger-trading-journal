import { describe, expect, it } from "vitest";
import { addDays, cleanEntry, dayKey, isDateKey, weekDays, weekStart, weekStats, type ReviewTrade } from "./review";

const t = (id: string, pair: string, closedAt: string, pnl: number, extra: Partial<ReviewTrade> = {}): ReviewTrade => ({
  id, pair, direction: "LONG", status: "CLOSED", entryPrice: 1, exitPrice: 1.01, pnl, openedAt: closedAt, closedAt, ...extra,
});

describe("daily plan and weekly review", () => {
  it("keeps known fields only", () => {
    expect(cleanEntry("day", { bias: " Long EURUSD ", mood: "calm", grade: "B", hack: "x", went: "" })).toEqual({ bias: " Long EURUSD ", mood: "calm", grade: "B" });
    expect(cleanEntry("day", { mood: "sleepy", grade: "Z" })).toEqual({});
    expect(cleanEntry("week", { worked: "patience", rating: 4, bias: "x" })).toEqual({ worked: "patience", rating: 4 });
    expect(cleanEntry("week", { rating: 9 })).toEqual({});
    expect(cleanEntry("day", "x")).toBeNull();
    expect((cleanEntry("day", { plan: "a".repeat(5000) }) as { plan: string }).plan.length).toBe(4000);
  });

  it("works with days in the trader's time zone", () => {
    // 02:30 UTC on Dec 11 is still Dec 10 in Santo Domingo (UTC-4)
    expect(dayKey("2026-12-11T02:30:00Z", "America/Santo_Domingo")).toBe("2026-12-10");
    expect(dayKey("2026-12-11T02:30:00Z", "UTC")).toBe("2026-12-11");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekStart("2026-12-10")).toBe("2026-12-07"); // Thursday → Monday
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // Sunday belongs to the week that started Monday
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
    expect(weekDays("2026-12-07")[6]).toBe("2026-12-13");
    expect(isDateKey("2026-12-10")).toBe(true);
    expect(isDateKey("2026-13-40")).toBe(false);
  });

  it("sums up a week", () => {
    const trades = [
      t("a", "EURUSD", "2026-12-07T10:00:00Z", 120, { followedPlan: true }),
      t("b", "EURUSD", "2026-12-08T10:00:00Z", -50, { followedPlan: false, ruleBreaks: ["moved-stop", "fomo-entry"] }),
      t("c", "XAUUSD", "2026-12-09T15:00:00Z", 300, { followedPlan: true }),
      t("d", "GBPUSD", "2026-12-11T03:00:00Z", -80, { ruleBreaks: ["moved-stop"] }), // Dec 10 in UTC-4
      t("e", "GBPUSD", "2026-12-14T15:00:00Z", 999), // next week
    ];
    const w = weekStats(trades, "2026-12-07", "America/Santo_Domingo");
    expect(w.summary.closedTrades).toBe(4);
    expect(w.summary.netPnl).toBe(290);
    expect(w.byDay.map((d) => d.net)).toEqual([120, -50, 300, -80, 0, 0, 0]);
    expect(w.byPair[0]).toEqual({ pair: "XAUUSD", net: 300, trades: 1 });
    expect(w.best?.id).toBe("c");
    expect(w.worst?.id).toBe("d");
    expect(w.followedPlan).toBeCloseTo(2 / 3, 6);
    expect(w.ruleBreaks[0]).toEqual({ slug: "moved-stop", count: 2 });
  });
});
