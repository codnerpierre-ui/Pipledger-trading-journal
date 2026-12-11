import { describe, expect, it } from "vitest";
import { cleanSymbol, instrument, isSymbol } from "./instruments";
import { computePnl, normalizePair, pipSize, riskUsd } from "./pips";

describe("instruments", () => {
  it("resolves what traders type", () => {
    expect(instrument("crude oil").symbol).toBe("USOIL");
    expect(instrument("XTIUSD").symbol).toBe("USOIL");
    expect(instrument("US100.cash").symbol).toBe("NAS100");
    expect(instrument("us30").symbol).toBe("US30");
    expect(instrument("XAUUSDm").symbol).toBe("XAUUSD");
    expect(instrument("GOLD#").symbol).toBe("XAUUSD");
    expect(instrument("btc/usdt").symbol).toBe("BTCUSD");
    expect(instrument("DE40").symbol).toBe("GER40");
    expect(instrument("eur/usd").symbol).toBe("EURUSD");
    expect(instrument("GBPJPY.pro").symbol).toBe("GBPJPY");
    expect(instrument("NQZ6")).toMatchObject({ symbol: "NQ", kind: "future", contract: 20 });
    expect(instrument("MES1!")).toMatchObject({ symbol: "MES", contract: 5 });
    expect(instrument("AAPL")).toMatchObject({ symbol: "AAPL", kind: "other", contract: null });
    expect(cleanSymbol(" nas 100 ")).toBe("NAS100");
    expect(isSymbol("BRK.B")).toBe(true);
    expect(isSymbol("")).toBe(false);
    expect(isSymbol("A".repeat(21))).toBe(false);
  });

  it("values moves on oil, indices, crypto and futures", () => {
    // 1 lot of WTI = 1,000 barrels: a $0.42 move is $420 and 42 pips
    expect(computePnl({ pair: "USOIL", direction: "SHORT", entryPrice: 83.131, exitPrice: 82.711, lotSize: 1 })).toEqual({ pnlPips: 42, pnlUsd: 420 });
    expect(computePnl({ pair: "NAS100", direction: "LONG", entryPrice: 21000, exitPrice: 21050, lotSize: 2 })).toEqual({ pnlPips: 50, pnlUsd: 100 });
    expect(computePnl({ pair: "BTCUSD", direction: "LONG", entryPrice: 97000, exitPrice: 98000, lotSize: 0.1 })).toEqual({ pnlPips: 1000, pnlUsd: 100 });
    expect(computePnl({ pair: "NQ", direction: "LONG", entryPrice: 21000, exitPrice: 21010, lotSize: 1 }).pnlUsd).toBe(200);
    expect(riskUsd({ pair: "USOIL", direction: "LONG", entryPrice: 80, stopLoss: 79.5, lotSize: 0.5 })).toBe(250);
    // a euro index or an unknown symbol can't be valued in USD without help
    expect(computePnl({ pair: "GER40", direction: "LONG", entryPrice: 20000, exitPrice: 20010, lotSize: 1 }).pnlUsd).toBeNull();
    expect(computePnl({ pair: "GER40", direction: "LONG", entryPrice: 20000, exitPrice: 20010, lotSize: 1, quoteToUsd: 1.1 }).pnlUsd).toBe(11);
    expect(computePnl({ pair: "AAPL", direction: "LONG", entryPrice: 200, exitPrice: 210, lotSize: 10 })).toEqual({ pnlPips: 1000, pnlUsd: null });
    expect(normalizePair("crude oil")).toBe("USOIL");
    expect(pipSize("US30")).toBe(1);
  });
});
