import { describe, expect, it } from "vitest";
import { dedupeSort, fromFinanceCalendar, fromForexFactory, higherIsBullish, nextEvent, numeric, outlook, surprise } from "./econ-calendar";

const ff = [
  { title: "Federal Funds Rate", country: "USD", date: "2026-12-09T14:00:00-05:00", impact: "High", forecast: "4.25%", previous: "4.00%" },
  { title: "FOMC Press Conference", country: "USD", date: "2026-12-09T14:30:00-05:00", impact: "High", forecast: "", previous: "" },
  { title: "Bank Holiday", country: "JPY", date: "2026-12-10T00:00:00-05:00", impact: "Holiday", forecast: "", previous: "" },
  { title: "CPI m/m", country: "GBP", date: "2026-12-10T02:00:00-05:00", impact: "Medium", forecast: "0.2%", previous: "0.4%" },
  { title: "broken", date: "nope" },
];

describe("Forex Factory feed", () => {
  it("normalizes rows", () => {
    const ev = fromForexFactory(ff);
    expect(ev.length).toBe(4);
    expect(ev[0]).toEqual({
      id: "USD-federal-funds-rate-2026-12-09T19:00:00.000Z",
      title: "Federal Funds Rate",
      currency: "USD",
      time: "2026-12-09T19:00:00.000Z",
      allDay: false,
      impact: "high",
      actual: null,
      forecast: "4.25%",
      previous: "4.00%",
      unit: null,
      url: null,
    });
    expect(ev[1].forecast).toBeNull();
    expect(ev[2].allDay).toBe(true);
    expect(ev[2].impact).toBe("holiday");
    expect(ev[3].impact).toBe("medium");
    expect(fromForexFactory({})).toEqual([]);
  });
  it("finds the next high-impact event", () => {
    const ev = dedupeSort(fromForexFactory(ff));
    expect(nextEvent(ev, new Date("2026-12-09T19:10:00Z"))?.title).toBe("FOMC Press Conference");
    expect(nextEvent(ev, new Date("2026-12-11T00:00:00Z"))).toBeNull();
  });
});

describe("Finance Calendar API", () => {
  it("maps countries to currencies and keeps actuals", () => {
    const ev = fromFinanceCalendar({
      events: [
        { id: "us-cpi", name: "US CPI", country: "US", impact: "high", release_at_utc: "2026-10-14T12:30:00+00:00", consensus: null, prior: "3.4", actual: "3.7", unit: "% y/y" },
        { id: "de-ifo", name: "Ifo", country: "DE", impact: "medium", release_at_utc: "2026-10-14T08:00:00+00:00", consensus: "88.0", prior: "87.5", actual: null },
        { id: "xx", name: "Unknown", country: "BR", impact: "high", release_at_utc: "2026-10-14T08:00:00+00:00" },
      ],
    });
    expect(ev.map((e) => [e.id, e.currency])).toEqual([["us-cpi", "USD"], ["de-ifo", "EUR"]]);
    expect(ev[0].actual).toBe("3.7");
    expect(ev[0].previous).toBe("3.4");
    expect(ev[1].forecast).toBe("88.0");
  });
});

describe("values", () => {
  it("parses common formats", () => {
    expect(numeric("4.25%")).toBe(4.25);
    expect(numeric("-0.3%")).toBe(-0.3);
    expect(numeric("215K")).toBe(215000);
    expect(numeric("1,234.5")).toBe(1234.5);
    expect(numeric("")).toBeNull();
  });
  it("compares actual with forecast, else previous", () => {
    expect(surprise({ actual: "3.7", forecast: "3.5", previous: "3.4" })).toBe("above");
    expect(surprise({ actual: "3.1", forecast: null, previous: "3.4" })).toBe("below");
    expect(surprise({ actual: "3.4", forecast: "3.4", previous: null })).toBe("inline");
    expect(surprise({ actual: null, forecast: "3.4", previous: null })).toBeNull();
  });
});

describe("outlook", () => {
  const ev = (title: string, forecast: string | null, previous: string | null, actual: string | null = null) => ({ title, forecast, previous, actual });

  it("reads the forecast against the previous figure before the release", () => {
    expect(outlook(ev("CPI m/m", "0.4%", "0.2%"))).toEqual({ kind: "expected", dir: "higher", bias: "bullish" });
    expect(outlook(ev("Federal Funds Rate", "3.50%", "3.75%"))).toEqual({ kind: "expected", dir: "lower", bias: "bearish" });
    expect(outlook(ev("Retail Sales m/m", "0.3%", "0.3%"))).toEqual({ kind: "expected", dir: "unchanged", bias: "neutral" });
  });

  it("treats a higher unemployment number as bearish", () => {
    expect(outlook(ev("Unemployment Rate", "4.3%", "4.4%"))).toEqual({ kind: "expected", dir: "lower", bias: "bullish" });
    expect(outlook(ev("Unemployment Claims", "231K", "224K"))).toEqual({ kind: "expected", dir: "higher", bias: "bearish" });
    expect(outlook(ev("Claimant Count Change", "25.1K", "20.3K", "18.0K"))).toEqual({ kind: "result", dir: "lower", bias: "bullish" });
  });

  it("compares the actual with the forecast once it's out", () => {
    expect(outlook(ev("Non-Farm Employment Change", "180K", "150K", "120K"))).toEqual({ kind: "result", dir: "lower", bias: "bearish" });
    expect(outlook(ev("GDP q/q", null, "0.5%", "0.7%"))).toEqual({ kind: "result", dir: "higher", bias: "bullish" });
  });

  it("gives no currency reading for oil stocks, auctions and speeches", () => {
    expect(higherIsBullish("Crude Oil Inventories")).toBe(0);
    expect(higherIsBullish("10-y Bond Auction")).toBe(0);
    expect(outlook(ev("Crude Oil Inventories", "-1.2M", "2.1M"))).toEqual({ kind: "expected", dir: "lower", bias: "neutral" });
  });

  it("returns null when there is nothing to compare", () => {
    expect(outlook(ev("FOMC Statement", null, null))).toBeNull();
    expect(outlook(ev("ECB President Lagarde Speaks", null, null))).toBeNull();
    expect(outlook(ev("CPI y/y", "2.9%", null))).toBeNull();
  });
});
