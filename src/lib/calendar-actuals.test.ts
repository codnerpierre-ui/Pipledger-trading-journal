import { describe, expect, it } from "vitest";
import { matchActuals, matchRateDecisions, parseVsHeadline, rateFromHeadline, tokens, type TimedRelease } from "./calendar-actuals";
import type { CalEvent } from "./econ-calendar";

const ev = (id: string, currency: string, title: string, time: string, forecast: string | null, previous: string | null): CalEvent =>
  ({ id, title, currency, time, allDay: false, impact: "high", actual: null, forecast, previous, unit: null, url: null });
const rel = (event: string, actual: string, forecast: string | null, previous: string | null, date: string): TimedRelease =>
  ({ event, actual, forecast, previous, outlook: null, date, currencies: [] });

const events = [
  ev("claims", "USD", "Unemployment Claims", "2026-12-10T13:30:00Z", "225K", "221K"),
  ev("cpi", "USD", "CPI m/m", "2026-12-10T13:30:00Z", "0.3%", "0.2%"),
  ev("core", "USD", "Core CPI m/m", "2026-12-10T13:30:00Z", "0.3%", "0.3%"),
  ev("cpiy", "USD", "CPI y/y", "2026-12-10T13:30:00Z", "2.8%", "2.7%"),
  ev("rics", "GBP", "RICS House Price Balance", "2026-12-10T00:01:00Z", "-38%", "-36%"),
];

describe("matchActuals", () => {
  it("matches releases by currency, time and figures", () => {
    const m = matchActuals(events, [
      rel("US Initial Jobless Claims", "218K", "225K", "221K", "2026-12-10T13:30:12Z"),
      rel("US CPI MoM", "0.4%", "0.3%", "0.2%", "2026-12-10T13:30:05Z"),
      rel("US Core CPI MoM", "0.3%", "0.3%", "0.3%", "2026-12-10T13:30:06Z"),
      rel("US CPI YoY", "2.9%", "2.8%", "2.7%", "2026-12-10T13:30:07Z"),
      rel("UK RICS Housing Survey", "-41", "-38", "-36", "2026-12-10T00:01:00Z"),
    ]);
    expect(m.get("claims")?.actual).toBe("218K");
    expect(m.get("cpi")?.actual).toBe("0.4%");
    expect(m.get("core")?.actual).toBe("0.3%");
    expect(m.get("cpiy")?.actual).toBe("2.9%");
    expect(m.get("rics")?.actual).toBe("-41");
  });

  it("ignores releases at another time, in another currency or with different figures", () => {
    const m = matchActuals(events, [
      rel("US Initial Jobless Claims", "218K", "225K", "221K", "2026-12-10T16:30:00Z"),
      rel("Canada Initial Jobless Claims", "218K", "225K", "221K", "2026-12-10T13:30:00Z"),
      rel("US Initial Jobless Claims", "218K", "230K", "224K", "2026-12-10T13:31:00Z"),
    ]);
    expect(m.size).toBe(0);
  });

  it("normalises names", () => {
    expect([...tokens("Core CPI m/m")].sort()).toEqual(["core", "cpi", "mom"]);
    expect(tokens("US Core Inflation Rate MoM").has("cpi")).toBe(true);
  });
});

describe("matchActuals with real feed lines", () => {
  // Forex Factory 9 Dec 2026 (times in UTC) and FinancialJuice headlines from the same evening.
  const ff = [
    ev("jp-bsi", "JPY", "BSI Manufacturing Index", "2026-12-09T23:50:00Z", "8.2", "7.6"),
    ev("jp-ppi", "JPY", "PPI y/y", "2026-12-09T23:50:00Z", "7.1%", "7.1%"),
    ev("gb-rics", "GBP", "RICS House Price Balance", "2026-12-10T00:01:00Z", "-37%", "-36%"),
  ];
  const fj = [
    rel("Japanese PPI MoM", "0.6%", "0.4%", "0.7%", "2026-12-09T23:50:02Z"),
    rel("Japanese PPI YoY", "7.7%", "7.1%", "7.1%", "2026-12-09T23:50:02Z"),
    rel("Japanese Business Survey Index", "7.5%", null, "7.6%", "2026-12-09T23:50:01Z"),
    rel("Foreign Investment Japanese Stocks", "-260.8B", null, "-468.4B", "2026-12-09T23:50:48Z"),
    rel("UK RICS Housing Survey", "-41", "-38", "-36", "2026-12-10T00:01:00Z"),
  ];
  it("fills each event with its own release", () => {
    const m = matchActuals(ff, fj);
    expect(m.get("jp-ppi")?.actual).toBe("7.7%");
    expect(m.get("jp-bsi")?.actual).toBe("7.5%");
    expect(m.get("gb-rics")?.actual).toBe("-41");
    expect(m.size).toBe(3);
  });
});

