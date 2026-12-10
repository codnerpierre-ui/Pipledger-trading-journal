import { describe, expect, it } from "vitest";
import { byExtremity, contrarian, crowd, parseOutlook } from "./sentiment";

const sample = {
  error: false,
  message: "",
  symbols: [
    { name: "EURUSD", shortPercentage: 38, longPercentage: 62, shortVolume: 1200.5, longVolume: 1950.2, longPositions: 5400, shortPositions: 3300, avgShortPrice: 1.1021, avgLongPrice: 1.0987 },
    { name: "GBPJPY", shortPercentage: "82", longPercentage: "18", longPositions: "900", shortPositions: "4100" },
    { name: "XAUUSD", shortPercentage: 51, longPercentage: 49 },
    { name: "BAD" },
  ],
};

describe("parseOutlook", () => {
  it("reads symbols and numbers sent as strings", () => {
    const rows = parseOutlook(sample);
    expect(rows.map((r) => r.symbol)).toEqual(["EURUSD", "GBPJPY", "XAUUSD"]);
    expect(rows[0].avgLongPrice).toBe(1.0987);
    expect(rows[1].longPct).toBe(18);
    expect(rows[1].shortPositions).toBe(4100);
    expect(rows[2].longVolume).toBeNull();
  });
  it("throws on API errors", () => {
    let msg = "";
    try {
      parseOutlook({ error: true, message: "Invalid session" });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toBe("Invalid session");
  });
});

describe("contrarian reads", () => {
  it("labels crowding", () => {
    expect(crowd({ longPct: 80 })).toBe("extreme-long");
    expect(crowd({ longPct: 62 })).toBe("long");
    expect(crowd({ longPct: 50 })).toBe("balanced");
    expect(crowd({ longPct: 35 })).toBe("short");
    expect(crowd({ longPct: 18 })).toBe("extreme-short");
  });
  it("leans against the crowd", () => {
    expect(contrarian({ longPct: 62 }).bias).toBe("bearish");
    expect(contrarian({ longPct: 18 }).bias).toBe("bullish");
    expect(contrarian({ longPct: 49 }).bias).toBe("neutral");
  });
  it("sorts by extremity", () => {
    const rows = parseOutlook(sample).sort(byExtremity);
    expect(rows.map((r) => r.symbol)).toEqual(["GBPJPY", "EURUSD", "XAUUSD"]);
  });
});
