import { describe, expect, it } from "vitest";
import { asOf, firstReleases, historyWindow, parseAlfred, rateChangeEvents, usReleaseEvents, type UsSpec } from "./calendar-history";
import type { CalEvent } from "./econ-calendar";

describe("historical calendar", () => {
  it("finds the days a policy rate moved", () => {
    const ev = rateChangeEvents(new Map([["XM", [{ period: "2024-06-11", value: 4 }, { period: "2024-06-12", value: 3.75 }, { period: "2024-06-13", value: 3.75 }]], ["US", [{ period: "2024-09-18", value: 5.375 }, { period: "2024-09-19", value: 4.875 }]]]));
    expect(ev.map((e) => [e.currency, e.time.slice(0, 10), e.previous, e.actual, e.title])).toEqual([
      ["USD", "2024-09-19", "5.38%", "4.88%", "Federal Reserve rate cut (in effect)"],
      ["EUR", "2024-06-12", "4.00%", "3.75%", "ECB refinancing rate cut (in effect)"],
    ]);
  });
  const raw = { observations: [
    { date: "2024-01-01", value: "100", realtime_start: "2024-02-02", realtime_end: "2024-03-07" },
    { date: "2024-01-01", value: "101", realtime_start: "2024-03-08", realtime_end: "9999-12-31" },
    { date: "2024-02-01", value: "103", realtime_start: "2024-03-08", realtime_end: "2024-04-04" },
    { date: "2024-02-01", value: "104", realtime_start: "2024-04-05", realtime_end: "9999-12-31" },
    { date: "2024-03-01", value: ".", realtime_start: "2024-04-05", realtime_end: "9999-12-31" },
  ] };
  it("reads real-time versions and first releases", () => {
    const rows = parseAlfred(raw);
    expect(rows.length).toBe(4);
    expect(asOf(rows, "2024-01-01", "2024-03-08")).toBe(101);
    expect(asOf(rows, "2024-01-01", "2024-02-02")).toBe(100);
    expect(asOf(rows, "2024-02-01", "2024-03-01")).toBe(null);
    expect(firstReleases(rows)).toEqual([{ date: "2024-01-01", day: "2024-02-02" }, { date: "2024-02-01", day: "2024-03-08" }]);
  });
  it("works out the figure as first published, at 8:30 New York time", () => {
    const rows = parseAlfred(raw);
    const nfp: UsSpec = { series: "PAYEMS", title: "Non-Farm Employment Change", kind: "diffK", impact: "high", decimals: 0 };
    const ev = usReleaseEvents(nfp, rows, "2024-01-01");
    expect(ev.length).toBe(1); // January has no December figure to compare with
    expect(ev[0]).toMatchObject({ title: "Non-Farm Employment Change", actual: "2K", time: "2024-03-08T13:30:00.000Z", currency: "USD" });
    const mom = usReleaseEvents({ series: "X", title: "CPI m/m", kind: "mom", impact: "high" }, rows, "2024-01-01");
    expect(mom[0].actual).toBe("2.0%"); // 103 / 101 - 1 = 1.98%
  });
  it("hides figures after the replay's time and lets the record win", () => {
    const e = (id: string, time: string, ccy = "USD"): CalEvent => ({ id, title: id, currency: ccy, time, allDay: false, impact: "high", actual: "1%", forecast: null, previous: null, unit: null, url: null });
    const archive = [e("a1", "2026-12-16T13:30:00.000Z"), e("a2", "2026-12-18T13:30:00.000Z")];
    const rebuilt = [e("r1", "2026-12-10T13:30:00.000Z"), e("r2", "2026-12-16T13:30:00.000Z"), e("r3", "2026-12-11T09:00:00.000Z", "EUR")];
    const from = Date.parse("2026-12-01T00:00:00Z") / 1000, to = Date.parse("2026-12-31T00:00:00Z") / 1000;
    const out = historyWindow({ archive, rebuilt }, from, to, ["USD"], Date.parse("2026-12-17T00:00:00Z") / 1000);
    expect(out.map((x) => [x.id, x.actual])).toEqual([["r1", "1%"], ["a1", "1%"], ["a2", null]]);
  });
});
