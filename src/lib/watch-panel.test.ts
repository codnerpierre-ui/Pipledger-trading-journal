import { describe, expect, it } from "vitest";
import { fmtWatch, groupWatch, moveInGroup, sortWatch } from "./watch-panel";

describe("chart watchlist panel", () => {
  const chg: Record<string, number | null> = { EURUSD: 0.2, GBPUSD: -0.4, USDJPY: 0.9, XAUUSD: 1.2, BTCUSD: null };
  const c = (s: string) => chg[s] ?? null;
  it("groups markets in the market list's order", () => {
    const g = groupWatch(["BTCUSD", "EURUSD", "XAUUSD", "GBPUSD"], "custom", c);
    expect(g[0].group).toBe("Forex");
    expect(g[0].symbols).toEqual(["EURUSD", "GBPUSD"]);
    expect(g.map((x) => x.symbols).flat().sort()).toEqual(["BTCUSD", "EURUSD", "GBPUSD", "XAUUSD"]);
  });
  it("sorts by name or by change, unknown change last", () => {
    expect(sortWatch(["GBPUSD", "EURUSD", "USDJPY"], "az", c)).toEqual(["EURUSD", "GBPUSD", "USDJPY"]);
    expect(sortWatch(["GBPUSD", "EURUSD", "USDJPY", "BTCUSD"], "chg", c)).toEqual(["USDJPY", "EURUSD", "GBPUSD", "BTCUSD"]);
    expect(sortWatch(["GBPUSD", "EURUSD", "USDJPY", "BTCUSD"], "chgdown", c)).toEqual(["GBPUSD", "EURUSD", "USDJPY", "BTCUSD"]);
  });
  it("moves a market within its section only", () => {
    const list = ["EURUSD", "XAUUSD", "GBPUSD", "USDJPY"];
    expect(moveInGroup(list, "GBPUSD", -1)).toEqual(["GBPUSD", "XAUUSD", "EURUSD", "USDJPY"]);
    expect(moveInGroup(list, "EURUSD", -1)).toEqual(list);
    expect(moveInGroup(list, "XAUUSD", 1)).toEqual(list);
  });
  it("shows prices with the market's decimals", () => {
    expect(fmtWatch("EURUSD", 1.0734512)).toBe("1.07345");
    expect(fmtWatch("USDJPY", 151.2)).toBe("151.200");
  });
});
