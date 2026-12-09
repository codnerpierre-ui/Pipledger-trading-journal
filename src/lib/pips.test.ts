import { describe, expect, it } from "vitest";
import { pipSize, pipsBetween } from "./pips";

describe("pips", () => {
  it("uses 0.01 for JPY pairs and 0.0001 otherwise", () => {
    expect(pipSize("USDJPY")).toBe(0.01);
    expect(pipSize("EURUSD")).toBe(0.0001);
  });

  it("counts pips in the trade's favour", () => {
    expect(pipsBetween("EURUSD", "LONG", 1.1, 1.1025)).toBe(25);
    expect(pipsBetween("EURUSD", "SHORT", 1.1, 1.1025)).toBe(-25);
    expect(pipsBetween("USDJPY", "SHORT", 150.5, 150)).toBe(50);
  });
});

import { computePnl, riskUsd } from "./pips";

describe("P&L", () => {
  it("EURUSD long win", () => {
    expect(computePnl({ pair: "EUR/USD", direction: "LONG", entryPrice: 1.1, exitPrice: 1.105, lotSize: 1 }))
      .toEqual({ pnlPips: 50, pnlUsd: 500 });
  });
  it("EURUSD short loss on a mini lot", () => {
    expect(computePnl({ pair: "EURUSD", direction: "SHORT", entryPrice: 1.1, exitPrice: 1.102, lotSize: 0.1 }))
      .toEqual({ pnlPips: -20, pnlUsd: -20 });
  });
  it("USDJPY converts with the exit price", () => {
    const r = computePnl({ pair: "USDJPY", direction: "LONG", entryPrice: 150, exitPrice: 150.5, lotSize: 1 });
    expect(r.pnlPips).toBe(50);
    expect(r.pnlUsd).toBeCloseTo(332.23, 2);
  });
  it("crosses give pips only unless a USD rate is given", () => {
    const t = { pair: "EURGBP", direction: "LONG" as const, entryPrice: 0.85, exitPrice: 0.851, lotSize: 1 };
    expect(computePnl(t)).toEqual({ pnlPips: 10, pnlUsd: null });
    expect(computePnl({ ...t, quoteToUsd: 1.25 }).pnlUsd).toBe(125);
  });
  it("gold uses 0.1 pips and 100 oz lots", () => {
    expect(computePnl({ pair: "XAUUSD", direction: "LONG", entryPrice: 2000, exitPrice: 2010, lotSize: 1 }))
      .toEqual({ pnlPips: 100, pnlUsd: 1000 });
  });
  it("open trades have no P&L", () => {
    expect(computePnl({ pair: "EURUSD", direction: "LONG", entryPrice: 1.1, lotSize: 1 }))
      .toEqual({ pnlPips: null, pnlUsd: null });
  });
  it("risk from entry to stop", () => {
    expect(riskUsd({ pair: "GBPUSD", direction: "LONG", entryPrice: 1.27, stopLoss: 1.268, lotSize: 0.5 })).toBe(100);
  });
});
