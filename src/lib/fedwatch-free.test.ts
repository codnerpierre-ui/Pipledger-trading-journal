import { describe, expect, it } from "vitest";
import { contractMonths, currentTarget, meetingPath, probabilityTree, zqSymbol } from "./fedwatch-free";
import { meetingOdds } from "./fedwatch-math";

const T = { lowerRt: 400, upperRt: 425 };

describe("free FedWatch", () => {
  it("names CBOT contracts the way Yahoo does", () => {
    expect(zqSymbol("2027-01")).toBe("ZQF27.CBT");
    expect(zqSymbol("2026-12")).toBe("ZQZ26.CBT");
  });

  it("lists contract months through the month after the last meeting", () => {
    const m = contractMonths(new Date("2026-12-10T12:00:00Z"));
    expect(m[0]).toBe("2026-12");
    expect(m[m.length - 1]).toBe("2028-02");
  });

  it("uses the next no-meeting month when there is one", () => {
    // Jan 27 meeting, Feb has none: Feb's contract is the post-meeting rate.
    const prices: Record<string, number> = { "2026-12": 95.89, "2027-01": 95.85, "2027-02": 95.985 };
    const path = meetingPath(["2027-01-27"], (ym) => prices[ym] ?? null, 4.13);
    expect(path[0].start).toBeCloseTo(4.13, 6); // Dec has a meeting, so today's rate
    expect(path[0].end).toBeCloseTo(4.015, 6);
  });

  it("solves the meeting month when the next month also has a meeting", () => {
    // Mar 17 meeting, Apr has one: 17 days at 4.13, 14 days at the new rate.
    const avg = (4.13 * 17 + 3.88 * 14) / 31;
    const path = meetingPath(["2027-03-17"], (ym) => (ym === "2027-03" ? 100 - avg : ym === "2027-02" ? 100 - 4.13 : null), 4.13);
    expect(path[0].end).toBeCloseTo(3.88, 6);
  });

  it("splits expected changes into 25 bp outcomes and chains them", () => {
    const f = probabilityTree(
      [{ meetingDt: "2027-01-27", start: 4.13, end: 4.13 - 0.115 }, { meetingDt: "2027-03-17", start: 4.015, end: 3.89 }],
      T, "2026-12-10",
    );
    const jan = meetingOdds(f[0], T);
    expect(jan.cut).toBeCloseTo(0.46, 6);
    expect(jan.hold).toBeCloseTo(0.54, 6);
    const mar = meetingOdds(f[1], T);
    expect(mar.cut + mar.hold + mar.hike).toBeCloseTo(1, 9);
    // Δ = -12.5 bp at the second meeting → half of each Jan outcome moves down another 25.
    expect(f[1].rateRange.map((b) => b.lowerRt)).toEqual([350, 375, 400]);
    expect(f[1].rateRange[0].probability).toBeCloseTo(0.46 * 0.5, 6);
  });

  it("reads a decision the NY Fed hasn't published yet from futures", () => {
    // Dec 9 hike: 9 days at 3.89, 22 days at 4.14 → Dec average 4.0674.
    const avg = (3.89 * 9 + 4.14 * 22) / 31;
    const r = currentTarget({ date: "2026-12-08", rate: 3.89, target: { lowerRt: 375, upperRt: 400 } },
      ["2026-10-28", "2026-12-09", "2027-01-27"], (ym) => (ym === "2026-12" ? 100 - avg : null), new Date("2026-12-10T02:00:00Z"));
    expect(r.lastMeeting).toBe("2026-12-09");
    expect(r.target).toEqual({ lowerRt: 400, upperRt: 425 });
    expect(r.spot).toBeCloseTo(4.14, 6);
  });
});