describe("InvestingLive headlines", () => {
  it("parses 'actual vs expected' data headlines", () => {
    expect(parseVsHeadline("US November existing home sales 3.49m vs 3.65m expected")).toEqual({ event: "US November existing home sales", actual: "3.49M", forecast: "3.65M", previous: null });
    expect(parseVsHeadline("US Wholesale inventories 1.0% vs 0.9% estimate.  Sales 1.1% vs 2.4% estimate")).toMatchObject({ event: "US Wholesale inventories", actual: "1.0%", forecast: "0.9%" });
    expect(parseVsHeadline("US initial jobless claims 218K vs 225K expected. Prior 221K")).toMatchObject({ actual: "218K", forecast: "225K", previous: "221K" });
    expect(parseVsHeadline("Gold extends gains as dollar softens")).toBeNull();
  });

  it("matches an existing home sales headline to the Forex Factory event", () => {
    const e = ev("ehs", "USD", "Existing Home Sales", "2026-12-09T15:00:00Z", "3.65M", "3.75M");
    const r = parseVsHeadline("US November existing home sales 3.49m vs 3.65m expected")!;
    const m = matchActuals([e], [{ ...r, outlook: null, date: "2026-12-09T15:00:40Z", currencies: ["USD"] }]);
    expect(m.get("ehs")?.actual).toBe("3.49M");
  });
});

describe("rate decisions", () => {
  const fed = ev("fed", "USD", "Federal Funds Rate", "2026-12-09T19:00:00Z", "4.25%", "4.00%");
  const boc = ev("boc", "CAD", "Overnight Rate", "2026-12-09T14:45:00Z", "2.50%", "2.25%");
  it("reads the new rate from decision headlines", () => {
    expect(rateFromHeadline(fed, "Fed hikes rates by 25 basis points to 4.25%")).toBe("4.25%");
    expect(rateFromHeadline(fed, "FOMC raises rates by 25 bps")).toBe("4.25%");
    expect(rateFromHeadline(fed, "Fed leaves rates unchanged")).toBe("4.00%");
    expect(rateFromHeadline(boc, "Bank of Canada hike rates by 25 basis points, as expected")).toBe("2.50%");
    expect(rateFromHeadline(fed, "FOMC cuts rates by 50 bps in a surprise move")).toBe("3.50%");
  });
  it("ignores previews, other banks and commentary", () => {
    expect(rateFromHeadline(fed, "Fed expected to hike rates by 25 bps today")).toBeNull();
    expect(rateFromHeadline(fed, "Bank of Canada hikes rates by 25 bps")).toBeNull();
    expect(rateFromHeadline(fed, "Fed's Waller says rates are in a good place")).toBeNull();
  });
  it("reads the BoJ's decision, which can come before Forex Factory's placeholder time", () => {
    const boj = ev("boj", "JPY", "BOJ Policy Rate", "2026-12-18T03:30:00Z", "<1.50%", "<1.25%");
    expect(rateFromHeadline(boj, "BoJ raises short-term rate to 1.5% from 1.25%, says it will continue to raise rates")).toBe("1.50%");
    expect(rateFromHeadline(boj, "Bank of Japan hikes rates by 25 bps")).toBe("1.50%");
    expect(rateFromHeadline(boj, "BOJ keeps rates unchanged")).toBe("1.25%");
    expect(rateFromHeadline(boj, "BoJ raises rates to around 1.5%, as expected")).toBe("1.50%");
    expect(rateFromHeadline(boj, "BoJ expected to raise rates to 1.5% on Friday")).toBeNull();
    expect(rateFromHeadline(boj, "BoJ seen hiking rates to 1.5%")).toBeNull();
    const m = matchRateDecisions([boj], [
      { text: "BoJ raises rates by 25 bps to 1.50%", date: "2026-12-18T03:02:00Z" },
    ]);
    expect(m.get("boj")).toEqual({ actual: "1.50%", at: "2026-12-18T03:02:00Z" });
    const early = matchRateDecisions([ev("fed", "USD", "Federal Funds Rate", "2026-12-09T19:00:00Z", "4.25%", "4.00%")], [
      { text: "Fed hikes rates by 25 bps to 4.25%", date: "2026-12-09T18:00:00Z" },
    ]);
    expect(early.size).toBe(0);
  });
  it("only uses headlines from the decision time", () => {
    const m = matchRateDecisions([fed], [
      { text: "Fed hikes rates by 25 bps to 4.25%", date: "2026-12-08T19:00:00Z" },
      { text: "Fed hikes rates by 25 bps to 4.25%", date: "2026-12-09T19:00:20Z" },
    ]);
    expect(m.get("fed")).toEqual({ actual: "4.25%", at: "2026-12-09T19:00:20Z" });
  });
});
