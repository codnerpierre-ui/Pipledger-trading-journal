import { describe, expect, it } from "vitest";
import { alignMany, applyQuotes, bucketCloses, defaultTf, parseQuote, timeframesFor, currencyLines, performance, rangeStart, ranking, spread } from "./perf";

describe("performance compare", () => {
  it("aligns series, null before the first price and carrying gaps", () => {
    const a = alignMany({ A: { t: [1, 3], c: [10, 11] }, B: { t: [2, 3], c: [5, 6] } });
    expect(a.t).toEqual([1, 2, 3]);
    expect(a.cols.A).toEqual([10, 10, 11]);
    expect(a.cols.B).toEqual([null, 5, 6]);
  });

  it("measures % for prices and basis points for yields", () => {
    expect(performance([null, 100, 110, 95], "price")).toEqual([null, 0, 10, -5]);
    expect(performance([4.2, 4.35, 4.05], "yield")).toEqual([0, 15, -15]);
    expect(performance([42.0, 43.5], "yield")).toEqual([0, 15]); // older ×10 quotes
  });

  it("builds spreads and rankings", () => {
    expect(spread([0, 2, null], [0, -1, 3])).toEqual([0, 3, null]);
    expect(ranking({ A: [0, 2, null], B: [0, 5] }).map((r) => r.id)).toEqual(["B", "A"]);
  });

  it("derives currency indices from the USD pairs", () => {
    const flat = { t: [1, 2], c: [1, 1] };
    const a = alignMany({
      "EURUSD=X": { t: [1, 2], c: [1.1, 1.1] }, "GBPUSD=X": { t: [1, 2], c: [1.3, 1.3] }, "AUDUSD=X": { t: [1, 2], c: [0.66, 0.66] },
      "NZDUSD=X": { t: [1, 2], c: [0.6, 0.6] }, "USDJPY=X": { t: [1, 2], c: [150, 165] }, "USDCAD=X": { t: [1, 2], c: [1.38, 1.38] },
      "USDCHF=X": flat,
    });
    const lines = currencyLines(a);
    expect(lines.JPY[1]).toBeLessThan(-8); // yen fell 10% against the dollar
    expect(lines.USD[1]).toBeGreaterThan(0);
    expect(lines.EUR[0]).toBe(0);
  });

  it("starts YTD on January 1st", () => {
    expect(rangeStart("YTD", new Date("2026-12-10T00:00:00Z"))).toBe(Date.UTC(2026, 0, 1) / 1000);
  });

  it("reads live quotes and puts them on the chart", () => {
    expect(parseQuote({ chart: { result: [{ meta: { regularMarketPrice: 1.1, regularMarketTime: 500 } }] } })).toEqual({ price: 1.1, time: 500 });
    expect(parseQuote({ chart: { result: [{ meta: {} }] } })).toBeNull();
    const a = { t: [0, 300], cols: { A: [1, 2], B: [10, 11] } };
    // Inside the last bar: moves its close.
    expect(applyQuotes(a, { A: { price: 2.5, time: 400 } }, 300)).toEqual({ t: [0, 300], cols: { A: [1, 2.5], B: [10, 11] } });
    // Past it: a new point, B carries its last price.
    expect(applyQuotes(a, { A: { price: 3, time: 620 } }, 300)).toEqual({ t: [0, 300, 600], cols: { A: [1, 2, 3], B: [10, 11, 11] } });
    // Stale quote: unchanged.
    expect(applyQuotes(a, { A: { price: 9, time: 100 } }, 300)).toBe(a);
  });

  it("offers timeframes that fit the range", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    expect(timeframesFor("1D", now)).toEqual(["1m", "5m", "15m", "30m", "1H"]);
    expect(timeframesFor("5D", now)).toEqual(["1m", "5m", "15m", "30m", "1H", "4H"]);
    expect(timeframesFor("1M", now)).toEqual(["5m", "15m", "30m", "1H", "4H", "1D"]);
    expect(timeframesFor("1Y", now)).toEqual(["1H", "4H", "1D", "1W"]);
    expect(timeframesFor("5Y", now)).toEqual(["1D", "1W"]);
    expect(defaultTf("1M")).toBe("1H");
  });

  it("buckets closes into bigger bars", () => {
    const h = 3600;
    expect(bucketCloses({ t: [0, h, 4 * h, 5 * h], c: [1, 2, 3, 4] }, 4 * h)).toEqual({ t: [0, 4 * h], c: [2, 4] });
  });
});
