import { describe, expect, it } from "vitest";
import { ctAuthorizeUrl, mapSymbols, mergeCandles, parseAccounts, toCandles } from "./ctrader";

describe("cTrader", () => {
  it("reads trendbars as candles", () => {
    const out = toCandles({ trendbar: [
      { low: 108150, deltaOpen: 12, deltaHigh: 40, deltaClose: 30, utcTimestampInMinutes: 29_000_060, volume: 5 },
      { low: 108100, deltaOpen: 50, deltaHigh: 60, deltaClose: 10, utcTimestampInMinutes: 29_000_000, volume: 5 },
    ] }, 5);
    expect(out).toEqual([
      { t: 29_000_000 * 60, o: 1.0815, h: 1.0816, l: 1.081, c: 1.0811 },
      { t: 29_000_060 * 60, o: 1.08162, h: 1.0819, l: 1.0815, c: 1.0818 },
    ]);
    expect(toCandles({ trendbar: [{ low: 15012345, deltaClose: 100, utcTimestampInMinutes: 1 }] }, 3)[0].c).toBe(150.124);
    expect(toCandles(null, 5)).toEqual([]);
  });
  it("maps broker symbol names to chart markets", () => {
    const m = mapSymbols({ symbol: [
      { symbolId: 1, symbolName: "EURUSD", enabled: true },
      { symbolId: 2, symbolName: "XTIUSD", enabled: true },
      { symbolId: 3, symbolName: "US500" },
      { symbolId: 4, symbolName: "DE40" },
      { symbolId: 5, symbolName: "EURUSD.m" },
      { symbolId: 6, symbolName: "GBPUSD", enabled: false },
    ] });
    expect(m.EURUSD).toBe(1);
    expect(m.USOIL).toBe(2);
    expect(m.SPX500).toBe(3);
    expect(m.GER40).toBe(4);
    expect(m.GBPUSD).toBeUndefined();
  });
  it("reads accounts, merges chunks and builds the sign-in link", () => {
    expect(parseAccounts({ ctidTraderAccount: [{ ctidTraderAccountId: 77, isLive: true, traderLogin: 123, brokerTitleShort: "Fusion Markets" }, { ctidTraderAccountId: 0 }] }))
      .toEqual([{ id: 77, live: true, login: 123, broker: "Fusion Markets" }]);
    const a = [{ t: 1, o: 1, h: 1, l: 1, c: 1 }, { t: 2, o: 1, h: 1, l: 1, c: 1 }];
    expect(mergeCandles(a, [{ t: 2, o: 2, h: 2, l: 2, c: 2 }, { t: 0, o: 0, h: 0, l: 0, c: 0 }]).map((k) => k.t)).toEqual([0, 1, 2]);
    const u = new URL(ctAuthorizeUrl("id1", "https://pipledger.app/api/broker/ctrader/callback", "st"));
    expect(u.searchParams.get("scope")).toBe("accounts");
    expect(u.searchParams.get("redirect_uri")).toBe("https://pipledger.app/api/broker/ctrader/callback");
  });
});
