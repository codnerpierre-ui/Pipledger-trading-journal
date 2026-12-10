import { describe, expect, it } from "vitest";
import { LIVE_PAIRS, alignSeries, latest, parseYahooChart, toBars, withLive, type LivePair, type Series } from "./live-market";
import { currencyStrength, pairPrice } from "./market";

const BASE: Record<LivePair, number> = { EURUSD: 1.1, GBPUSD: 1.3, AUDUSD: 0.66, NZDUSD: 0.6, USDJPY: 150, USDCAD: 1.38, USDCHF: 0.88 };
const T0 = Date.UTC(2026, 11, 9, 12, 0) / 1000;

function feed(n: number, step = 300, drift: Partial<Record<LivePair, number>> = {}) {
  const series = Object.fromEntries(LIVE_PAIRS.map((p) => [p, {
    t: Array.from({ length: n }, (_, i) => T0 + i * step),
    c: Array.from({ length: n }, (_, i) => BASE[p] * (1 + (drift[p] ?? 0) * i)),
  }])) as Record<LivePair, Series>;
  return alignSeries(series);
}

describe("parseYahooChart", () => {
  it("skips null closes and uses the live quote for the last bar", () => {
    const json = { chart: { result: [{ meta: { regularMarketPrice: 1.0912, regularMarketTime: 1000 + 700 }, timestamp: [1000, 1300, 1600], indicators: { quote: [{ close: [1.09, null, 1.091] }] } }] } };
    expect(parseYahooChart(json)).toEqual({ t: [1000, 1600], c: [1.09, 1.0912] });
  });
  it("returns null for errors", () => {
    expect(parseYahooChart({ chart: { result: null, error: { code: "Not Found" } } })).toBeNull();
    expect(parseYahooChart(null)).toBeNull();
  });
});

describe("alignSeries", () => {
  it("forward-fills gaps and drops bars before every pair has a price", () => {
    const s = Object.fromEntries(LIVE_PAIRS.map((p) => [p, { t: [100, 200, 300], c: [1, 2, 3] }])) as Record<LivePair, Series>;
    s.USDJPY = { t: [200], c: [150] };
    s.EURUSD = { t: [100, 300], c: [1.1, 1.2] };
    const d = alignSeries(s);
    expect(d.t).toEqual([200, 300]);
    expect(d.pairs.EURUSD).toEqual([1.1, 1.2]);
    expect(d.pairs.USDJPY).toEqual([150, 150]);
  });
});

describe("toBars", () => {
  it("prices crosses from the USD pairs", () => {
    const bars = toBars(feed(3), "M5");
    expect(bars.length).toBe(3);
    expect(pairPrice(bars[0], "EURUSD")).toBeCloseTo(1.1, 9);
    expect(pairPrice(bars[0], "USDJPY")).toBeCloseTo(150, 9);
    expect(pairPrice(bars[0], "EURJPY")).toBeCloseTo(165, 9);
    expect(pairPrice(bars[0], "GBPJPY")).toBeCloseTo(195, 9);
    expect(pairPrice(bars[0], "EURGBP")).toBeCloseTo(1.1 / 1.3, 9);
  });

  it("builds M15 from M5 using the last close of each 15-minute bucket", () => {
    const d = feed(7, 300, { EURUSD: 0.001 }); // 12:00 … 12:30
    const m15 = toBars(d, "M15");
    expect(m15.map((b) => b.date.slice(11, 16))).toEqual(["12:00", "12:15", "12:30"]);
    expect(pairPrice(m15[0], "EURUSD")).toBeCloseTo(1.1 * 1.002, 9); // close of the 12:10 bar
  });

  it("uses plain dates for daily bars stamped at London midnight", () => {
    const d = feed(2, 86_400);
    d.t = [Date.UTC(2026, 6, 8, 23) / 1000, Date.UTC(2026, 6, 9, 23) / 1000]; // BST midnight
    expect(toBars(d, "D1").map((b) => b.date)).toEqual(["2026-07-09", "2026-07-10"]);
  });

  it("shows a currency that rises as strongest", () => {
    const bars = toBars(feed(30, 300, { GBPUSD: 0.0005, USDJPY: 0.0004 }), "M5");
    const s = currencyStrength(bars, 12);
    expect(s[0].ccy).toBe("GBP");
    expect(s[s.length - 1].ccy).toBe("JPY");
  });
});

describe("withLive", () => {
  const hourly = toBars(feed(3, 3600), "H1"); // 12:00, 13:00, 14:00
  it("updates the current bar's close with the live price", () => {
    const live = { date: new Date((T0 + 2 * 3600 + 1500) * 1000).toISOString(), rates: { ...hourly[0].rates, USD: 2 } };
    const out = withLive(hourly, live, "H1");
    expect(out.length).toBe(3);
    expect(out[2].date).toBe(hourly[2].date);
    expect(out[2].rates.USD).toBe(2);
  });
  it("opens a new bar when the live price is past the current one", () => {
    const live = { date: new Date((T0 + 3 * 3600 + 600) * 1000).toISOString(), rates: hourly[0].rates };
    const out = withLive(hourly, live, "H1");
    expect(out.length).toBe(4);
    expect(out[3].date.slice(11, 16)).toBe("15:00");
  });
  it("ignores older prices", () => {
    expect(withLive(hourly, latest(feed(1)), "H1")).toBe(hourly);
  });
});
