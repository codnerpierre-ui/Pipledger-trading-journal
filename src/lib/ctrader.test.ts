import { describe, expect, it } from "vitest";
import { assetName, ctAuthorizeUrl, lotsToVolume, mapSymbols, mergeCandles, parseAccounts, parseReconcile, parseSymbolInfo, parseTrader, parseUnrealized, relativeDistance, toCandles } from "./ctrader";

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

describe("account state and orders", () => {
  it("reads the account balance with its money digits", () => {
    expect(parseTrader({ trader: { ctidTraderAccountId: 1, balance: 1234567, moneyDigits: 2, depositAssetId: 15, leverageInCents: 50000, brokerName: "Fusion Markets" } }))
      .toEqual({ balance: 12345.67, moneyDigits: 2, depositAssetId: 15, leverage: 500, broker: "Fusion Markets" });
    expect(parseTrader({})).toBe(null);
  });
  it("reads open positions and pending orders", () => {
    const r = parseReconcile({
      position: [{ positionId: 9, tradeData: { symbolId: 1, volume: 1000000, tradeSide: 2, openTimestamp: 1765000000000 }, positionStatus: 1, swap: -120, price: 1.1612, stopLoss: 1.165, commission: -350, moneyDigits: 2 }],
      order: [
        { orderId: 5, tradeData: { symbolId: 41, volume: 500, tradeSide: 1 }, orderType: 2, limitPrice: 4210.5, takeProfit: 4300 },
        { orderId: 6, tradeData: { symbolId: 41, volume: 500, tradeSide: 1 }, orderType: 4, stopPrice: 4000 },
      ],
    });
    expect(r.positions).toEqual([{ positionId: 9, symbolId: 1, side: "sell", volume: 1000000, entry: 1.1612, sl: 1.165, tp: null, openedAt: 1765000000, swap: -1.2, commission: -3.5 }]);
    expect(r.orders).toEqual([{ orderId: 5, symbolId: 41, side: "buy", volume: 500, type: "limit", price: 4210.5, sl: null, tp: 4300, createdAt: null }]);
  });
  it("reads unrealised P&L and the deposit currency", () => {
    expect(parseUnrealized({ positionUnrealizedPnL: [{ positionId: 9, grossUnrealizedPnL: 2500, netUnrealizedPnL: 2150 }], moneyDigits: 2 })).toEqual({ 9: 21.5 });
    expect(assetName({ asset: [{ assetId: 15, name: "USD", displayName: "USD" }, { assetId: 3, name: "EUR" }] }, 3)).toBe("EUR");
  });
  it("turns lots into the broker's volume, on its step and within its limits", () => {
    const fx = parseSymbolInfo({ symbol: [{ symbolId: 1, digits: 5, lotSize: 10000000, minVolume: 100000, maxVolume: 10000000000, stepVolume: 100000 }] })[1];
    expect(lotsToVolume(0.1, fx)).toBe(1000000);
    expect(lotsToVolume(0.123, fx)).toBe(1200000);
    expect(lotsToVolume(0.001, fx)).toBe(null);
    expect(lotsToVolume(0, fx)).toBe(null);
  });
  it("gives stop and target distances in 1/100000, on the symbol's tick", () => {
    expect(relativeDistance(0.0020, 5)).toBe(200);
    expect(relativeDistance(-0.0020, 5)).toBe(200);
    expect(relativeDistance(0.257, 3)).toBe(25700);
    expect(relativeDistance(12.34, 2)).toBe(1234000);
    expect(relativeDistance(0.000001, 5)).toBe(1);
  });
  it("asks for the trading permission only when told to", () => {
    expect(ctAuthorizeUrl("id", "https://x/cb", "s")).toContain("scope=accounts");
    expect(ctAuthorizeUrl("id", "https://x/cb", "s", "trading")).toContain("scope=trading");
  });
});

describe("spot prices", () => {
  it("reads bid and ask for the symbol asked", async () => {
    const { parseSpot } = await import("./ctrader");
    expect(parseSpot({ symbolId: 1, bid: 107345, ask: 107352, timestamp: 1797520000123 }, 1)).toEqual({ bid: 1.07345, ask: 1.07352, time: 1797520000 });
    expect(parseSpot({ symbolId: 1, ask: 107352 }, 1)).toEqual({ bid: null, ask: 1.07352, time: null });
    expect(parseSpot({ symbolId: 2, bid: 107345 }, 1)).toBe(null);
    expect(parseSpot({ symbolId: 1 }, 1)).toBe(null);
  });
});
