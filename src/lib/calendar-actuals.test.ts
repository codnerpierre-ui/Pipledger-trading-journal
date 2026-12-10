import { describe, expect, it } from "vitest";
import { matchActuals, tokens, type TimedRelease } from "./calendar-actuals";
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
