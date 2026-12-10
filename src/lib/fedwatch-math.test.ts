import { describe, expect, it } from "vitest";
import { daysUntil, meetingOdds, moveLabel, normalize, rangeLabel, recentBusinessDays } from "./fedwatch-math";

const target = { lowerRt: 350, upperRt: 375 };
const forecast = {
  meetingDt: "2027-01-27",
  reportingDt: "2026-12-08",
  rateRange: [
    { lowerRt: 375, upperRt: 400, probability: 0.1 },
    { lowerRt: 350, upperRt: 375, probability: 0.7 },
    { lowerRt: 325, upperRt: 350, probability: 0.2 },
    { lowerRt: 300, upperRt: 325, probability: null },
  ],
};

describe("meetingOdds", () => {
  it("splits cut, hold and hike against the current target", () => {
    const o = meetingOdds(forecast, target);
    expect(o.hold).toBeCloseTo(0.7);
    expect(o.cut).toBeCloseTo(0.2);
    expect(o.hike).toBeCloseTo(0.1);
    expect(o.mostLikely).toEqual({ lowerRt: 350, upperRt: 375, probability: 0.7 });
    expect(o.buckets.map((b) => b.moveBps)).toEqual([-50, -25, 0, 25]);
  });
  it("computes the probability-weighted implied rate and move", () => {
    const o = meetingOdds(forecast, target);
    // 0.1*387.5 + 0.7*362.5 + 0.2*337.5 = 360.0 bps
    expect(o.impliedRate).toBeCloseTo(3.6);
    expect(o.impliedMoveBps).toBeCloseTo(-2.5);
  });
  it("works without a known target", () => {
    const o = meetingOdds(forecast, null);
    expect(o.hold).toBe(0);
    expect(o.impliedMoveBps).toBeNull();
    expect(o.impliedRate).toBeCloseTo(3.6);
  });
  it("accepts percentages", () => {
    const n = normalize([{ lowerRt: 1, upperRt: 2, probability: 60 }, { lowerRt: 2, upperRt: 3, probability: 40 }]);
    expect(n.map((b) => b.probability)).toEqual([0.6, 0.4]);
  });
});

describe("labels and dates", () => {
  it("formats ranges and moves", () => {
    expect(rangeLabel(target)).toBe("3.50–3.75%");
    expect(moveLabel(0)).toBe("Hold");
    expect(moveLabel(-25)).toBe("Cut 25bp");
    expect(moveLabel(50)).toBe("Hike 50bp");
  });
  it("lists recent business days oldest first", () => {
    expect(recentBusinessDays(new Date("2026-12-09T12:00:00Z"), 4)).toEqual(["2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09"]);
  });
  it("counts days to a meeting", () => {
    expect(daysUntil("2027-01-27", new Date("2026-12-09T23:00:00Z"))).toBe(49);
    expect(daysUntil("2026-12-09", new Date("2026-12-09T01:00:00Z"))).toBe(0);
  });
});
