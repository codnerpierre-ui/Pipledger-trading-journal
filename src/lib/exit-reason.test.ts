import { describe, expect, it } from "vitest";
import { exitBreakdown, inferExitReason } from "./exit-reason";

describe("exit reasons", () => {
  it("uses the pair's pip size", () => {
    expect(inferExitReason({ pair: "USDJPY", entryPrice: 150, exitPrice: 150.995, stopLoss: 149.5, takeProfit: 151 })).toBe("TP");
    expect(inferExitReason({ pair: "XAUUSD", entryPrice: 2000, exitPrice: 1990.05, stopLoss: 1990, takeProfit: null })).toBe("SL");
  });

  it("counts how trades ended", () => {
    const b = exitBreakdown([
      { status: "CLOSED", exitReason: "TP", pnl: 100 },
      { status: "CLOSED", exitReason: "TP", pnl: 80 },
      { status: "CLOSED", exitReason: "SL", pnl: -50 },
      { status: "CLOSED", exitReason: null, pnl: 10 },
      { status: "OPEN", exitReason: null, pnl: null },
    ]);
    expect(b.total).toBe(3);
    expect(b.rows.map((r) => [r.reason, r.count, r.netPnl])).toEqual([["TP", 2, 180], ["SL", 1, -50], ["BE", 0, 0], ["MANUAL", 0, 0]]);
  });
});
