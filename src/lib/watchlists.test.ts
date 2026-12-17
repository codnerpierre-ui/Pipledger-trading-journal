import { describe, expect, it } from "vitest";
import { cleanCols, cleanWatchlists, listToText, loadWatchlists, moveItem, parseListFile, sectionsOf } from "./watchlists";

describe("watchlists", () => {
  it("keeps valid lists, sections and markets only", () => {
    const w = cleanWatchlists({ active: "b", lists: [
      { id: "a", name: "  Forex  ", items: ["eurusd", "EURUSD", "#Gold", "XAUUSD", "NOPE!", 3] },
      { id: "b", name: "", items: [] },
      { id: "a", name: "Dup", items: ["#"] },
    ] })!;
    expect(w.lists.map((l) => l.id)).toEqual(["a", "b", "ax"]);
    expect(w.lists[0]).toEqual({ id: "a", name: "Forex", items: ["EURUSD", "#Gold", "XAUUSD"] });
    expect(w.lists[1].name).toBe("Watchlist 2");
    expect(w.lists[2].items).toEqual(["#Section"]);
    expect(w.active).toBe("b");
    expect(cleanWatchlists({ lists: [] })).toBe(null);
    expect(loadWatchlists(null, ["GBPUSD"], ["EURUSD"]).lists[0].items).toEqual(["GBPUSD"]);
  });
  it("splits a list into sections and moves items", () => {
    const items = ["EURUSD", "#Gold", "XAUUSD", "XAGUSD"];
    expect(sectionsOf(items)).toEqual([{ name: null, at: -1, symbols: ["EURUSD"] }, { name: "Gold", at: 1, symbols: ["XAUUSD", "XAGUSD"] }]);
    expect(moveItem(items, 2, -1)).toEqual(["EURUSD", "XAUUSD", "#Gold", "XAGUSD"]);
    expect(moveItem(items, 0, -1)).toBe(items);
  });
  it("reads and writes list files (TradingView format too)", () => {
    expect(parseListFile("###Majors,OANDA:EURUSD,FX:GBPUSD\n###Metals,TVC:GOLD XAUUSD\neurusd")).toEqual(["#Majors", "EURUSD", "GBPUSD", "#Metals", "XAUUSD"]);
    expect(parseListFile("EUR/USD; USD-JPY")).toEqual(["EURUSD", "USDJPY"]);
    expect(listToText({ id: "a", name: "x", items: ["#Majors", "EURUSD", "GBPUSD"] })).toBe("###Majors,EURUSD,GBPUSD");
  });
  it("keeps the chosen columns in order", () => {
    expect(cleanCols(["pct", "last", "bad"])).toEqual(["last", "pct"]);
    expect(cleanCols([])).toEqual(["last", "chg", "pct"]);
  });
});
