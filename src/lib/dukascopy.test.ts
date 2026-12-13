import { describe, expect, it } from "vitest";
import { dkCode, historyOldest } from "./backtest";
import { dkFiles, dkScale, median, parseDkBars } from "./dukascopy";
import { lzmaDecode } from "./lzma";

const bar = (t: number, o: number, c: number, l: number, h: number, v: number) => {
  const b = new Uint8Array(24);
  const d = new DataView(b.buffer);
  d.setInt32(0, t); d.setInt32(4, o); d.setInt32(8, c); d.setInt32(12, l); d.setInt32(16, h); d.setFloat32(20, v);
  return b;
};

describe("dukascopy files", () => {
  it("lists one file per month for hourly bars, with 0-based months", () => {
    const f = dkFiles("XAUUSD", "hour", Date.UTC(2022, 0, 20) / 1000, Date.UTC(2022, 2, 2) / 1000);
    expect(f.map((x) => x.url.split("/datafeed/")[1])).toEqual([
      "XAUUSD/2022/00/BID_candles_hour_1.bi5", "XAUUSD/2022/01/BID_candles_hour_1.bi5", "XAUUSD/2022/02/BID_candles_hour_1.bi5",
    ]);
    expect(f[1].base).toBe(Date.UTC(2022, 1, 1) / 1000);
  });
  it("lists one file per day for minutes, across a year end", () => {
    const f = dkFiles("EURUSD", "min", Date.UTC(2021, 11, 31, 5) / 1000, Date.UTC(2022, 0, 1, 2) / 1000);
    expect(f.map((x) => x.url.split("/datafeed/")[1])).toEqual([
      "EURUSD/2021/11/31/BID_candles_min_1.bi5", "EURUSD/2022/00/01/BID_candles_min_1.bi5",
    ]);
  });
  it("reads big-endian bars and drops flat bars with no volume", () => {
    const raw = new Uint8Array([...bar(0, 1800100, 1801500, 1799000, 1802000, 12.5), ...bar(3600, 1801500, 1801500, 1801500, 1801500, 0), ...bar(7200, 1801500, 1800000, 1799500, 1802100, 3)]);
    const k = parseDkBars(raw, 1000);
    expect(k.length).toBe(2);
    expect(k[0]).toEqual({ t: 1000, o: 1800100, h: 1802000, l: 1799000, c: 1801500 });
    expect(k[1].t).toBe(8200);
  });
  it("finds the price scale from a reference price, with sensible defaults", () => {
    expect(dkScale("XAUUSD", 1801500, 1795.2)).toBe(1000);
    expect(dkScale("EURUSD", 113250, 1.1311)).toBe(100000);
    expect(dkScale("USDJPY", 115100, 115.3)).toBe(1000);
    expect(dkScale("EURUSD", 113250, null)).toBe(100000);
    expect(dkScale("USDJPY", 115100, null)).toBe(1000);
    expect(dkScale("XAUUSD", 1801500, null)).toBe(1000);
    expect(median([3, 1, 2])).toBe(2);
  });
  it("knows which markets have older intraday history", () => {
    expect(dkCode("EURUSD")).toBe("EURUSD");
    expect(dkCode("XAUUSD")).toBe("XAUUSD");
    expect(dkCode("SPX500")).toBe("USA500IDXUSD");
    expect(dkCode("AAPL")).toBe(null);
    const now = Date.UTC(2026, 11, 13) / 1000;
    expect(historyOldest("XAUUSD", "H1", now)).toBe(Date.UTC(2012, 0, 1) / 1000);
    expect(historyOldest("AAPL", "H1", now)).toBe(now - 729 * 86400);
    expect(historyOldest("XAUUSD", "D1", now)).toBe(now - 365 * 25 * 86400);
  });
});

describe("lzma", () => {
  it("decodes a small .lzma file (made with Python's lzma module)", () => {
    const z = Uint8Array.from(atob("XQAAgAD//////////wAilUZsil5vToxgzg9jLV+yrv1gA0sJRZxtMbuSI5nieGb/95HhAA=="), (ch) => ch.charCodeAt(0));
    expect(new TextDecoder().decode(lzmaDecode(z))).toBe("EURUSD 1.0842 EURUSD 1.0842 EURUSD 1.0842 gold 1801.5\n");
  });
});

describe("trading hours", () => {
  it("opens forex at 17:00 New York on Sunday and metals at 18:00", async () => {
    const { sessionOpen } = await import("./live-chart");
    const { BT_BY_ID } = await import("./backtest");
    const eur = BT_BY_ID.get("EURUSD")!;
    const gold = BT_BY_ID.get("XAUUSD")!;
    const at = (iso: string) => Date.parse(iso) / 1000;
    // Sunday 13 Dec 2026, New York is UTC-5.
    expect(sessionOpen(eur, at("2026-12-13T22:42:00Z"))).toBe(true);
    expect(sessionOpen(gold, at("2026-12-13T22:42:00Z"))).toBe(false);
    expect(sessionOpen(gold, at("2026-12-13T23:05:00Z"))).toBe(true);
    expect(sessionOpen(eur, at("2026-12-13T21:30:00Z"))).toBe(false);
    expect(sessionOpen(eur, at("2026-12-12T12:00:00Z"))).toBe(false); // Saturday
    expect(sessionOpen(eur, at("2026-12-11T21:59:00Z"))).toBe(true); // Friday 16:59
    expect(sessionOpen(gold, at("2026-12-15T22:30:00Z"))).toBe(false); // daily break
    expect(sessionOpen(BT_BY_ID.get("AAPL")!, at("2026-12-15T15:00:00Z"))).toBe(null);
    expect(sessionOpen(BT_BY_ID.get("BTCUSD")!, at("2026-12-12T12:00:00Z"))).toBe(true);
  });
});
