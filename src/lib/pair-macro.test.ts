import { describe, expect, it } from "vitest";
import type { CalEvent } from "./econ-calendar";
import type { MacroData } from "./macro";
import { chartEvents, eventCurrencies, pairLean, pairRows, pairSides } from "./pair-macro";

describe("pairSides", () => {
  it("splits currency pairs and gold, not indices", () => {
    expect(pairSides("EURUSD")).toEqual(["EUR", "USD"]);
    expect(pairSides("XAUUSD")).toEqual(["XAU", "USD"]);
    expect(pairSides("SPX500")).toBe(null);
    expect(pairSides("USDMXN")).toBe(null);
  });
});

const ev = (id: string, currency: string, time: string, impact: CalEvent["impact"], allDay = false): CalEvent => ({ id, title: id, currency, time, allDay, impact, actual: null, forecast: "1%", previous: "2%", unit: null, url: null });

describe("chartEvents", () => {
  it("keeps the pair's major releases and this week's high and medium events, oldest first", () => {
    const stored = [
      { id: "s1", title: "CPI y/y", currency: "USD", time: "2026-11-13T13:30:00Z", previous: "3.0%", actual: "3.1%" },
      { id: "s2", title: "Housing starts", currency: "USD", time: "2026-11-14T13:30:00Z", previous: "1", actual: "2" },
      { id: "s3", title: "GDP q/q", currency: "JPY", time: "2026-11-15T00:00:00Z", previous: "1", actual: "2" },
    ];
    const week = [ev("w1", "EUR", "2026-12-10T10:00:00Z", "high"), ev("w2", "USD", "2026-12-09T15:00:00Z", "low"), ev("w3", "USD", "2026-12-08T00:00:00Z", "holiday", true), ev("s1", "USD", "2026-11-13T13:30:00Z", "high")];
    const out = chartEvents(["EUR", "USD"], week, stored);
    expect(out.map((e) => e.id)).toEqual(["s1", "w1"]);
    expect(out[0].forecast).toBe("1%"); // this week's copy wins
  });
});

const data = {
  EUR: { rate: { key: "rate", source: "BIS", points: [{ period: "2026-12", value: 2.5 }] }, cpi: { key: "cpi", source: "BIS", points: [{ period: "2026-11", value: 3.7 }] }, unemployment: { key: "unemployment", source: "OECD", points: [{ period: "2026-10", value: 6.4 }] }, gdp: { key: "gdp", source: "OECD", points: [{ period: "2026-Q3", value: 0.0 }] } },
  USD: { rate: { key: "rate", source: "FRED", points: [{ period: "2026-12", value: 4.25 }] }, cpi: { key: "cpi", source: "FRED", points: [{ period: "2026-11", value: 3.1 }] }, unemployment: { key: "unemployment", source: "FRED", points: [{ period: "2026-11", value: 4.5 }] }, gdp: { key: "gdp", source: "FRED", points: [{ period: "2026-Q3", value: 0.3 }] } },
} as unknown as MacroData;

describe("pairRows and pairLean", () => {
  it("compares the two currencies", () => {
    const rows = pairRows("EUR", "USD", data, { EUR: 60, USD: 9 });
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.rate.edge).toBe("quote");
    expect(by.cpi.edge).toBe(null);
    expect(by.real.base).toBe(-1.2);
    expect(by.real.edge).toBe("quote");
    expect(by.unemployment.edge).toBe("quote");
    expect(by.gdp.edge).toBe("quote");
    expect(by.cot.edge).toBe("base");
    expect(pairLean(rows)).toEqual({ base: 1, quote: 4, bias: "bearish" });
  });

  it("leaves gold's macro cells empty but compares fund positioning", () => {
    const rows = pairRows("XAU", "USD", data, { XAU: 100, USD: 9 });
    expect(rows.find((r) => r.key === "rate")?.base).toBe(null);
    expect(rows.find((r) => r.key === "cot")?.edge).toBe("base");
  });
});

describe("eventCurrencies", () => {
  it("covers pairs, gold, oil and indices", () => {
    expect(eventCurrencies("EURUSD")).toEqual(["EUR", "USD"]);
    expect(eventCurrencies("XAUUSD")).toEqual(["USD"]);
    expect(eventCurrencies("USOIL")).toEqual(["USD"]);
    expect(eventCurrencies("GER40")).toEqual(["EUR"]);
    expect(eventCurrencies("FOO")).toEqual([]);
    expect(eventCurrencies("DXY")).toEqual(["USD"]);
    expect(eventCurrencies("AAPL")).toEqual(["USD"]);
    expect(eventCurrencies("UK100")).toEqual(["GBP"]);
  });
});
