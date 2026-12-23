import { describe, expect, it } from "vitest";
import { cleanMulti, paneCount, swapWithMain } from "./multi-chart";

describe("multi chart layouts", () => {
  it("falls back to one chart and default markets", () => {
    const s = cleanMulti(null);
    expect(s.layout).toBe("1");
    expect(s.panes.map((p) => p.symbol)).toEqual(["XAUUSD", "GBPUSD", "USDJPY"]);
    expect(s.panes[0].tf).toBe("H1");
  });
  it("keeps good panes and repairs bad ones", () => {
    const s = cleanMulti({ layout: "4", panes: [{ symbol: "BTCUSD", tf: "M15" }, { symbol: "<bad>", tf: "Z9" }] }, "H4");
    expect(s.layout).toBe("4");
    expect(s.panes[0]).toEqual({ symbol: "BTCUSD", tf: "M15" });
    expect(s.panes[1]).toEqual({ symbol: "GBPUSD", tf: "H4" });
    expect(s.panes.length).toBe(3);
    expect(cleanMulti({ layout: "9" }).layout).toBe("1");
  });
  it("counts charts per layout", () => {
    expect(paneCount("1")).toBe(1);
    expect(paneCount("2h")).toBe(2);
    expect(paneCount("3")).toBe(3);
    expect(paneCount("4")).toBe(4);
  });
  it("swaps a side chart with the main one", () => {
    const s = cleanMulti({ layout: "2v", panes: [{ symbol: "XAUUSD", tf: "M5" }] });
    const r = swapWithMain(s, 0, { symbol: "EURUSD", tf: "H1" });
    expect(r.main).toEqual({ symbol: "XAUUSD", tf: "M5" });
    expect(r.state.panes[0]).toEqual({ symbol: "EURUSD", tf: "H1" });
  });
});
