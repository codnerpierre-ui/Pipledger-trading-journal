import { describe, expect, it } from "vitest";
import type { Candle } from "./backtest";
import { SCAN_PAIRS, scanPair, smartBias, trendState, type PairScan } from "./momentum";

/** Hourly candles following a drift with a little noise. */
function series(n: number, drift: number, start = 1.1): Candle[] {
  const out: Candle[] = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    const o = p;
    p = p * (1 + drift + Math.sin(i * 1.7) * 0.0004);
    out.push({ t: 1_700_000_000 + i * 3600, o, h: Math.max(o, p) * 1.0003, l: Math.min(o, p) * 0.9997, c: p });
  }
  return out;
}

describe("SCAN_PAIRS", () => {
  it("lists the 28 major pairs in market order", () => {
    expect(SCAN_PAIRS.length).toBe(28);
    expect(SCAN_PAIRS.includes("EURUSD")).toBe(true);
    expect(SCAN_PAIRS.includes("USDJPY")).toBe(true);
    expect(SCAN_PAIRS.includes("GBPJPY")).toBe(true);
    expect(SCAN_PAIRS.includes("USDEUR")).toBe(false);
  });
});

describe("trendState", () => {
  it("reads a steady rise as bullish and a fall as bearish", () => {
    const up = trendState(series(200, 0.0008));
    const down = trendState(series(200, -0.0008));
    expect(up?.state).toBe("strong-bull");
    expect(down?.state).toBe("strong-bear");
    expect((up?.rsi ?? 0) > 60).toBe(true);
  });
  it("calls a flat market a range", () => {
    expect(trendState(series(200, 0))?.state).toBe("range");
  });
  it("needs enough bars", () => {
    expect(trendState(series(40, 0.001))).toBe(null);
  });
});

describe("scanPair and smartBias", () => {
  it("scans H1, H4 and D1 from hourly candles", () => {
    const s = scanPair("EURUSD", series(1400, 0.0002));
    expect(s?.h1?.score != null && s.h4?.score != null && s.d1?.score != null).toBe(true);
    expect((s?.change ?? 0) > 0).toBe(true);
    expect(smartBias(s!).bias.endsWith("long")).toBe(true);
  });

  it("weights the higher timeframes and leans on hedge funds", () => {
    const st = (score: number) => ({ state: "range" as const, score, rsi: 50 });
    const p: PairScan = { id: "EURUSD", price: 1.1, change: 0, h1: st(-1), h4: st(0.5), d1: st(0.5) };
    expect(smartBias(p).score).toBe(13); // (0.5*0.4 + 0.5*0.35 - 1*0.25) / 1
    const withFunds = smartBias(p, { EUR: 90, USD: 10 });
    expect(withFunds.funds).toBe(0.8);
    expect(withFunds.score).toBe(26); // 0.125*0.8 + 0.8*0.2
    expect(withFunds.bias).toBe("long");
    expect(smartBias({ ...p, h1: st(-1), h4: st(-1), d1: st(-1) }).bias).toBe("strong-short");
  });
});
