import { describe, expect, it } from "vitest";
import { correlationLabel, correlationMatrix, currencyIndex, currencyStrength, MAJORS, pairPrice, parseRates, pearson, type RateDay } from "./market";

const base = { USD: 1.1, GBP: 0.85, JPY: 160, AUD: 1.65, NZD: 1.8, CAD: 1.5, CHF: 0.95 };

/** n days where USD strengthens 1% a day against everything (fewer USD per EUR). */
function usdRally(n: number): RateDay[] {
  const json = { rates: {} as Record<string, Record<string, number>> };
  for (let i = 0; i < n; i++) {
    const d = `2026-01-${String(i + 1).padStart(2, "0")}`;
    json.rates[d] = { ...base, USD: base.USD * 0.99 ** i };
  }
  return parseRates(json);
}

describe("parseRates", () => {
  it("adds EUR = 1, sorts by date and drops incomplete days", () => {
    const days = parseRates({ rates: { "2026-01-03": { ...base }, "2026-01-02": { ...base }, "2026-01-04": { USD: 1 } } });
    expect(days.map((d) => d.date)).toEqual(["2026-01-02", "2026-01-03"]);
    expect(days[0].rates.EUR).toBe(1);
    expect(parseRates(null)).toEqual([]);
  });
  it("prices pairs as quote per base", () => {
    const [d] = parseRates({ rates: { "2026-01-02": { ...base } } });
    expect(pairPrice(d, "EURUSD")).toBeCloseTo(1.1);
    expect(pairPrice(d, "USDJPY")).toBeCloseTo(160 / 1.1);
    expect(pairPrice(d, "GBPUSD")).toBeCloseTo(1.1 / 0.85);
  });
});

describe("currency strength and index", () => {
  const days = usdRally(10);
  it("ranks the rallying currency strongest", () => {
    const s = currencyStrength(days, 5);
    expect(s[0].ccy).toBe("USD");
    expect(s[0].score).toBe(10);
    expect(s[0].change).toBeGreaterThan(0);
    expect(s.length).toBe(MAJORS.length);
  });
  it("starts every index at 100 and lifts the strong currency", () => {
    const idx = currencyIndex(days, 5);
    expect(idx.dates.length).toBe(6);
    expect(idx.series.USD[0]).toBeCloseTo(100);
    expect(idx.series.USD[5]).toBeGreaterThan(100);
    expect(idx.series.EUR[5]).toBeLessThan(100);
  });
});

describe("correlation", () => {
  it("computes pearson", () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1);
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1);
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull();
  });
  it("finds EURUSD and USDCHF inversely correlated when only USD moves", () => {
    const json = { rates: {} as Record<string, Record<string, number>> };
    const moves = [0, 1.2, -0.8, 0.5, 2, -1.5, 0.3, -0.2, 1, -0.7];
    let usd = 1.1;
    moves.forEach((m, i) => {
      usd *= 1 + m / 100;
      json.rates[`2026-02-${String(i + 1).padStart(2, "0")}`] = { ...base, USD: usd };
    });
    const m = correlationMatrix(parseRates(json), ["EURUSD", "USDCHF", "GBPUSD"], 9);
    expect(m[0][0]).toBe(1);
    expect(m[0][1]!).toBeLessThan(-0.99);
    expect(m[0][2]!).toBeGreaterThan(0.99);
    expect(correlationLabel(m[0][1])).toBe("Very strong negative");
  });
});
